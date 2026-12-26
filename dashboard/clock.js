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
    ' · 并行执行区间已去重</div>'
  )
}
export function taskTime(x) {
  return (
    (x.activeSeconds == null ? '未知' : span(x.activeSeconds)) +
    ' / ' +
    (x.estimateSeconds == null ? '未估时' : span(x.estimateSeconds)) +
    (x.overtimeSeconds ? ' · 超时 ' + span(x.overtimeSeconds) : '')
  )
}
export function plot(ts, c, zoom, esc) {
  const day = 86400000,
    now = Date.now()
  const relative =
    ts.some((t) => c.byId[t.id].endOffset != null) &&
    !ts.some((t) => t.start || t.actualStart || c.byId[t.id].plannedStart)
  const rows = ts.map((t) => {
    const x = c.byId[t.id]
    const bars = []
    const status = t.status === 'Verified' ? '' : t.status === 'Blocked' ? 'blocked' : 'pending'
    if (x.plannedEnd) bars.push([Date.parse(x.plannedStart), Date.parse(x.plannedEnd), status])
    else if (t.start) bars.push([Date.parse(t.start + 'T00:00:00'), Date.parse(t.end + 'T23:59:59') + 1000, status])
    else if (relative && x.endOffset != null) bars.push([x.startOffset * 1000, x.endOffset * 1000, status])
    for (const [a, b] of x.runs) bars.push([a, b, 'actual'])
    if (!x.runs.length && t.actualStart) {
      const a = Date.parse(t.actualStart + 'T00:00:00')
      bars.push([
        a,
        t.actualEnd ? Date.parse(t.actualEnd + 'T23:59:59') + 1000 : t.status === 'In Progress' ? now : a,
        'actual',
      ])
    }
    return { t, bars }
  })
  let min = Infinity,
    max = -Infinity
  for (const { bars } of rows)
    for (const [a, b] of bars) {
      min = Math.min(min, a)
      max = Math.max(max, b)
    }
  if (!isFinite(min)) return ''
  const range = Math.max(60000, max - min)
  const unit = range <= 120 * 60000 ? 60000 : range <= 72 * 3600000 ? 3600000 : day
  const px = Math.min(zoom, (50000 * unit) / range)
  const step = Math.ceil(105 / px) * unit
  const left = (a) => ((a - min) / unit) * px
  const title = (a) => (relative ? '起点 + ' + span(Math.floor(a / 1000)) : stamp(a))
  const axisLabel = (a) =>
    relative
      ? title(a)
      : new Date(a).toLocaleString(
          'zh-CN',
          unit === day
            ? { year: 'numeric', month: '2-digit', day: '2-digit' }
            : { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false },
        )
  let axis = ''
  for (let a = min; a < max; a += step) axis += '<span style="left:' + left(a) + 'px">' + axisLabel(a) + '</span>'
  const row = (label, content) => '<div class="plot">' + label + '<div class="axis">' + content + '</div></div>'
  const bar = (t, [a, b, style]) =>
    '<button data-id="' +
    t.id +
    '" title="' +
    (style === 'actual' ? '实际 ' : '计划 ') +
    title(a) +
    ' — ' +
    title(b) +
    '" class="bar ' +
    style +
    '" style="left:' +
    left(a) +
    'px;width:' +
    Math.max(5, left(b) - left(a)) +
    'px">' +
    t.id +
    '</button>'
  return (
    '<div class="panel">' +
    '<div class="line"><b>' +
    (relative ? '相对排期' : '计划区间 · 橙线为实际执行') +
    ' · ' +
    (unit === day ? '天' : unit === 60000 ? '分钟' : '小时') +
    '</b><div><button data-z="0.5" aria-label="缩小">−</button> <button data-z="2" aria-label="放大">＋</button></div></div>' +
    '<div class="scroll"><div style="width:' +
    ((range / unit) * px + 330) +
    'px;--tick:' +
    (step / unit) * px +
    'px">' +
    row('<div class="label">任务 / 依赖</div>', axis) +
    rows
      .map(({ t, bars }) =>
        row(
          '<button class="label" data-id="' + t.id + '">' + t.id + ' ' + esc(t.title) + '</button>',
          bars.map((b) => bar(t, b)).join('') || '<span>暂无区间</span>',
        ),
      )
      .join('') +
    '</div></div></div>'
  )
}
