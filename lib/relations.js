import { builder } from './planning.js'
import fs from 'node:fs'
import { codes, setPhaseCode } from './codes.js'
import path from 'node:path'
import { checkId, locked, saveIndex, readArchive, planFile, register } from './names.js'
import { change, draft } from './engine.js'
import { checkpoint } from './history.js'
import { ordinary, workspace } from './storage.js'

const file = (root) => path.join(root, '.relations.json')
function check(rows) {
  const byId = new Map()
  const sources = new Set()
  for (const row of rows) {
    const { id, parent, depends } = row
    checkId(id)
    if (parent !== '') checkId(parent)
    if (row.horizon !== undefined && !['roadmap', 'execution'].includes(row.horizon)) throw Error('无效规划周期')
    if (row.task !== undefined) {
      const key = parent + ':' + row.task
      if (!parent || typeof row.task !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(row.task) || sources.has(key))
        throw Error('来源任务无效或已展开')
      sources.add(key)
    }
    if (!Array.isArray(depends) || new Set(depends).size !== depends.length || byId.has(id))
      throw Error('关系记录重复或无效')
    depends.forEach(checkId)
    byId.set(id, row)
  }
  // A parent aggregates its children. A dependent waits for its prerequisites.
  const edges = new Map(rows.map(({ id, depends }) => [id, [...depends]]))
  for (const { id, parent } of rows) {
    if (!parent) continue
    if (!edges.has(parent)) edges.set(parent, [])
    edges.get(parent).push(id)
  }
  const seen = new Set(),
    visiting = new Set()
  function visit(id) {
    if (visiting.has(id)) throw Error('父子层级或前置依赖形成循环')
    if (seen.has(id)) return
    visiting.add(id)
    for (const next of edges.get(id) || []) visit(next)
    visiting.delete(id)
    seen.add(id)
  }
  for (const id of edges.keys()) visit(id)
  // A delegated child inherits the source plan's prerequisites. Include
  // those edges after checking the parent chain itself is acyclic.
  for (const row of rows) {
    let source = row
    while (source?.task) {
      source = byId.get(source.parent)
      if (source) edges.get(row.id).push(...source.depends)
    }
  }
  seen.clear()
  for (const id of edges.keys()) visit(id)
}

export function relations(root = workspace) {
  if (!ordinary(file(root))) return { revision: 0, rows: [] }
  try {
    const { revision, rows } = JSON.parse(fs.readFileSync(file(root), 'utf8'))
    if (!Number.isSafeInteger(revision) || !Array.isArray(rows)) throw Error()
    check(rows)
    return { revision, rows }
  } catch {
    return { error: '工作台关系文件异常，请检查 .sdkplan/.relations.json' }
  }
}

export function updateRelations(root = workspace, input, ids) {
  return locked(file(root), false, () => {
    const state = relations(root)
    if (state.error) throw Error(state.error)
    const { revision, id, parent, depends } = input
    if (state.revision !== revision) throw Error('关系已更新，请重新打开编辑窗口')
    const rows = state.rows.filter((row) => row.id !== id)
    // Existing links survive archival. Only active plans may be newly linked.
    const old = state.rows.find((row) => row.id === id)
    if (old?.task && parent !== old.parent) throw Error('任务展开的子计划不可改挂其他父计划')
    const next = { id, parent, depends }
    if (old?.task) next.task = old.task
    const horizon = input.horizon ?? old?.horizon
    if (horizon) next.horizon = horizon
    rows.push(next)
    check(rows)
    if (
      !ids.has(id) ||
      (parent && parent !== old?.parent && !ids.has(parent)) ||
      depends.some((key) => !ids.has(key) && !old?.depends.includes(key))
    )
      throw Error('请仅选择有效的当前计划')
    if (!parent && !depends.length && !horizon) rows.pop()
    const result = { revision: revision + 1, rows }
    saveIndex(file(root), Object.entries(result))
    return result
  })
}

function required(root) {
  const state = relations(root)
  if (state.error) throw Error(state.error)
  return state
}
function loadPlan(root, id) {
  const source = planFile(id, root)
  if (!ordinary(source)?.isFile()) throw Error('请先恢复或修复父计划 ' + id)
  return checkpoint(root, id, JSON.parse(fs.readFileSync(source, 'utf8').replace(/^\uFEFF/, '')), false)
}

export function editPhaseCode(root = workspace, { plan, phase, expected, value }) {
  checkId(plan)
  const target = planFile(plan, root)
  return locked(target, false, () => {
    const p = loadPlan(root, plan)
    if (!expected || codes(p).phases.get(phase)?.code !== expected) throw Error('阶段编号已变化，请刷新后重试')
    setPhaseCode(p, phase, value)
    checkpoint(root, plan, p, false)
    saveIndex(target, Object.entries(p))
    checkpoint(root, plan, p)
    return { phase, code: codes(p).phases.get(phase).code }
  })
}
export function addSubtask(root = workspace, { plan, parentTask, title, acceptance, test, minutes }, dry = false) {
  const result = addTree(root, { plan, parentTask, rows: [{ title, acceptance, test, minutes }] }, dry)
  return { plan, preview: dry, ...result.created[0] }
}
export function addTree(root = workspace, { plan, parentTask, rows }, dry = false) {
  checkId(plan)
  const target = planFile(plan, root)
  return locked(target, dry, () => {
    const p = loadPlan(root, plan)
    parentTask = codes(p).resolve(parentTask)
    const parent = p.tasks.find((t) => t.id === parentTask)
    if (!parent || !['Backlog', 'Ready', 'In Progress'].includes(parent.status))
      throw Error('仅待办、待开始和进行中的任务可添加子任务')
    if (required(root).rows.some((r) => r.parent === plan && r.task === parentTask))
      throw Error('该任务已展开为独立子计划，请进入子计划继续拆分')
    const tasks = builder(p)(
      rows,
      parent,
      p.milestones.filter((m) => m.tasks.includes(parentTask)),
      parentTask,
    )
    const numbers = codes(p, true)
    const created = tasks.map((task) => ({ task, code: numbers.tasks.get(task.id).code }))
    p.history.push({
      at: new Date().toISOString(),
      reason: '细化任务 ' + parentTask,
      impact: '新增子任务 ' + tasks.map((t) => t.id + ' ' + t.title).join('、'),
    })
    checkpoint(root, plan, p, false)
    if (!dry) {
      saveIndex(target, Object.entries(p))
      checkpoint(root, plan, p)
    }
    return { plan, created, preview: dry }
  })
}

export function splitTask(root = workspace, { parent, task, id, title }, dry = false) {
  checkId(parent)
  checkId(id)
  if (id === parent || id === 'default') throw Error('请使用独立子计划标识')
  return locked(file(root), dry, () => {
    const state = required(root)
    return locked(planFile(parent, root), dry, () => {
      const p = loadPlan(root, parent)
      task = codes(p).resolve(task)
      if (state.rows.some((row) => row.id === id || (row.parent === parent && row.task === task)))
        throw Error('任务已展开或标识已使用')
      const t = p.tasks.find((item) => item.id === task)
      if (p.tasks.some((item) => item.parentTask === task)) throw Error('已有子任务，请在末级任务展开独立子计划')
      if (!t || !['Backlog', 'Ready', 'In Progress'].includes(t.status))
        throw Error('仅待办、待开始或进行中的任务可展开')
      const name = title ?? t.title.slice(0, 116) + '专项'
      if (typeof name !== 'string' || !name.trim() || name.length > 120) throw Error('请填写子计划名称')
      const child = draft('feature', 'L2', name.trim(), { sourceTask: true })
      codes(child, true)
      const origin = parent + '/' + task
      child.goal = t.acceptance
      child.scope = t.title + '。来源为 ' + origin + '。' + p.scope
      child.nonGoals = '仅交付来源任务约定的范围，父计划保留最终验收。'
      child.requirements = [{ id: 'R0', title: t.title, source: origin + ' · ' + p.title }]
      for (const step of child.tasks)
        Object.assign(step, { owner: t.owner, uncertainty: t.uncertainty, priority: t.priority })
      Object.assign(child.tasks[0], {
        title: '核对范围与方案 · ' + t.title,
        acceptance: '记录输入、边界、依赖、交付位置和可重复的验证步骤。',
        tests: ['对照 ' + origin + ' 逐项核对验收条件、可用环境及异常情况。'],
      })
      Object.assign(child.tasks[1], { title: t.title, acceptance: t.acceptance, tests: [...t.tests] })
      child.history.push({
        at: new Date().toISOString(),
        reason: '按来源任务建立执行草案',
        impact: '关联 ' + origin + '，开工前复核估时和范围',
      })
      const rows = [...state.rows, { id, parent, task, depends: [], horizon: 'execution' }]
      check(rows)
      const target = register(root, id, undefined, child, dry, () =>
        saveIndex(file(root), Object.entries({ revision: state.revision + 1, rows })),
      )
      return { id, parent, task, file: target, preview: dry, ...(dry ? { plan: child } : {}) }
    })
  })
}

// Read only linked summaries. A restored, failed or missing plan is never a passed prerequisite.
export function linkStatus(root, id) {
  const { rows } = required(root)
  const row = rows.find((r) => r.id === id)
  const children = rows.filter((r) => r.parent === id)
  const records = readArchive(root)
  const memo = new Map()
  function passed(key) {
    if (memo.has(key)) return memo.get(key)
    const record = records.get(key)
    const done =
      record?.state === '已完成' &&
      ordinary(path.join(root, record.file))?.isFile() &&
      rows.filter((r) => r.parent === key).every((r) => passed(r.id)) &&
      (rows.find((r) => r.id === key)?.depends || []).every(passed)
    memo.set(key, Boolean(done))
    return Boolean(done)
  }
  const waiting = (row?.depends || []).filter((key) => !passed(key))
  let source
  if (row?.task) {
    const parent = loadPlan(root, row.parent)
    const task = parent.tasks.find((t) => t.id === row.task)
    source = { id: row.parent, task: row.task, status: task?.status }
    if (!['Ready', 'In Progress'].includes(task?.status)) waiting.push(row.parent + '/' + row.task)
    let ancestor = row
    while (ancestor?.task) {
      ancestor = rows.find((r) => r.id === ancestor.parent)
      for (const key of ancestor?.depends || []) if (!passed(key)) waiting.push(key)
      if (ancestor?.task) {
        const upstream = loadPlan(root, ancestor.parent).tasks.find((t) => t.id === ancestor.task)
        if (!['Ready', 'In Progress'].includes(upstream?.status)) waiting.push(ancestor.parent + '/' + ancestor.task)
      }
    }
  }
  return {
    horizon: row?.horizon || '',
    source,
    waiting: [...new Set(waiting)],
    children: children.map((c) => ({ id: c.id, task: c.task, passed: passed(c.id), state: records.get(c.id)?.state })),
  }
}

export function guard(root, id, task, status) {
  const links = linkStatus(root, id)
  if (['Ready', 'In Progress', 'Completed', 'Verified'].includes(status) && links.waiting.length)
    throw Error('跨计划前置未通过或父任务尚未就绪：' + links.waiting.join('、'))
  const child = links.children.find((c) => c.task === task)
  if (child && ['Completed', 'Verified'].includes(status) && !child.passed) throw Error('子计划尚未通过：' + child.id)
  if (child && ['Deferred', 'Cancelled'].includes(status) && child.state !== '已取消')
    throw Error('请先处理子计划 ' + child.id)
  return links
}

export function archiveGuard(root, id, restore, cancelled) {
  const row = required(root).rows.find((r) => r.id === id)
  if (restore) {
    if (row?.task) {
      const p = loadPlan(root, row.parent)
      if (p.tasks.find((t) => t.id === row.task)?.status === 'Verified')
        throw Error('请先将父任务转入返工：' + row.parent + '/' + row.task)
    }
    return
  }
  const links = linkStatus(root, id)
  if (!cancelled && links.waiting.length) throw Error('前置未满足：' + links.waiting.join('、'))
  const pending = links.children.filter((c) => c.task && !c.passed && !(cancelled && c.state === '已取消'))
  if (pending.length) throw Error('存在未交付的子计划：' + pending.map((c) => c.id).join('、'))
}

// Repeated sync is safe after a lock conflict. Never invent acceptance evidence.
export function syncParent(root, id, dry = false) {
  const row = required(root).rows.find((r) => r.id === id)
  if (!row?.task) return
  const record = readArchive(root).get(id)
  const target = planFile(row.parent, root)
  if (readArchive(root).has(row.parent)) return
  const result = locked(target, dry, () => {
    const p = loadPlan(root, row.parent)
    const task = p.tasks.find((t) => t.id === row.task)
    const before = task.status
    let to
    if (record?.state === '已完成' && before === 'In Progress') to = 'Completed'
    else if (record?.state === '已取消' && ['Ready', 'In Progress', 'Completed'].includes(before)) to = 'Blocked'
    else if (!record && before === 'Completed') to = 'In Progress'
    else if (!record && before === 'Ready' && loadPlan(root, id).tasks.some((t) => t.status === 'In Progress'))
      to = 'In Progress'
    if (!to) return
    guard(root, row.parent, row.task, to)
    change(p, row.task, to, { reason: '子计划 ' + id + ' ' + (record?.state || '进入执行或返工') })
    checkpoint(root, row.parent, p, false)
    if (!dry) {
      saveIndex(target, Object.entries(p))
      checkpoint(root, row.parent, p)
    }
    return { parent: row.parent, task: row.task, from: before, to }
  })
  if (result?.to === 'In Progress' && !dry) syncParent(root, row.parent)
  return result
}
