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
export function draft(scenario = 'feature', level, title) {
  if (!schema.properties.scenario.enum.includes(scenario)) throw Error('scenario: new existing feature global fix')
  const scene = read('templates/' + scenario)
  level ??= scene.level
  if (!schema.properties.level.enum.includes(level)) throw Error('level: L1 L2 L3')
  const phases = read('templates/' + level).map((title, i) => ({ id: 'P' + i, title }))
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
    uncertainty: '待确认',
    acceptance:
      '待确认：' + (level !== 'L1' && i === 0 ? '说明来源、对象、范围、非目标及可检验的成功条件' : scene.criterion),
    tests: ['待确认：' + (level !== 'L1' && i === 0 ? '用代表性案例核对需求、约束和当前基线' : scene.method)],
    evidence: [],
  }))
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
    milestones: [{ id: 'K0', title: '交付', tasks: tasks.map((t) => t.id) }],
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
export function validate(p) {
  if (!check(p)) throw Error(check.errors.map((e) => e.instancePath + ' ' + e.message).join('\n'))
  const ids = new Set(),
    map = new Map(p.tasks.map((t) => [t.id, t]))
  function need(ok, msg) {
    if (!ok) throw Error(msg)
  }
  for (const a of [p.tasks, p.phases, p.modules, p.requirements, p.inventory, p.milestones])
    for (const x of a) {
      need(!ids.has(x.id), '重复 ID ' + x.id)
      ids.add(x.id)
    }
  const day = today(),
    phases = new Set(p.phases.map((x) => x.id)),
    modules = new Set(p.modules.map((x) => x.id))
  const requirements = new Map(p.requirements.map((r) => [r.id, r]))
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
  const done = new Set(),
    stack = new Set()
  for (const t of p.tasks) {
    if (done.has(t.id)) continue
    const pending = [{ id: t.id, index: 0 }]
    while (pending.length) {
      const node = pending.at(-1)
      stack.add(node.id)
      const deps = map.get(node.id).depends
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
  const action = (t) => ({ id: t.id, title: t.title, status: t.status })
  const ordered = ts.filter((t) => !waiting(t, map)).sort((a, b) => a.priority.localeCompare(b.priority))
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
  if (t.evidence.length) entry.evidence = [...t.evidence]
  p.history.push(entry)
  t.status = status
}
function reopenDependents(p, id, opt) {
  const affected = new Set([id]),
    children = new Map()
  for (const t of p.tasks)
    for (const dep of t.depends) {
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
  plan.history = p.history
  return plan
}
