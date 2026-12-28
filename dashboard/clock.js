export function span(s) {
  if (s == null) return '未知'
  if (s < 60) return s + '秒'
  const h = Math.floor(s / 3600),
    m = Math.floor(s / 60) % 60
  return (h ? h + '小时' : '') + (m ? m + (s % 60 ? '分' : '分钟') : '') + (s % 60 ? (s % 60) + '秒' : '')
}
export const stamp = (iso) => (iso != null ? new Date(iso).toLocaleString('zh-CN', { hour12: false }) : '—')
export function delayText(metrics) {
  const c = metrics.timing
  const delay =
    c.delaySeconds == null
      ? c.estimateSeconds == null
        ? '估时不全'
        : c.deadline
          ? '缺少完成时间'
          : c.autoStart
            ? '首次开工后排期'
            : '未设置起点'
      : c.delaySeconds
        ? '计划延期 ' + span(c.delaySeconds)
        : '计划未延期'
  return (
    (c.missing || c.unknownActual
      ? c.overtime.length
        ? '至少 ' + c.overtime.length + ' 项超时'
        : '超时数据不全'
      : c.overtime.length + ' 项超时') +
    ' · ' +
    delay +
    (metrics.late.length ? ' · ' + metrics.late.length + ' 项超过日期期限' : '')
  )
}
export function timePanel(c) {
  const items = [
    ['预估总耗时', span(c.estimateSeconds)],
    [
      '已执行',
      c.unknownActual ? (c.activeSeconds ? '至少 ' + span(c.activeSeconds) : '记录不全') : span(c.activeSeconds),
    ],
    ['预计剩余执行', c.remainingSeconds == null ? '待评估' : span(c.remainingSeconds)],
    ['暂停累计', span(c.pausedSeconds)],
    [
      '任务超时合计',
      c.missing || c.unknownActual
        ? c.overtimeSeconds
          ? '至少 ' + span(c.overtimeSeconds)
          : '未知'
        : span(c.overtimeSeconds),
    ],
  ]
  const note = c.missing
    ? c.missing + ' 项未估时'
    : c.deadline
      ? '计划完成 ' + stamp(c.deadline)
      : c.autoStart
        ? '首次开工时确定排期'
        : '未设置分钟排期'
  return (
    '<div class="clock-grid">' +
    items.map(([k, v]) => '<div><span>' + k + '</span><b>' + v + '</b></div>').join('') +
    '</div><div class="clock-note">' +
    note +
    (c.paused ? ' · 等待恢复后预测完成时间' : c.projectedEnd ? ' · 预计完成 ' + stamp(c.projectedEnd) : '') +
    ' · 并行执行区间已去重' +
    (c.reviewCount ? ' · ' + c.reviewCount + ' 项计时待核对，未用于估时校准' : '') +
    '</div>'
  )
}
export function taskTime(x) {
  return (
    (x.timingNote ? '待核对 · ' : '') +
    (x.activeSeconds == null ? '未知' : span(x.activeSeconds)) +
    ' / ' +
    (x.estimateSeconds == null ? '未估时' : span(x.estimateSeconds)) +
    (x.overtimeSeconds ? ' · 超时 ' + span(x.overtimeSeconds) : '')
  )
}
// Calendar dates describe inclusive days. Only logged runs describe elapsed time.
function calendar(from, to) {
  const end = new Date((to || from) + 'T00:00:00')
  end.setDate(end.getDate() + 1)
  return [Date.parse(from + 'T00:00:00'), end.getTime()]
}
// Flatten iteratively so display depth is independent of the JavaScript call stack.
export function outline(tasks, folded = new Set()) {
  const ids = new Set(tasks.map((t) => t.id))
  const children = new Map()
  for (const t of tasks) {
    const key = ids.has(t.parentTask) ? t.parentTask : ''
    if (!children.has(key)) children.set(key, [])
    children.get(key).push(t)
  }
  const stack = (children.get('') || []).map((t) => ({ t, depth: 0 })).reverse()
  const result = []
  while (stack.length) {
    const { t, depth } = stack.pop()
    const subs = children.get(t.id) || []
    const collapsed = folded.has('task:' + t.id)
    result.push({ t, depth, count: subs.length, collapsed })
    if (!collapsed) for (let i = subs.length - 1; i >= 0; i--) stack.push({ t: subs[i], depth: depth + 1 })
  }
  return result
}
export function branchToggle({ t, count, collapsed }, code = t.displayCode || t.id) {
  return count
    ? `<button type="button" class="branch-toggle" data-fold-task="${t.id}" aria-expanded="${!collapsed}" aria-label="${collapsed ? '展开' : '折叠'} ${code} 的 ${count} 个子任务"></button>`
    : ''
}
export function plot(ts, c, zoom, esc, labels, width, groups = [], folded = new Set()) {
  const relative = !ts.some((t) => t.start || t.actualStart || c.byId[t.id].plannedStart || c.byId[t.id].runs.length)
  const rows = ts.map((t) => {
    const x = c.byId[t.id],
      bars = []
    if (x.plannedEnd) bars.push([Date.parse(x.plannedStart), Date.parse(x.plannedEnd), 'planned'])
    else if (t.start && t.status !== 'Cancelled') bars.push([...calendar(t.start, t.end), 'planned'])
    else if (relative && x.endOffset != null) bars.push([x.startOffset * 1000, x.endOffset * 1000, 'planned'])
    for (const run of x.runs) bars.push([...run, 'actual'])
    if (!x.runs.length && t.actualStart) bars.push([...calendar(t.actualStart, t.actualEnd), 'dates'])
    return { t, x, bars }
  })
  let min = Infinity,
    max = -Infinity
  for (const { bars } of rows)
    for (const [a, b] of bars) {
      min = Math.min(min, a)
      max = Math.max(max, b)
    }
  if (!Number.isFinite(min)) return ''
  const range = Math.max(1000, max - min)
  const unit = range < 60000 ? '秒' : range <= 3600000 * 12 ? '分钟' : range <= 3600000 * 72 ? '小时' : '天'
  const title = (a) => (relative ? '起点 + ' + span(Math.round(a / 1000)) : stamp(a))
  const labelWidth = width < 600 ? 160 : Math.min(360, Math.max(242, Math.round(width * 0.34)))
  const space = Math.max(180, width - labelWidth - 50)
  let ticks = Math.max(1, Math.min(Math.floor(range / 1000), Math.floor((space * zoom) / 145)))
  if (relative && range % 60000 === 0 && range / ticks >= 60000) {
    while (ticks > 1 && range % (ticks * 60000) !== 0 && ticks > (space * zoom) / 260) ticks--
  }
  const step = range / ticks
  const short = (a) => {
    if (relative) return '+' + span(Math.round(a / 1000))
    const d = new Date(a)
    const time = d.toTimeString().slice(0, step < 60000 ? 8 : 5)
    return (
      (new Date(min).toDateString() === new Date(max).toDateString()
        ? ''
        : d.getMonth() + 1 + '/' + d.getDate() + ' ') + time
    )
  }
  const axis = Array.from({ length: ticks + 1 }, (_, i) => {
    const a = min + i * step
    return `<span title="${title(a)}" style="left:${(100 * i) / ticks}%;transform:translateX(-${i === 0 ? 0 : i === ticks ? 100 : 50}%)">${short(a)}</span>`
  }).join('')
  const bar = (t, [a, b, type]) => {
    const text =
      labels[t.status] +
      ' · ' +
      (type === 'dates'
        ? '仅日期记录 ' + t.actualStart + (t.actualEnd ? ' 至 ' + t.actualEnd : ' 开工')
        : (type === 'actual' ? '实际执行 ' : '计划 ') + title(a) + ' — ' + title(b))
    return `<button data-id="${t.id}" aria-label="${esc(t.title)} ${text}" title="${text}" class="bar ${type}" style="left:${(100 * (a - min)) / range}%;width:${(100 * (b - a)) / range}%"></button>`
  }
  const indexed = new Map(rows.map((row) => [row.t.id, row]))
  const ranges = new Map()
  if (ts.some((t) => t.parentTask)) {
    for (const { t } of outline(ts).reverse()) {
      const extent = ranges.get(t.id) || [Infinity, -Infinity]
      for (const [start, end] of indexed.get(t.id).bars) {
        extent[0] = Math.min(extent[0], start)
        extent[1] = Math.max(extent[1], end)
      }
      ranges.set(t.id, extent)
      if (t.parentTask) {
        const parent = ranges.get(t.parentTask) || [Infinity, -Infinity]
        ranges.set(t.parentTask, [Math.min(parent[0], extent[0]), Math.max(parent[1], extent[1])])
      }
    }
  }
  const taskRow = ({ t, x, bars }, child, node) => {
    const name = esc((t.displayCode || t.id) + ' ' + t.title)
    const nested = node && (node.depth || node.count)
    const toggle = nested ? branchToggle(node) : ''
    const depth = nested ? `<span class="depth-tag">${node.depth + 2}级</span>` : ''
    const extent = node?.collapsed && node.count && ranges.get(t.id)
    const summary =
      extent && Number.isFinite(extent[0])
        ? `<span class="branch-range" title="含子任务 · ${title(extent[0])} — ${title(extent[1])}" style="left:${(100 * (extent[0] - min)) / range}%;width:${(100 * (extent[1] - extent[0])) / range}%"></span>`
        : ''
    return `<div class="plot${child ? ' child' : ''}" data-state="${t.status}">
 ${nested ? `<div class="label tree-label" style="--depth:${Math.min(node.depth, 8)}">${toggle}` : ''}
 <button class="${nested ? 'tree-name' : 'label'}" data-id="${t.id}" title="${name} · ${labels[t.status]} · ${taskTime(x)}">${t.displayCode ? `<span class="task-code">${esc(t.displayCode)}</span><b>${esc(t.title)}</b>` : `<b>${name}</b>`}<span class="task-meta">${depth}<span class="state-label">${labels[t.status]}</span><span class="task-duration">${taskTime(x)}</span></span></button>${nested ? '</div>' : ''}
 <div class="axis">${summary}${bars.map((b) => bar(t, b)).join('') || (t.status === 'Cancelled' ? '<span>已取消</span>' : '<span>未排期</span>')}</div></div>`
  }
  let body = ''
  if (groups.length) {
    const known = new Set(groups.map((g) => g.id).filter((id) => id !== 'other'))
    const rest = rows.filter(({ t }) => !known.has(t.phase))
    const hasOther = groups.some((g) => g.id === 'other')
    for (const g of groups) {
      const items = g.id === 'other' ? rest : rows.filter(({ t }) => t.phase === g.id)
      if (!items.length) continue
      let a = Infinity,
        b = -Infinity
      for (const { bars } of items)
        for (const [s, e] of bars) {
          a = Math.min(a, s)
          b = Math.max(b, e)
        }
      const span = Number.isFinite(a)
        ? `<span class="phase-span" style="left:${(100 * (a - min)) / range}%;width:${(100 * (b - a)) / range}%"></span>`
        : ''
      const name = esc(g.title || '')
      const meta = esc(g.meta || '')
      body += `<button type="button" class="plot group" data-fold-phase="${esc(g.id)}"
        aria-expanded="${!g.collapsed}" title="${name} · ${meta}">
 <span class="label group-label"><span class="phase-no">${esc(g.index || '')}</span><b>${name}</b>${g.state ? `<span class="tag ${esc(g.tone || 'todo')}">${esc(g.state)}</span>` : ''}<span class="group-meta">${meta}</span></span>
 <span class="axis group-axis">${span}</span></button>`
      if (!g.collapsed)
        body += outline(
          items.map((row) => row.t),
          folded,
        )
          .map((node) => taskRow(indexed.get(node.t.id), true, node))
          .join('')
    }
    if (!hasOther && rest.length) body += rest.map((row) => taskRow(row, true)).join('')
  } else body = rows.map((row) => taskRow(row, false)).join('')
  const states = new Set(rows.map(({ t }) => t.status))
  const key = Object.keys(labels)
    .filter((state) => states.has(state))
    .map((state) => `<span data-state="${state}">${labels[state]}</span>`)
    .join('')
  const dates = rows.some((row) => row.bars.some((b) => b[2] === 'dates'))
  return `<div class="panel gantt">
 <div class="line"><b>${relative ? '相对排期' : '任务排期 · ' + new Date(min).toLocaleDateString('zh-CN')} · ${unit}</b>
 <div class="chart-tools">${groups.length ? `<div><button data-fold-all="expand" ${groups.every((g) => !g.collapsed) && !ts.some((t) => folded.has('task:' + t.parentTask)) ? 'disabled' : ''}>全部展开</button><button data-fold-all="collapse" ${groups.every((g) => g.collapsed) ? 'disabled' : ''}>全部折叠</button></div>` : ''}
 <div><button data-z="0.5" aria-label="缩小" ${zoom === 1 ? 'disabled' : ''}>−</button><button data-z="fit">适应窗口</button><button data-z="2" aria-label="放大" ${zoom === 64 ? 'disabled' : ''}>＋</button></div></div></div>
 <div class="legend"><b>任务状态</b>${key}<span class="actual">实际执行</span>${dates ? '<span class="dates">仅日期记录，耗时未知</span>' : ''}</div>
 <div class="scroll" style="--label:${labelWidth}px;--tick:${100 / ticks}%">
 <div class="chart" style="width:calc(var(--label) + (100% - var(--label)) * ${zoom})">
 <div class="plot"><b class="label">状态 · 执行 / 预估</b><div class="axis">${axis}</div></div>
 ${body}</div></div></div>`
}

export function scheduleFields(t, x) {
  return [
    [
      '预估来源',
      { template: '模板参考，待结合任务复核', history: '历史样本校准', agent: '任务单独估算' }[t.estimateSource] ||
        (x.estimateSeconds == null ? '待评估' : '计划文件'),
    ],
    [
      '计划区间',
      x.plannedEnd
        ? stamp(x.plannedStart) + ' 至 ' + stamp(x.plannedEnd)
        : t.start
          ? t.start + ' 至 ' + t.end
          : '未设置',
    ],
    [
      '实际区间',
      x.startedAt
        ? stamp(x.startedAt) + ' 至 ' + (x.finishedAt ? stamp(x.finishedAt) : '尚未完成')
        : t.actualStart
          ? t.actualStart + ' 至 ' + (t.actualEnd || '尚未完成')
          : '未开始',
    ],
  ]
}
