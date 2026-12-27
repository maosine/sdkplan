// Append-only slots: phase IDs form the first level, owner/child pairs all others.
// A removed or moved entry keeps its slot. Never derive codes from filtered rows.
export function codes(plan, persist = false) {
  const slots = [...(plan.numbering || [])]
  const positions = new Map()
  const counts = new Map()
  function allocate(slot) {
    if (positions.has(slot)) return positions.get(slot)
    const owner = slot.includes('/') ? slot.split('/')[0] : ''
    const n = (counts.get(owner) || 0) + 1
    counts.set(owner, n)
    positions.set(slot, String(n).padStart(2, '0'))
    return positions.get(slot)
  }
  for (const slot of slots) allocate(slot)
  function number(slot) {
    if (!positions.has(slot)) slots.push(slot)
    return allocate(slot)
  }
  const phases = new Map(),
    tasks = new Map(),
    byCode = new Map()
  const ids = new Set(plan.tasks.map((t) => t.id))
  function index(code, id) {
    if ((byCode.has(code) && byCode.get(code) !== id) || (ids.has(code) && code !== id))
      throw Error('层级编号冲突：' + code)
    byCode.set(code, id)
  }
  const used = new Set()
  for (const phase of plan.phases) {
    const standard = 'P' + number(phase.id)
    const code = phase.code || standard
    if (used.has(code) || (phase.code && /^P\d+$/.test(code))) throw Error('阶段代号重复或占用保留编号：' + code)
    used.add(code)
    phases.set(phase.id, { code, standard })
  }
  const children = new Map()
  const queue = []
  for (const task of plan.tasks) {
    const slot = (task.parentTask || task.phase) + '/' + task.id
    const part = number(slot)
    if (!task.parentTask) queue.push({ task, suffix: '-T' + part })
    else {
      if (!children.has(task.parentTask)) children.set(task.parentTask, [])
      children.get(task.parentTask).push({ task, part })
    }
  }
  for (const { task, suffix } of queue) {
    const phase = phases.get(task.phase)
    const code = phase.code + suffix,
      standard = phase.standard + suffix
    index(code, task.id)
    index(standard, task.id)
    tasks.set(task.id, { code, standard })
    for (const child of children.get(task.id) || []) queue.push({ task: child.task, suffix: suffix + '.' + child.part })
  }
  if (persist) plan.numbering = slots
  return {
    phases,
    tasks,
    resolve: (value) =>
      ids.has(value) ? value : byCode.get(typeof value === 'string' ? value.toUpperCase() : value) || value,
  }
}

export function setPhaseCode(plan, phaseId, value) {
  const current = codes(plan, true)
  const phase =
    plan.phases.find((x) => x.id === phaseId) ||
    plan.phases.find((x) => [current.phases.get(x.id).code, current.phases.get(x.id).standard].includes(phaseId))
  if (!phase || !value) throw Error('请指定有效阶段和代号，例如 phase-code P01 SEO')
  const previous = current.phases.get(phase.id)
  if (value === 'reset') delete phase.code
  else {
    if (!/^[A-Za-z][A-Za-z0-9]{0,15}$/.test(value)) throw Error('代号需为字母开头的 1 至 16 位英文字母或数字')
    phase.code = value.toUpperCase()
  }
  const next = codes(plan).phases.get(phase.id).code
  if (previous.code !== next)
    plan.history.push({
      at: new Date().toISOString(),
      reason: '设置阶段代号',
      impact: phase.id + ' 显示编号 ' + previous.code + ' → ' + next,
    })
  return plan
}
