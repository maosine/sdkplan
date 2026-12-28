import { validateArtifacts } from './artifacts.js'
import { quality } from './planning.js'
import { timing, deliveryEdges } from './time.js'
import { codes } from './codes.js'
import Ajv from 'ajv'
import formats from 'ajv-formats'
import fs from 'node:fs'
import path from 'node:path'
export const kit = path.dirname(import.meta.dirname)
const read = (f) => JSON.parse(fs.readFileSync(path.join(kit, f + '.json'), 'utf8').replace(/^\uFEFF/, ''))
export const schema = read('schema/plan')
// Object arrays already have stricter global ID checks. Avoid quadratic deep comparisons.
const runtimeSchema = structuredClone(schema)
for (const key of ['requirements', 'tasks', 'phases', 'modules', 'inventory', 'milestones'])
  delete runtimeSchema.properties[key].uniqueItems
const check = formats(new Ajv({ allErrors: true })).compile(runtimeSchema)
const placeholder = /^(?:待确认|待分配|TODO|TBD|待补充|未指定|unassigned|[-—.]+)(?:$|[：:])/i
function pending(value) {
  return typeof value === 'string' && placeholder.test(value.trim())
}
function invalidEvidence(value) {
  return (
    !value?.trim() ||
    pending(value) ||
    /^(?:无|暂无|N\/A|失败|跳过|fail(?:ed)?|skipped|not run|error)$|(?:^|[，；。,:;：])\s*(?:未执行|未通过|未验证|未完成|尚缺|待验收|测试失败|验收失败|失败|failed\b|not run\b|skipped\b)/i.test(
      value.trim(),
    )
  )
}
function requireEvidence(text, id) {
  if (invalidEvidence(text)) throw Error(id + ' 需要本次验收通过的证据，记录测试命令或检查方法、结果与来源')
}
export const transitions = {
  Backlog: ['Ready', 'Deferred', 'Cancelled'],
  Ready: ['Backlog', 'In Progress', 'Blocked', 'Deferred', 'Cancelled'],
  'In Progress': ['Completed', 'Blocked', 'Deferred', 'Cancelled'],
  Blocked: ['Ready', 'In Progress', 'Deferred', 'Cancelled'],
  Completed: ['Verified', 'In Progress', 'Blocked'],
  Verified: ['In Progress'],
  Deferred: ['Backlog', 'Cancelled'],
  Cancelled: [],
}
export function draft(scenario = 'feature', level, title, { sourceTask = false } = {}) {
  // Creation preset only. Existing readers still see an ordinary new/L3 plan.
  if (scenario === 'software-site') {
    if (level != null && level !== 'L3') throw Error('软件宣传官网模板仅支持 L3')
    const plan = read('templates/software-site')
    if (title) plan.title = title
    return plan
  }
  if (!schema.properties.scenario.enum.includes(scenario)) throw Error('scenario: new existing feature global fix')
  const scene = read('templates/' + scenario)
  level ??= scene.level
  if (!schema.properties.level.enum.includes(level)) throw Error('level: L1 L2 L3')
  const layout = read('templates/' + level)
  const phases = layout.phases.map((title, i) => ({ id: 'P' + i, title }))
  const tasks = phases.map(({ id }, i) => ({
    id: 'T' + i,
    title:
      level === 'L1'
        ? scene.discover + '，' + scene.deliver
        : i === 0
          ? scene.discover
          : i === 1
            ? scene.deliver
            : scene.close,
    phase: id,
    module: 'M0',
    requirements: ['R0'],
    status: 'Backlog',
    priority: 'P1',
    owner: '待确认',
    depends: i ? ['T' + (i - 1)] : [],
    estimateMinutes: layout.minutes[i],
    estimateSource: 'template',
    uncertainty: '待确认',
    acceptance:
      '待确认：' + (level !== 'L1' && i === 0 ? '说明来源、对象、范围、非目标及可检验的成功条件' : scene.criterion),
    tests: ['待确认：' + (level !== 'L1' && i === 0 ? '用代表性案例核对需求、约束和当前基线' : scene.method)],
    evidence: [],
  }))
  // An existing source task already defines a single independently scoped deliverable.
  if (sourceTask) tasks[1].estimateMinutes += layout.parts.reduce((sum, n) => sum + n, 0)
  else
    for (const [index, minutes] of layout.parts.entries()) {
      const step = scene.work[index]
      const parent = tasks[1]
      const depends = [...parent.depends]
      if (index && ['new', 'global', 'existing'].includes(scenario)) depends.push(tasks.at(-1).id)
      tasks.push({
        ...structuredClone(parent),
        id: 'T' + tasks.length,
        parentTask: parent.id,
        depends,
        title: step.title,
        acceptance: '待确认：' + step.acceptance,
        tests: ['待确认：' + step.test],
        estimateMinutes: minutes,
      })
    }
  if (level === 'L3') {
    tasks[2].acceptance = '待确认：交付说明、恢复条件和遗留风险均经复核'
    tasks[2].tests = ['待确认：演练交付与回退，记录环境、实际结果和责任人']
  }
  return {
    version: 1,
    scenario,
    level,
    title: title || scene.title,
    goal: '待确认',
    scope: '待确认',
    nonGoals: '待确认',
    requirements: [{ id: 'R0', title: title || scene.title, source: '待确认' }],
    phases,
    modules: [{ id: 'M0', title: '核心' }],
    tasks,
    milestones: layout.stageGates
      ? phases.map((phase, i) => ({
          id: 'K' + i,
          title: phase.title + '验收',
          tasks: tasks.filter((t) => t.phase === phase.id).map((t) => t.id),
        }))
      : [{ id: 'K0', title: '交付', tasks: tasks.map((t) => t.id) }],
    risks: level === 'L1' ? [] : [scene.risk],
    inventory: scenario === 'global' ? [{ id: 'I0', title: '待确认', state: '未知' }] : [],
    history: [],
  }
}
export function today() {
  const d = new Date()
  return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
const delivered = (t) => ['Verified', 'Completed'].includes(t.status)
const waiting = (t, map) => t.depends.some((id) => map.get(id)?.status !== 'Verified')
function validateStructure(p) {
  if (!check(p)) throw Error(check.errors.map((e) => e.instancePath + ' ' + e.message).join('\n'))
  const ids = new Set()
  for (const group of [p.tasks, p.phases, p.modules, p.requirements, p.inventory, p.milestones]) {
    for (const item of group) {
      if (ids.has(item.id)) throw Error('重复 ID ' + item.id)
      ids.add(item.id)
    }
  }
}
export function validate(p) {
  validateStructure(p)
  const map = new Map(p.tasks.map((t) => [t.id, t]))
  validateArtifacts(p.tasks, map)
  function need(ok, msg) {
    if (!ok) throw Error(msg)
  }
  const day = today(),
    phases = new Set(p.phases.map((x) => x.id)),
    modules = new Set(p.modules.map((x) => x.id))
  const requirements = new Map(p.requirements.map((r) => [r.id, r]))
  const lastEvent = new Map()
  for (const { transition: e, at } of p.history) {
    if (!e) continue
    const ms = Date.parse(at)
    // Cascading rework can block an already verified downstream task.
    // This is a valid historical event, not a direct user transition.
    const reopened = e.from === 'Verified' && e.to === 'Blocked'
    need(map.has(e.id) && (reopened || transitions[e.from].includes(e.to)), e.id + ' 状态记录无效')
    need(
      Number.isFinite(ms) && ms <= Date.now() + 1000 && ms >= (lastEvent.get(e.id) ?? -Infinity),
      e.id + ' 计时记录无效或时间倒序',
    )
    lastEvent.set(e.id, ms)
  }
  for (const m of p.milestones) for (const id of m.tasks) need(map.has(id), m.id + ' 未知任务 ' + id)
  if (p.scenario === 'global') need(p.inventory.length, '缺少影响清单')
  for (const x of p.inventory)
    need(
      x.state === '未知' ||
        (x.evidence &&
          !pending(x.evidence) &&
          !pending(x.title) &&
          (x.state !== '符合' || !invalidEvidence(x.evidence))),
      x.id + ' 缺少有效调查证据',
    )
  const edges = new Map([...deliveryEdges(p.tasks)].map(([id, deps]) => [id, [...deps]]))
  for (const t of p.tasks) {
    if (!t.parentTask) continue
    const parent = map.get(t.parentTask)
    need(parent && parent.phase === t.phase, t.id + ' 父任务不存在或不在同一阶段')
    need(!delivered(parent) || ['Verified', 'Cancelled'].includes(t.status), parent.id + ' 子任务尚未验收：' + t.id)
    need(parent.status !== 'Cancelled' || t.status === 'Cancelled', parent.id + ' 请先取消子任务 ' + t.id)
  }
  const done = new Set(),
    stack = new Set()
  for (const t of p.tasks) {
    if (done.has(t.id)) continue
    const pending = [{ id: t.id, index: 0 }]
    while (pending.length) {
      const node = pending.at(-1)
      stack.add(node.id)
      const deps = edges.get(node.id)
      if (node.index === deps.length) {
        stack.delete(node.id)
        done.add(node.id)
        pending.pop()
        continue
      }
      const id = deps[node.index++]
      need(map.has(id), '未知依赖 ' + id)
      if (stack.has(id)) throw Error('循环依赖 ' + [...stack, id].join(' → '))
      if (!done.has(id)) pending.push({ id, index: 0 })
    }
  }
  for (const t of p.tasks) {
    const req = (ok, msg) => need(ok, t.id + ' ' + msg)
    req(phases.has(t.phase) && modules.has(t.module) && t.requirements.every((id) => requirements.has(id)), '引用无效')
    req(!t.estimateSource || t.estimateMinutes, '缺少分钟估算')
    req((!t.start && !t.end) || t.start <= t.end, '计划日期错误')
    req(!t.actualEnd || t.actualStart <= t.actualEnd, '实际日期错误')
    req(!(t.actualStart > day || t.actualEnd > day), '实际日期不能在未来')
    req(!t.depends.some((id) => map.get(id).end > t.start), '依赖排期冲突')
    if (['Ready', 'In Progress', 'Completed', 'Verified'].includes(t.status)) {
      req(!waiting(t, map), '前置未验收')
      req(
        ![
          p.title,
          p.goal,
          p.scope,
          p.nonGoals,
          t.title,
          t.owner,
          t.acceptance,
          ...t.tests,
          t.uncertainty,
          ...t.requirements.flatMap((id) => [requirements.get(id).source, requirements.get(id).title]),
        ].some(pending),
        '需补全草案',
      )
    }
    if (t.status === 'In Progress' || delivered(t)) req(t.actualStart, '缺少实际开始')
    if (!delivered(t)) req(!t.actualEnd, '未完成不能记录实际结束')
    if (delivered(t)) req(t.actualEnd, '缺少实际结束')
    if (t.status === 'Verified') requireEvidence(t.evidence.at(-1), t.id)
    if (t.status === 'Blocked') req(t.blocker, '缺少阻塞原因')
    if (['Cancelled', 'Deferred'].includes(t.status)) req(t.reason, '缺少原因')
  }
  codes(p)
  if (p.scheduleStart) {
    const anchor = Date.parse(p.scheduleStart)
    const span = p.tasks.reduce((sum, t) => sum + (t.estimateMinutes ?? (t.hours || 0) * 60) * 60000, 0)
    need(Number.isFinite(anchor) && anchor + span < 8640000000000000, '排期超出可用范围')
  }
  return p
}
export function report(p, day = today()) {
  validate(p)
  const ts = p.tasks,
    n = ts.length,
    map = new Map(ts.map((t) => [t.id, t])),
    inv = p.inventory
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null)
  const count = (f) => ts.filter(f).length
  const verified = count((t) => t.status === 'Verified'),
    completed = count(delivered)
  const active = (t) => !['Cancelled', 'Deferred'].includes(t.status)
  const coveredIds = new Set(ts.filter(active).flatMap((t) => t.requirements))
  const uncovered = p.requirements.filter((x) => !coveredIds.has(x.id))
  const verifiedIds = new Set(ts.filter((t) => t.status === 'Verified').flatMap((t) => t.requirements))
  const unscheduled = count((t) => t.status !== 'Cancelled' && !t.end)
  const scheduled = count((t) => t.status !== 'Cancelled' && t.end)
  const late = ts.filter((t) => t.status !== 'Cancelled' && t.end && (t.actualEnd || day) > t.end).map((t) => t.id)
  const cancelledDeps = ts.filter((t) => active(t) && t.depends.some((id) => map.get(id).status === 'Cancelled'))
  const numbers = codes(p)
  const action = (t) => ({ id: t.id, code: numbers.tasks.get(t.id).code, title: t.title, status: t.status })
  const parents = new Set(
    ts.filter((t) => t.parentTask && !['Verified', 'Cancelled'].includes(t.status)).map((t) => t.parentTask),
  )
  const ordered = ts
    .filter((t) => !waiting(t, map) && !parents.has(t.id))
    .sort((a, b) => a.priority.localeCompare(b.priority))
  const placeholders = ts.filter((t) => active(t) && pending(t.owner))
  const warnings = [
    ...(placeholders.length ? [placeholders.length + ' 项任务尚未指定负责人'] : []),
    ...(p.requirements.some((r) => pending(r.title) || pending(r.source)) ||
    [p.title, p.goal, p.scope, p.nonGoals].some(pending) ||
    ts.some((t) => active(t) && [t.acceptance, t.title, t.uncertainty, ...t.tests].some(pending))
      ? ['草案待确认']
      : []),
    ...uncovered.map((r) => r.id + ' 无有效任务'),
    ...cancelledDeps.map((t) => t.id + ' 依赖已取消任务，请调整依赖或取消后续任务'),
  ]
  return {
    timing: timing(p),
    quality: quality(p, numbers, pending),
    codes: { phases: Object.fromEntries(numbers.phases), tasks: Object.fromEntries(numbers.tasks) },
    total: n,
    completed,
    verified,
    completion: pct(completed, n),
    acceptance: pct(verified, n),
    coverage: pct(coveredIds.size, p.requirements.length),
    verifiedCoverage: pct(verifiedIds.size, p.requirements.length),
    blocked: count((t) => t.status === 'Blocked'),
    waiting: count((t) => active(t) && waiting(t, map)),
    scheduled,
    unscheduled,
    late,
    inventoryCoverage: pct(inv.filter((x) => x.state !== '未知').length, inv.length),
    compliance: pct(inv.filter((x) => x.state === '符合').length, inv.filter((x) => x.state !== '不适用').length),
    passed: verified === n && !warnings.length && inv.every((x) => ['符合', '不适用'].includes(x.state)),
    warnings,
    next: ordered.filter((t) => ['In Progress', 'Ready', 'Completed'].includes(t.status)).map(action),
    backlog: ordered.filter((t) => t.status === 'Backlog').map(action),
  }
}
function record(p, t, status, reason) {
  const entry = { at: new Date().toISOString(), reason, impact: t.id + ' ' + t.status + ' → ' + status }
  entry.transition = { id: t.id, from: t.status, to: status }
  if (t.evidence.length) entry.evidence = [...t.evidence]
  p.history.push(entry)
  t.status = status
}
function reopenDependents(p, id, opt) {
  const affected = new Set([id]),
    children = new Map()
  const edges = deliveryEdges(p.tasks)
  for (const t of p.tasks)
    for (const dep of edges.get(t.id)) {
      if (!children.has(dep)) children.set(dep, [])
      children.get(dep).push(t.id)
    }
  for (const parent of affected) for (const child of children.get(parent) ?? []) affected.add(child)
  const reset = p.tasks.filter(
    (t) => t.id !== id && affected.has(t.id) && ['Ready', 'In Progress', 'Completed', 'Verified'].includes(t.status),
  )
  if (!reset.length) return
  if (!opt.cascade || !opt.reason?.trim())
    throw Error('返工影响 ' + reset.map((t) => t.id).join('、') + '，确认后使用 --cascade --reason 原因')
  for (const t of reset) {
    const reason = '前置 ' + id + ' 返工：' + opt.reason
    record(p, t, t.status === 'Ready' ? 'Backlog' : 'Blocked', reason)
    if (t.status === 'Blocked') t.blocker = reason
    delete t.actualEnd
    t.evidence = []
  }
}
export function change(plan, id, status, opt = {}) {
  const p = structuredClone(validate(plan))
  const t = p.tasks.find((t) => t.id === id)
  if (!t || !transitions[t.status].includes(status)) throw Error('无效任务或状态转换 ' + id + ' → ' + status)
  if (status === 'Verified') {
    requireEvidence(opt.evidence, id)
    if (
      p.tasks.some((child) => child.parentTask === id && child.evidence.some((e) => e.trim() === opt.evidence.trim()))
    )
      throw Error('父任务需补充独立集成验收证据，不能照抄子任务证据')
    if (t.evidence.some((e) => e.trim() === opt.evidence.trim())) throw Error('请提供本次新增验收证据')
    t.evidence.push(opt.evidence.trim())
  }
  if (status === 'Cancelled') {
    const children = p.tasks.filter((child) => child.depends.includes(id) && child.status !== 'Cancelled')
    if (children.length) throw Error('请先调整依赖或取消后续任务 ' + children.map((x) => x.id).join('、'))
  }
  if (t.status === 'Verified') reopenDependents(p, id, opt)
  record(p, t, status, opt.reason || opt.evidence || '执行状态同步')
  if (status === 'In Progress') {
    if (
      !p.scheduleStart &&
      !p.tasks.some((x) => x.actualStart || x.start) &&
      p.tasks.every((x) => x.estimateMinutes || x.hours || x.status === 'Cancelled')
    )
      p.scheduleStart = p.history.at(-1).at
    t.actualStart ??= today()
    delete t.actualEnd
    t.evidence = []
  }
  if (status === 'Completed') t.actualEnd = today()
  if (status === 'Blocked') {
    t.blocker = opt.reason
    delete t.actualEnd
  } else delete t.blocker
  if (['Deferred', 'Cancelled'].includes(status)) t.reason = opt.reason
  else delete t.reason
  validate(p)
  // Preserve existing task references for callers that walk a plan in place.
  for (const [i, old] of plan.tasks.entries()) {
    for (const key of Object.keys(old)) if (!(key in p.tasks[i])) delete old[key]
    Object.assign(old, p.tasks[i])
  }
  if (p.scheduleStart) plan.scheduleStart = p.scheduleStart
  plan.history = p.history
  return plan
}

export function reviseTime(plan, cmd, id, value, opt = {}) {
  const p = structuredClone(validate(plan))
  let impact
  if (cmd === 'estimate') {
    const t = p.tasks.find((t) => t.id === id)
    if (!t || !/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 525600)
      throw Error('请指定任务编号及 1 至 525600 的整数分钟数')
    if (t.actualStart) throw Error('已开工任务保留原估算，新增工作请拆为独立任务')
    if (p.scheduleStart && !opt.reason?.trim()) throw Error('调整已排期计划需 --reason 说明原因')
    impact =
      id + ' 估时 ' + (t.estimateMinutes ?? (t.hours ? t.hours * 60 : '未估算')) + ' → ' + Number(value) + ' 分钟'
    t.estimateMinutes = Number(value)
    t.estimateSource = 'agent'
  } else {
    if (!opt.at) throw Error('请使用 --at 指定带时区的开始时间')
    if (p.scheduleStart && !opt.reason?.trim()) throw Error('重排需 --reason 说明原因')
    if (timing(p).estimateSeconds == null) throw Error('请先为所有有效任务估时并核对依赖')
    impact = '排期起点 ' + (p.scheduleStart ?? '未设置') + ' → ' + opt.at
    p.scheduleStart = opt.at
  }
  p.history.push({ at: new Date().toISOString(), impact, reason: opt.reason || '制定计划' })
  return validate(p)
}
