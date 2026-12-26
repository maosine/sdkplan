import Ajv from 'ajv'
import formats from 'ajv-formats'
import fs from 'node:fs'
import path from 'node:path'
export const kit = path.dirname(import.meta.dirname)
const read = (f) => JSON.parse(fs.readFileSync(path.join(kit, f + '.json'), 'utf8').replace(/^\uFEFF/, ''))
export const schema = read('schema/plan')
const check = formats(new Ajv({ allErrors: true })).compile(schema)
export const transitions = {
  Backlog: ['Ready', 'Deferred', 'Cancelled'],
  Ready: ['In Progress', 'Blocked', 'Deferred', 'Cancelled'],
  'In Progress': ['Completed', 'Blocked', 'Deferred', 'Cancelled'],
  Blocked: ['Ready', 'In Progress', 'Deferred', 'Cancelled'],
  Completed: ['Verified', 'In Progress'],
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
            : '核验覆盖、发布和回退',
    phase: id,
    module: 'M0',
    requirements: ['R0'],
    status: 'Backlog',
    priority: 'P1',
    owner: '待确认',
    depends: i ? ['T' + (i - 1)] : [],
    uncertainty: '待确认',
    acceptance: '待确认',
    tests: ['待确认'],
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
    risks: [],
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
  for (const m of p.milestones) for (const id of m.tasks) need(map.has(id), m.id + ' 未知任务 ' + id)
  if (p.scenario === 'global') need(p.inventory.length, '缺少影响清单')
  for (const x of p.inventory) need(x.state === '未知' || x.evidence, x.id + ' 缺少调查证据')
  const done = new Set(),
    stack = new Set()
  function visit(id) {
    need(map.has(id), '未知依赖 ' + id)
    if (done.has(id)) return
    need(!stack.has(id), '循环依赖 ' + [...stack, id].join(' → '))
    stack.add(id)
    map.get(id).depends.forEach(visit)
    stack.delete(id)
    done.add(id)
  }
  p.tasks.forEach((t) => visit(t.id))
  for (const t of p.tasks) {
    const req = (ok, msg) => need(ok, t.id + ' ' + msg)
    req(
      p.phases.some((x) => x.id === t.phase) &&
        p.modules.some((x) => x.id === t.module) &&
        t.requirements.every((id) => p.requirements.some((x) => x.id === id)),
      '引用无效',
    )
    req((!t.start && !t.end) || t.start <= t.end, '计划日期错误')
    req(!t.actualEnd || t.actualStart <= t.actualEnd, '实际日期错误')
    req(!t.depends.some((id) => map.get(id).end > t.start), '依赖排期冲突')
    if (['Ready', 'In Progress', 'Completed', 'Verified'].includes(t.status)) {
      req(!waiting(t, map), '前置未验收')
      req(
        !JSON.stringify([
          p.goal,
          p.scope,
          p.nonGoals,
          p.requirements,
          t.title,
          t.owner,
          t.acceptance,
          t.tests,
          t.uncertainty,
        ]).includes('待确认'),
        '需补全草案',
      )
    }
    if (t.status === 'In Progress' || delivered(t)) req(t.actualStart, '缺少实际开始')
    if (!delivered(t)) req(!t.actualEnd, '未完成不能记录实际结束')
    if (delivered(t)) req(t.actualEnd, '缺少实际结束')
    if (t.status === 'Verified')
      req(t.evidence.length && !t.evidence.some((x) => /^(待确认|TODO|TBD)$/i.test(x.trim())), '缺少验收证据')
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
  const covered = p.requirements.filter((r) => ts.some((t) => t.requirements.includes(r.id))).length
  return {
    total: n,
    completed,
    verified,
    completion: pct(completed, n),
    acceptance: pct(verified, n),
    coverage: pct(covered, p.requirements.length),
    blocked: count((t) => t.status === 'Blocked'),
    waiting: count((t) => waiting(t, map)),
    late: ts.filter((t) => t.status !== 'Cancelled' && t.end < (t.actualEnd || day)).map((t) => t.id),
    inventoryCoverage: pct(inv.filter((x) => x.state !== '未知').length, inv.length),
    compliance: pct(inv.filter((x) => x.state === '符合').length, inv.filter((x) => x.state !== '不适用').length),
    passed:
      verified === n && covered === p.requirements.length && inv.every((x) => ['符合', '不适用'].includes(x.state)),
    warnings: [
      ...(/待确认/.test(JSON.stringify({ ...p, history: [] })) ? ['草案待确认'] : []),
      ...p.requirements.filter((r) => !ts.some((t) => t.requirements.includes(r.id))).map((r) => r.id + ' 无任务'),
    ],
    next: ts
      .filter((t) => ['In Progress', 'Ready', 'Completed', 'Backlog'].includes(t.status) && !waiting(t, map))
      .sort((a, b) => a.priority.localeCompare(b.priority))
      .map(({ id, title, status }) => ({ id, title, status })),
  }
}
export function change(p, id, status, opt = {}) {
  const t = p.tasks.find((t) => t.id === id)
  if (!t || !transitions[t.status].includes(status)) throw Error('无效任务或状态转换 ' + id + ' → ' + status)
  const impact = id + ' ' + t.status + ' → ' + status
  t.status = status
  if (status === 'In Progress') {
    t.actualStart ??= today()
    delete t.actualEnd
    t.evidence = []
  }
  if (status === 'Completed') t.actualEnd = today()
  if (status === 'Verified' && opt.evidence) t.evidence.push(opt.evidence)
  if (status === 'Blocked') t.blocker = opt.reason
  else delete t.blocker
  if (['Deferred', 'Cancelled'].includes(status)) t.reason = opt.reason
  else delete t.reason
  p.history.push({ at: new Date().toISOString(), reason: opt.reason || opt.evidence || '执行状态同步', impact })
  return validate(p)
}
