const $ = (s) => document.querySelector(s),
  esc = (x) =>
    String(x ?? '—')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
const views = ['计划总览', '甘特图', '看板', '时间线', '任务列表']
let page = 0,
  zoom = 36,
  p,
  r,
  cache,
  selected
const tag = (t) => '<span class="tag ' + t.status + '">' + labels[t.status] + '</span>'
const line = (a, b) => '<div class="line"><b>' + a + '</b><span>' + b + '</span></div>'
const track = (x) => '<div class="track"><div style="width:' + x + '%"></div></div>'
const card = (t) =>
  '<button class="card" data-id="' +
  t.id +
  '">' +
  line(t.id, priorities[t.priority]) +
  esc(t.title) +
  '<span>' +
  esc(t.owner) +
  ' · ' +
  esc(t.end) +
  '</span>' +
  tag(t) +
  '</button>'
const table = (ts) =>
  '<div class="panel scroll"><div class="row"><span>编号</span>任务<span>状态</span>负责人<span>截止日期</span></div>' +
  ts
    .map(
      (t) =>
        '<button class="row" data-id="' +
        t.id +
        '">' +
        t.id +
        '<b>' +
        esc(t.title) +
        '</b>' +
        tag(t) +
        '<span>' +
        esc(t.owner) +
        '</span><span class="' +
        (r.late.includes(t.id) ? 'red' : '') +
        '">' +
        esc(t.end) +
        '</span></button>',
    )
    .join('') +
  '</div>'
function delayText(metrics) {
  if (!metrics.scheduled) return metrics.unscheduled ? '未排期，无法判断延期' : '无适用任务'
  return metrics.late.length + ' 项延期' + (metrics.unscheduled ? ' · ' + metrics.unscheduled + ' 项未排期' : '')
}
function overview() {
  const index = new Map(p.tasks.map((t) => [t.id, t]))
  const next = r.next.map((x) => index.get(x.id))
  const backlog = r.backlog.map((x) => index.get(x.id))
  const pending = p.tasks.filter((t) => t.status === 'Blocked')
  const history = p.history
    .slice()
    .reverse()
    .map(
      (x) =>
        '<p>' +
        esc(new Date(x.at).toLocaleString('zh-CN')) +
        ' · ' +
        esc(
          x.impact.replace(
            /In Progress|Backlog|Ready|Blocked|Completed|Verified|Deferred|Cancelled/g,
            (s) => labels[s],
          ),
        ) +
        '<br>' +
        esc(x.reason) +
        (x.evidence ? '<br>证据：' + esc(x.evidence.join(' · ')) : '') +
        '</p>',
    )
    .join('')
  const stats = [
    ['任务完成', r.completion + '%', r.completed + ' / ' + r.total + ' 项交付'],
    ['验收通过', r.acceptance + '%', r.verified + ' 项已验证'],
    ['需求关联', r.coverage + '%', p.requirements.length + ' 项需求 · 已有验收任务 ' + r.verifiedCoverage + '%'],
    ['风险任务', r.blocked + ' 阻塞', delayText(r) + ' · ' + r.waiting + ' 等待依赖'],
  ]
  return (
    '<p class="verdict">' +
    (r.passed ? '计划已通过验收' : r.verified === r.total ? '任务已验收，计划仍有未满足的条件' : '计划尚未全部验收') +
    '</p><div class="stats">' +
    stats
      .map(([k, v, d]) => '<div class="stat"><span>' + k + '</span><strong>' + v + '</strong>' + d + '</div>')
      .join('') +
    '</div><div class="split"><div class="panel"><h2>阶段进度</h2>' +
    p.phases
      .map((a) => {
        const items = p.tasks.filter((t) => t.phase === a.id),
          n = items.filter((t) => t.status === 'Verified').length
        return line(esc(a.title), n + ' / ' + items.length + ' 已验收') + track((n / (items.length || 1)) * 100)
      })
      .join('') +
    '</div><div class="panel"><h2>里程碑</h2>' +
    p.milestones
      .map((m) =>
        line(
          '◇ ' + esc(m.title),
          m.tasks.every((id) => index.get(id).status === 'Verified') ? '已通过' : m.due || '未排期',
        ),
      )
      .join('') +
    '<p>' +
    esc(r.warnings.join(' · ')) +
    '</p>' +
    p.risks.map((x) => '<p>' + esc(x) + '</p>').join('') +
    '</div></div>' +
    '<h2>下一步</h2>' +
    (next.length ? table(next) : '<p>暂无可直接推进的任务</p>') +
    (pending.length ? '<h2>阻塞任务</h2>' + table(pending) : '') +
    (backlog.length
      ? '<details class="panel"><summary>待细化任务（' + backlog.length + '）</summary>' + table(backlog) + '</details>'
      : '') +
    (p.inventory.length
      ? '<details class="panel"><summary>影响清单（' +
        p.inventory.length +
        '） · 调查 ' +
        r.inventoryCoverage +
        '% · 清单内符合 ' +
        (r.compliance === null ? '—' : r.compliance + '%') +
        '</summary>' +
        p.inventory.map((x) => line(esc(x.title), x.state + ' ' + esc(x.evidence))).join('') +
        '</details>'
      : '') +
    (history
      ? '<details class="panel"><summary>变更记录（' + p.history.length + '）</summary>' + history + '</details>'
      : '')
  )
}
function gantt(ts) {
  const ongoing = (t) => t.actualStart && !t.actualEnd && ['In Progress', 'Blocked'].includes(t.status)
  const dates = ts
    .flatMap((t) => [t.start, t.end, t.actualStart, ongoing(t) ? data.day : t.actualEnd])
    .filter(Boolean)
    .sort()
  if (!dates.length) return '<p>暂无排期</p>' + table(ts)
  const day = 86400000,
    start = Date.parse(dates[0]),
    at = (d) => (Date.parse(d) - start) / day,
    n = at(dates.at(-1)) + 1
  const px = Math.min(zoom, 50000 / n),
    step = Math.ceil(87 / px)
  let axis = ''
  for (let i = 0; i < n; i += step)
    axis += '<span style="left:' + i * px + 'px">' + new Date(start + i * day).toISOString().slice(0, 10) + '</span>'
  const row = (label, content) => '<div class="plot">' + label + '<div class="axis">' + content + '</div></div>'
  const bar = (t, a, b, c) =>
    !a
      ? ''
      : '<button data-id="' +
        t.id +
        '" title="' +
        a +
        ' — ' +
        (b || '进行中') +
        '" class="bar ' +
        c +
        '" style="left:' +
        at(a) * px +
        'px;width:' +
        (at(b || a) - at(a) + 1) * px +
        'px">' +
        t.id +
        '</button>'
  return (
    '<div class="panel">' +
    line('计划区间 · 橙线为实际记录', '<button data-z="0.5">−</button> <button data-z="2">＋</button>') +
    '<div class="scroll"><div style="width:' +
    (n * px + 305) +
    'px;--tick:' +
    step * px +
    'px">' +
    row('<div class="label">任务 / 依赖</div>', axis) +
    ts
      .map((t) =>
        row(
          '<button class="label" data-id="' + t.id + '">' + t.id + ' ' + esc(t.title) + '</button>',
          (t.start
            ? bar(t, t.start, t.end, t.status === 'Verified' ? '' : t.status === 'Blocked' ? 'blocked' : 'pending')
            : '<span>未排期</span>') + bar(t, t.actualStart, ongoing(t) ? data.day : t.actualEnd, 'actual'),
        ),
      )
      .join('') +
    '</div></div></div>'
  )
}
function timeline(ts) {
  const events = ts.flatMap((t) =>
    [
      ['开始', t.start],
      ['截止', t.end],
      ['实际开始', t.actualStart],
      ['实际完成', t.actualEnd],
    ]
      .filter((x) => x[1] || (!t.start && x[0] === '开始'))
      .map(([k, d]) => [d || '未排期', k, card(t)]),
  )
  for (const m of p.milestones)
    if (m.tasks.some((id) => ts.some((t) => t.id === id))) events.push([m.due || '未排期', '里程碑', esc(m.title)])
  return (
    '<div class="panel">' +
    events
      .sort(([a], [b]) => (a > b ? 1 : a < b ? -1 : 0))
      .map(([d, k, x]) => '<div class="event"><b>' + d + ' · ' + k + '</b><div>' + x + '</div></div>')
      .join('') +
    '</div>'
  )
}
function render() {
  $('nav').innerHTML = views
    .map(
      (v, i) =>
        '<button data-page="' +
        i +
        '" class="' +
        (page === i ? 'active' : '') +
        '"><b>' +
        ['◫', '▤', '▥', '◷', '☷'][i] +
        '</b>' +
        v +
        '</button>',
    )
    .join('')
  if (!p) return
  $('#crumb').textContent = '项目空间 / ' + views[page]
  $('h1').textContent = p.title
  $('#goal').textContent = levels[p.level] + ' · ' + p.goal
  $('#filters').style.display = page ? 'flex' : 'none'
  const ts = p.tasks.filter(
    (t) =>
      (!$('#status').value || t.status === $('#status').value) &&
      [t.id, t.title, t.owner].join(' ').toLowerCase().includes($('input').value.toLowerCase()),
  )
  $('#view').innerHTML = !page
    ? overview()
    : !ts.length
      ? '<p>没有匹配的任务</p>'
      : page === 1
        ? gantt(ts)
        : page === 2
          ? '<div class="board">' +
            [...new Set(ts.map((t) => t.status))]
              .map((s) => {
                const items = ts.filter((t) => t.status === s)
                return '<div class="lane">' + line(labels[s], items.length) + items.map(card).join('') + '</div>'
              })
              .join('') +
            '</div>'
          : page === 3
            ? timeline(ts)
            : table(ts)
}
function detail(id) {
  const t = p.tasks.find((t) => t.id === id)
  if (!t) return $('#detail').close()
  selected = id
  $('article').innerHTML =
    '<h2>' +
    t.id +
    ' · ' +
    esc(t.title) +
    '</h2>' +
    tag(t) +
    [
      ['负责人', t.owner],
      ['优先级', priorities[t.priority]],
      ['计划日期', t.start ? t.start + ' 至 ' + t.end : '未排期'],
      ['实际日期', t.actualStart ? t.actualStart + ' 至 ' + (t.actualEnd || '尚未完成') : '未开始'],
      ['预估工时', t.hours],
      ['不确定性', t.uncertainty],
      ['需求', p.requirements.filter((a) => t.requirements.includes(a.id)).map((a) => a.title + ' · ' + a.source)],
      ['验收标准', t.acceptance],
      ['测试', t.tests],
      ['证据', t.evidence],
      ['阻塞或调整', t.blocker || t.reason],
    ]
      .map(([a, b]) => '<b>' + a + '</b><p>' + esc(Array.isArray(b) ? b.join('\n') || '—' : b) + '</p>')
      .join('') +
    '前置任务 ' +
    t.depends.map((d) => '<button data-id="' + d + '">' + d + '</button>').join('')
  $('#detail').showModal()
}
document.onclick = (e) => {
  const b = e.target.closest('button')
  if (!b) return
  if (b.id === 'home') return choose('')
  if (b.id === 'newPlan') {
    document.querySelector('form .red').textContent = ''
    updateLevelGuide()
    return document.querySelector('#create').showModal()
  }
  if (b.id === 'cancel') return document.querySelector('#create').close()
  if (b.dataset.index !== undefined) return choose(data.plans[Number(b.dataset.index)].id)
  if (b.id === 'close') return $('#detail').close()
  if (b.dataset.id) return detail(b.dataset.id)
  if (b.dataset.page) page = Number(b.dataset.page)
  if (b.dataset.z) zoom = Math.max(2, Math.min(144, zoom * Number(b.dataset.z)))
  if (b.id === 'reset') $('input').value = $('#status').value = ''
  render()
}
$('input').oninput = $('#status').onchange = render
const labels = {
  Backlog: '待办',
  Ready: '待开始',
  'In Progress': '进行中',
  Blocked: '已阻塞',
  Completed: '待验收',
  Verified: '已验收',
  Deferred: '已暂缓',
  Cancelled: '已取消',
}
const levels = { L1: '轻量计划', L2: '标准计划', L3: '完整计划' }
const priorities = { P0: '紧急', P1: '高优先级', P2: '中优先级', P3: '低优先级' }
let data,
  active,
  first = true
const idLabel = (id) => (id === 'default' ? '默认计划' : id)
function portfolio() {
  const valid = data.plans.filter((x) => !x.error)
  const sum = (k) => valid.reduce((n, x) => n + x.metrics[k], 0)
  const total = sum('total'),
    verified = sum('verified')
  const stats = [
    ['计划数量', data.plans.length],
    ['任务总数', total],
    ['已验收', verified + ' / ' + total],
    ['阻塞任务', sum('blocked')],
  ]
  $('h1').textContent = '全部计划'
  $('#goal').textContent = '汇总 ' + valid.length + ' 份有效计划，未同步的计划不计入任务统计。'
  $('#view').innerHTML =
    '<div class="stats">' +
    stats.map(([label, n]) => '<div class="stat"><span>' + label + '</span><strong>' + n + '</strong></div>').join('') +
    '</div><h2>计划列表</h2><div class="plans">' +
    data.plans
      .map(({ id, file, plan, metrics: m, error }, index) => {
        if (error) return '<div class="panel red">' + esc(idLabel(id)) + ' · 数据未同步<br>' + esc(error) + '</div>'
        return (
          '<button class="panel plan" data-index="' +
          index +
          '">' +
          line(levels[plan.level], esc(idLabel(id))) +
          '<h2>' +
          esc(plan.title) +
          '</h2><p>' +
          esc('.sdkplan/' + file) +
          '</p><p>' +
          esc(plan.goal) +
          '</p>' +
          line((m.passed ? '已通过 · ' : '任务验收率 ') + m.acceptance + '%', m.verified + ' / ' + m.total + ' 项') +
          track(m.acceptance) +
          line(m.blocked + ' 项阻塞 · ' + delayText(m), '查看计划 →') +
          '</button>'
        )
      })
      .join('') +
    '</div>' +
    (!data.plans.length ? '<p>还没有计划，点击「新建计划」开始。</p>' : '')
}
function choose(id, reset = true) {
  active = id
  if (reset) {
    page = 0
    $('#detail').close()
    $('#status').value = $('input').value = ''
    zoom = 36
  }
  const current = data.plans.find((x) => x.id === active)
  const unchanged =
    !reset &&
    p &&
    current?.plan &&
    JSON.stringify(p) === JSON.stringify(current.plan) &&
    JSON.stringify(r) === JSON.stringify(current.metrics) &&
    renderedDay === data.day
  renderedDay = data.day
  p = current?.plan
  r = current?.metrics
  $('#picker').value = active
  $('#filters').style.display = 'none'
  $('nav').hidden = !p
  $('#crumb').textContent = '工作空间 / 全部计划'
  if (!p) {
    $('#detail').close()
    $('article').textContent = $('#view').textContent = $('h1').textContent = $('#goal').textContent = ''
    if (!active) portfolio()
    else if (data.all) {
      $('h1').textContent = idLabel(active)
      $('#goal').textContent = '数据未同步 · ' + (current?.error || '计划已移除，请选择其他计划')
    }
  } else if (!unchanged) {
    const scroll = $('#view .scroll, #view .board')?.scrollLeft
    const expanded = [...document.querySelectorAll('#view details[open]')].map((el) =>
      el.querySelector('summary').textContent.slice(0, 4),
    )
    render()
    if (scroll && $('#view .scroll, #view .board')) $('#view .scroll, #view .board').scrollLeft = scroll
    for (const el of document.querySelectorAll('#view details'))
      el.open = expanded.includes(el.querySelector('summary').textContent.slice(0, 4))
    if ($('#detail').open) detail(selected)
  }
  const failed = data.plans.filter((x) => x.error).length
  const missing = active && !current
  $('#sync').className = failed || missing ? 'red' : ''
  $('#sync').textContent =
    failed || missing
      ? '数据未同步 · ' + (current?.error || (missing ? '计划已移除' : failed + ' 份计划异常'))
      : '● 实时同步 · ' + syncedAt
}
$('#picker').onchange = (e) => choose(e.target.value)
function updateLevelGuide() {
  const { scenario, level } = $('form').elements
  const recommended = scenario.selectedOptions[0].dataset.level
  level.options[0].textContent = '按场景推荐 · ' + recommended + ' ' + levels[recommended]
  for (const item of document.querySelectorAll('#level-guide li')) {
    item.setAttribute('aria-current', String(item.dataset.level === (level.value || recommended)))
  }
}
$('.plan-options').onchange = updateLevelGuide
$('form').onsubmit = async (e) => {
  e.preventDefault()
  const input = Object.fromEntries(new FormData(e.target))
  if (!input.name) delete input.name
  if (!input.level) delete input.level
  const submit = $('form .primary')
  submit.disabled = true
  try {
    const res = await fetch('/plans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
    const result = await res.json()
    if (!res.ok) {
      $('form .red').textContent = result.error
      return
    }
    $('#create').close()
    e.target.reset()
    active = result.id
    cache = null
    page = 0
    $('#status').value = $('input').value = ''
    if (data.plans.some((x) => x.id === active)) choose(active)
  } catch {
    $('form .red').textContent = '无法创建，请检查服务连接'
  } finally {
    submit.disabled = false
  }
}
let renderedDay,
  syncedAt = ''
const stream = new EventSource('/events')
stream.onmessage = (event) => {
  try {
    const raw = event.data
    if (raw === cache) return
    data = JSON.parse(raw)
    if (data.error) throw Error()
    syncedAt = new Date().toLocaleTimeString('zh-CN')
    $('#switcher').hidden = !data.all
    $('#picker').innerHTML =
      '<option value="">全部计划</option>' +
      data.plans
        .map(
          (x) =>
            '<option value="' +
            esc(x.id) +
            '">' +
            esc(x.plan?.title || x.id) +
            ' · ' +
            esc(idLabel(x.id)) +
            '</option>',
        )
        .join('')
    if (!$('#status').options.length)
      $('#status').innerHTML =
        '<option value="">全部状态</option>' +
        data.statuses.map((x) => '<option value="' + x + '">' + labels[x] + '</option>').join('')
    if (first) active = data.initial ?? (data.plans.length === 1 ? data.plans[0].id : '')
    choose(active, false)
    first = false
    cache = raw
  } catch {
    offline('请检查本地服务和计划目录')
  }
}
stream.onerror = () => offline('连接中断，正在自动重连')
function offline(message) {
  p = cache = null
  $('#detail').close()
  $('#switcher').hidden = $('nav').hidden = true
  $('#filters').style.display = 'none'
  $('article').textContent = $('#view').textContent = $('h1').textContent = $('#goal').textContent = ''
  $('#sync').className = 'red'
  $('#sync').textContent = '数据未同步 · ' + message
}
