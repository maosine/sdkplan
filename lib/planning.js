// Only planning fields can be imported. IDs, state and evidence belong to SDKPlan.
function fields(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('请提供 JSON 对象')
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw Error('未知规划字段 ' + key)
}
function label(s) {
  if (typeof s !== 'string' || !s.trim() || s.length > 160) throw Error('请填写名称（最多 160 字）')
  return s.trim()
}
export function builder(p) {
  const ids = new Set([p.tasks, p.phases, p.modules, p.requirements, p.inventory, p.milestones].flat().map((x) => x.id))
  const keys = new Map()
  let n = p.tasks.length
  return function append(rows, base, milestones, parent) {
    const created = []
    function add(children, from, parent) {
      if (!Array.isArray(children) || !children.length) throw Error('任务列表不能为空')
      for (const row of children) {
        fields(row, [
          'title',
          'key',
          'after',
          'owner',
          'priority',
          'uncertainty',
          'acceptance',
          'test',
          'minutes',
          'children',
        ])
        if (row.minutes != null && !/^[1-9]\d{0,4}$/.test(String(row.minutes))) throw Error('预估请填写正整数分钟')
        const depends = new Set(from.depends)
        if (row.after !== undefined) {
          if (!Array.isArray(row.after)) throw Error('after 需要前置任务键列表')
          for (const key of row.after) {
            if (!keys.has(key)) throw Error('未找到已定义的前置任务 ' + key)
            depends.add(keys.get(key))
          }
        }
        while (ids.has('T' + n)) n++
        const id = 'T' + n++
        const task = {
          id,
          title: label(row.title),
          phase: from.phase,
          module: from.module,
          requirements: [...from.requirements],
          status: 'Backlog',
          priority: row.priority ?? from.priority,
          owner: row.owner ?? from.owner,
          uncertainty: row.uncertainty ?? from.uncertainty,
          depends: [...depends],
          acceptance: row.acceptance?.trim() || '待确认：验收标准',
          tests: [row.test?.trim() || '待确认：验证方法'],
          evidence: [],
        }
        if (parent) task.parentTask = parent
        if (row.minutes != null) task.estimateMinutes = Number(row.minutes)
        p.tasks.push(task)
        created.push(task)
        for (const m of milestones) m.tasks.push(id)
        if (row.key !== undefined) {
          const key = label(row.key)
          if (keys.has(key)) throw Error('重复的任务键 ' + key)
          keys.set(key, id)
        }
        if (row.children !== undefined) add(row.children, task, id)
      }
    }
    add(rows, base, parent)
    return created
  }
}

export function applyBrief(p, brief) {
  fields(brief, ['goal', 'scope', 'nonGoals', 'source', 'phases'])
  for (const k of ['goal', 'scope', 'nonGoals', 'source']) {
    if (brief[k] === undefined || brief[k] === '') continue
    if (typeof brief[k] !== 'string' || !brief[k].trim()) throw Error('请填写 ' + k)
    if (k === 'source') for (const r of p.requirements) r.source = brief[k].trim()
    else p[k] = brief[k].trim()
  }
  if (brief.phases === undefined) return p
  if (!Array.isArray(brief.phases) || !brief.phases.length) throw Error('至少需要一个阶段')
  p.tasks = []
  p.phases = []
  p.milestones = []
  const append = builder(p)
  for (const [i, stage] of brief.phases.entries()) {
    fields(stage, ['title', 'tasks'])
    const phase = { id: 'P' + i, title: label(stage.title) }
    const milestone = { id: 'K' + i, title: phase.title + '验收', tasks: [] }
    p.phases.push(phase)
    p.milestones.push(milestone)
    append(
      stage.tasks,
      {
        phase: phase.id,
        module: p.modules[0].id,
        requirements: [p.requirements[0].id],
        depends: [],
        owner: '待确认',
        priority: 'P1',
        uncertainty: '待确认',
      },
      [milestone],
    )
  }
  return p
}

export function quality(p, numbers, pending) {
  const issues = [],
    index = new Map(p.tasks.map((t) => [t.id, t]))
  const parents = new Set(p.tasks.filter((t) => t.parentTask).map((t) => t.parentTask))
  const open = p.tasks.filter((t) => !['Verified', 'Cancelled'].includes(t.status))
  const waitingParents = new Set(open.map((t) => t.parentTask))
  const focus = new Set(
    open
      .filter(
        (t) =>
          t.status !== 'Deferred' &&
          !waitingParents.has(t.id) &&
          t.depends.every((id) => index.get(id)?.status === 'Verified'),
      )
      .map((t) => t.phase),
  )
  const phases = p.phases.map((phase) => {
    const rows = p.tasks.filter((t) => t.phase === phase.id)
    return {
      id: phase.id,
      code: numbers.phases.get(phase.id).code,
      title: phase.title,
      state: !rows.length
        ? '缺少交付项'
        : rows.every((t) => t.status === 'Verified')
          ? '已验收'
          : rows.every((t) => ['Cancelled', 'Verified'].includes(t.status))
            ? '复核取消范围'
            : focus.has(phase.id)
              ? '当前复核'
              : '等待或后续',
    }
  })
  const note = (message, t) => issues.push({ message, ...(t ? { id: t.id, code: numbers.tasks.get(t.id).code } : {}) })
  if ([p.goal, p.scope, p.nonGoals, ...p.requirements.map((r) => r.source)].some(pending))
    note('补齐目标、范围、排除项和需求来源')
  if (p.level !== 'L1' && open.length && !parents.size) note('计划尚无子任务，复核是否存在多个可独立验收的结果')
  for (const phase of phases) if (phase.state === '缺少交付项') note(phase.code + ' 缺少交付项')
  const seen = new Set()
  for (const t of open) {
    const key = JSON.stringify([t.parentTask || t.phase, t.title.trim()])
    if (seen.has(key)) note('同级任务重名，核对是否重复计量', t)
    seen.add(key)
    if (!parents.has(t.id) && t.estimateMinutes > 15) note('末级任务超过 15 分钟，复核拆分或说明依据', t)
    if (t.parentTask && t.acceptance === index.get(t.parentTask).acceptance && !pending(t.acceptance))
      note('父子验收相同，明确独立产物与集成验证', t)
    if (!focus.has(t.phase) && t.status === 'Backlog') continue
    const missing = []
    if (pending(t.owner)) missing.push('负责人')
    if (pending(t.acceptance)) missing.push('验收标准')
    if (t.tests.some(pending)) missing.push('验证方法')
    if (pending(t.uncertainty)) missing.push('不确定性')
    if (!t.estimateMinutes) missing.push('独立工时')
    if (missing.length) note('补齐' + missing.join('、'), t)
    if (parents.has(t.id) && t.estimateSource === 'template') note('复核父项预估，仅保留集成与验收成本', t)
  }
  return { phases, issues, leaves: p.tasks.length - parents.size }
}
