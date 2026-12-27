// Pure calculations shared by CLI and browser. All intervals are [start, end) in milliseconds.
const finished = (t) => ['Completed', 'Verified'].includes(t.status)
const excluded = (t) => ['Cancelled', 'Deferred'].includes(t.status)
const sec = (ms) => Math.floor(ms / 1000)
const iso = (ms) => (ms == null ? null : new Date(ms).toISOString())
const duration = (ranges) => ranges.reduce((sum, [a, b]) => sum + b - a, 0)
function union(ranges) {
  let end = -Infinity,
    total = 0
  for (const [a, b] of ranges.sort((x, y) => x[0] - y[0])) {
    total += Math.max(0, b - Math.max(a, end))
    end = Math.max(b, end)
  }
  return total
}
function logs(plan) {
  const index = new Map(plan.tasks.map((t) => [t.id, []]))
  for (const h of plan.history) {
    if (h.transition) {
      const { id, from, to } = h.transition
      index.get(id)?.push({ from, to, at: Date.parse(h.at) })
      continue
    }
    // Read the exact CLI format used before structured transitions were available.
    const match =
      /^([A-Za-z][\w-]*) (Backlog|Ready|In Progress|Blocked|Completed|Verified|Deferred) → (Backlog|Ready|In Progress|Blocked|Completed|Verified|Deferred|Cancelled)$/.exec(
        h.impact,
      )
    if (!match) continue
    const [, id, from, to] = match
    index.get(id)?.push({ from, to, at: Date.parse(h.at) })
  }
  return index
}
function clock(t, events, now) {
  const runs = [],
    pauses = []
  let opened,
    blocked,
    done,
    partial = false,
    previous
  for (const { from, to, at } of events) {
    if (!previous && ['Completed', 'Verified'].includes(from)) partial = true
    if (!Number.isFinite(at)) {
      partial = true
      continue
    }
    if (previous && (previous.at > at || previous.to !== from)) {
      partial = true
      opened = blocked = undefined
    }
    if (from === 'In Progress') {
      if (opened != null) runs.push([opened, at])
      else partial = true
      opened = undefined
    }
    if (blocked != null) {
      pauses.push([blocked, at])
      blocked = undefined
    }
    if (to === 'In Progress') opened = at
    if (['Blocked', 'Deferred'].includes(to)) blocked = at
    if (to === 'Completed') done = at
    previous = { at, to }
  }
  if (previous && previous.to !== t.status) partial = true
  if (opened != null && t.status === 'In Progress') runs.push([opened, Math.max(now, opened)])
  if (blocked != null && ['Blocked', 'Deferred'].includes(t.status)) pauses.push([blocked, Math.max(now, blocked)])
  if (t.actualStart && !runs.length) partial = true
  const active = duration(runs)
  const estimate = t.estimateMinutes ?? (t.hours == null ? null : t.hours * 60)
  const budget = estimate == null ? null : Math.round(estimate * 60000)
  return {
    estimateSeconds: budget == null ? null : sec(budget),
    activeSeconds: partial ? null : sec(active),
    pausedSeconds: sec(duration(pauses)),
    overtimeSeconds: budget == null || partial ? null : sec(Math.max(0, active - budget)),
    remainingSeconds:
      finished(t) || excluded(t)
        ? 0
        : budget == null || partial || active >= budget
          ? null
          : Math.ceil((budget - active) / 1000),
    startedAt: iso(runs[0]?.[0]),
    finishedAt: finished(t) ? iso(done) : null,
    runs,
    pauses,
  }
}
// These intervals remain visible and count towards elapsed time. Exclude
// ambiguous logs only from training estimates, never from acceptance.
function reviewTiming(tasks, byId) {
  const delivered = tasks
    .filter(finished)
    .map((t) => byId[t.id])
    .filter((x) => x.activeSeconds != null && x.finishedAt && x.startedAt)
  delivered.sort((a, b) => a.runs[0][0] - b.runs[0][0])
  for (const [i, x] of delivered.entries()) {
    if (x.activeSeconds < 30 && x.estimateSeconds >= 300) x.timingNote = '计时不足 30 秒且预估至少 5 分钟'
    const prev = delivered[i - 1]
    if (!prev || x.runs.length !== 1 || prev.runs.length !== 1) continue
    const [a, b] = prev.runs[0],
      [c, d] = x.runs[0]
    if (c < b && c - a <= 10000 && Math.abs(d - b) <= 10000) {
      x.timingNote = prev.timingNote = '多项任务几乎同时开工和交付，可能为批量登记'
    }
  }
  return delivered.filter((x) => x.timingNote).length
}
// A parent has its own integration work after its children. Keep these edges
// separate from the explicit prerequisites stored in the plan.
export function deliveryEdges(tasks) {
  const edges = new Map(tasks.map((t) => [t.id, new Set(t.depends)]))
  for (const t of tasks) if (t.parentTask) edges.get(t.parentTask)?.add(t.id)
  return edges
}
// Topological longest path, including parallel branches and joins. Unknown estimates propagate.
export function timing(plan, now = Date.now()) {
  const tasks = plan.tasks
  const edges = deliveryEdges(tasks)
  for (const t of tasks) if (t.parentTask && t.status === 'Cancelled') edges.get(t.parentTask)?.delete(t.id)
  const entries = logs(plan)
  const byId = Object.create(null),
    children = new Map(),
    degree = new Map(),
    queue = []
  const allRuns = [],
    allPauses = []
  let overtimeSeconds = 0,
    workSeconds = 0,
    missing = 0,
    unknownActual = 0
  const overtime = []
  for (const t of tasks) {
    const x = (byId[t.id] = clock(t, entries.get(t.id), now))
    for (const run of x.runs) allRuns.push(run)
    for (const pause of x.pauses) allPauses.push(pause)
    if (x.activeSeconds == null) unknownActual++
    if (x.overtimeSeconds > 0) {
      overtime.push(t.id)
      overtimeSeconds += x.overtimeSeconds
    }
    if (t.status !== 'Cancelled') {
      if (x.estimateSeconds == null) missing++
      else workSeconds += x.estimateSeconds
    }
    const deps = edges.get(t.id)
    degree.set(t.id, deps.size)
    if (!deps.size) queue.push(t)
    for (const id of deps) {
      if (!children.has(id)) children.set(id, [])
      children.get(id).push(t)
    }
  }
  const anchor = plan.scheduleStart ? Date.parse(plan.scheduleStart) : null
  let estimate = 0,
    remaining = 0,
    last = 0,
    outstanding = false,
    uncertain = false,
    hasWork = false
  for (const t of queue) {
    const x = byId[t.id]
    let offset = 0,
      wait = 0
    for (const id of edges.get(t.id)) {
      const dep = byId[id]
      offset = dep.endOffset == null || offset == null ? null : Math.max(offset, dep.endOffset)
      wait = dep.pathRemaining == null || wait == null ? null : Math.max(wait, dep.pathRemaining)
    }
    x.startOffset = offset
    x.endOffset = offset == null || x.estimateSeconds == null ? null : offset + x.estimateSeconds
    if (t.status === 'Cancelled') x.startOffset = x.endOffset = null
    x.plannedStart = iso(anchor == null || x.startOffset == null ? null : anchor + x.startOffset * 1000)
    x.plannedEnd = iso(anchor == null || x.endOffset == null ? null : anchor + x.endOffset * 1000)
    x.pathRemaining = wait == null || x.remainingSeconds == null ? null : wait + x.remainingSeconds
    if (t.status !== 'Cancelled') {
      hasWork = true
      estimate = Math.max(estimate, x.endOffset ?? 0)
      if (!finished(t)) outstanding = true
      else if (x.finishedAt) last = Math.max(last, Date.parse(x.finishedAt))
      else uncertain = true
      if (t.status === 'Deferred' || x.pathRemaining == null) remaining = null
      else if (remaining != null) remaining = Math.max(remaining, x.pathRemaining)
    }
    for (const child of children.get(t.id) ?? []) {
      degree.set(child.id, degree.get(child.id) - 1)
      if (!degree.get(child.id)) queue.push(child)
    }
  }
  const estimateSeconds =
    missing || !hasWork || tasks.some((t) => t.status !== 'Cancelled' && byId[t.id].endOffset == null) ? null : estimate
  const deadline = anchor == null || estimateSeconds == null ? null : anchor + estimateSeconds * 1000
  const end = outstanding ? now : uncertain || !last ? null : last
  const paused = tasks.some((t) => ['Blocked', 'Deferred'].includes(t.status))
  const projected =
    remaining == null || paused || !outstanding || anchor == null ? null : Math.max(now, anchor) + remaining * 1000
  return {
    byId,
    reviewCount: reviewTiming(tasks, byId),
    autoStart: !anchor && tasks.every((t) => !t.actualStart && !t.start),
    ticking:
      tasks.some((t) => ['In Progress', 'Blocked', 'Deferred'].includes(t.status)) ||
      Boolean(outstanding && anchor != null),
    estimateSeconds,
    workSeconds: missing ? null : workSeconds,
    missing,
    unknownActual,
    activeSeconds: sec(union(allRuns)),
    pausedSeconds: sec(union(allPauses)),
    remainingSeconds: remaining,
    overtime,
    overtimeSeconds,
    deadline: iso(deadline),
    projectedEnd: iso(projected),
    delaySeconds: deadline == null || end == null ? null : sec(Math.max(0, end - deadline)),
    paused,
  }
}
