import { timing } from './time.js'
import { span, stamp, timePanel, delayText, taskTime, plot } from './clock.js'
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
const timer = (t) => '<span data-clock="' + t.id + '">' + taskTime(r.timing.byId[t.id]) + '</span>'
const card = (t) =>
  '<button class="card" data-id="' +
  t.id +
  '">' +
  line(t.id, priorities[t.priority]) +
  esc(t.title) +
  '<span>' +
  esc(t.owner) +
  '</span>' +
  timer(t) +
  tag(t) +
  '</button>'
const table = (ts) =>
  '<div class="panel scroll"><div class="row"><span>编号</span>任务<span>状态</span>负责人<span>执行 / 预估</span></div>' +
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
        '</span>' +
        timer(t) +
        '</button>',
    )
    .join('') +
  '</div>'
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
    ['风险任务', r.blocked + ' 阻塞', '<span id="delays">' + delayText(r) + '</span> · ' + r.waiting + ' 等待依赖'],
  ]
  return (
    '<p class="verdict">' +
    (r.passed ? '计划已通过验收' : r.verified === r.total ? '任务已验收，计划仍有未满足的条件' : '计划尚未全部验收') +
    '</p><div class="stats">' +
    stats
      .map(([k, v, d]) => '<div class="stat"><span>' + k + '</span><strong>' + v + '</strong>' + d + '</div>')
      .join('') +
    '</div><div class="panel time-panel">' +
    timePanel(r.timing) +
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
          m.tasks.every((id) => index.get(id).status === 'Verified') ? '已通过' : m.due || '待验收',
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
  return plot(ts, r.timing, zoom, esc) || '<p>暂无时间记录</p>' + table(ts)
}
function timeline(ts) {
  const events = []
  const add = (date, label, content) => {
    if (date) events.push([Date.parse(date), date.length === 10 ? date : stamp(date), label, content])
  }
  for (const t of ts) {
    const x = r.timing.byId[t.id]
    add(x.plannedStart || t.start, '计划开始', card(t))
    add(x.plannedEnd || t.end, '计划完成', card(t))
    add(x.startedAt || t.actualStart, '实际开始', card(t))
    add(x.finishedAt || t.actualEnd, '实际完成', card(t))
    if (!x.startedAt && !x.plannedStart && !t.start && !t.actualStart)
      events.push([
        Infinity,
        x.endOffset == null ? '待排期' : '起点 + ' + span(x.startOffset),
        '预计 ' + span(x.estimateSeconds),
        card(t),
      ])
  }
  for (const m of p.milestones)
    if (m.tasks.some((id) => ts.some((t) => t.id === id))) add(m.due, '里程碑', esc(m.title))
  return (
    '<div class="panel">' +
    events
      .sort(([a], [b]) => a - b)
      .map(([, d, k, x]) => '<div class="event"><b>' + d + ' · ' + k + '</b><div>' + x + '</div></div>')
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
  const x = r.timing.byId[t.id]
  $('article').innerHTML =
    '<h2>' +
    t.id +
    ' · ' +
    esc(t.title) +
    '</h2>' +
    tag(t) +
    '<p>执行 / 预估　' +
    timer(t) +
    '</p><p>暂停累计　<span data-pause="' +
    t.id +
    '">' +
    span(x.pausedSeconds) +
    '</span></p>' +
    [
      ['负责人', t.owner],
      ['优先级', priorities[t.priority]],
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
  if (b.id === 'home') return currentPlan('')
  if (b.id === 'history' || b.id === 'backHistory') return showHistory()
  if (b.dataset.history !== undefined) return viewHistory(data.history[Number(b.dataset.history)].id)
  if (b.id === 'reactivate') {
    $('#restoreTitle').textContent = archivedItem.plan.title
    $('#restoreReason').value = ''
    $('#restoreDialog .red').textContent = ''
    return $('#restoreDialog').showModal()
  }
  if (b.id === 'cancelRestore') return $('#restoreDialog').close()
  if (b.id === 'confirmRestore') return restore()
  if (b.id === 'newPlan') {
    document.querySelector('form .red').textContent = ''
    updateLevelGuide()
    return document.querySelector('#create').showModal()
  }
  if (b.id === 'cancel') return document.querySelector('#create').close()
  if (b.dataset.index !== undefined) return currentPlan(data.plans[Number(b.dataset.index)].id)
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
let historyMode = false,
  archivedItem,
  request = 0
function currentPlan(id) {
  request++
  historyMode = false
  archivedItem = null
  choose(id)
}
function showHistory() {
  request++
  historyMode = true
  archivedItem = null
  choose('')
}
async function viewHistory(id) {
  showHistory()
  const ticket = request
  try {
    const res = await fetch('/history/' + encodeURIComponent(id))
    if (!res.ok) throw Error()
    const item = await res.json()
    if (ticket !== request || !data.history.some((x) => x.id === id && x.archivedAt === item.archivedAt)) return
    archivedItem = item
    choose(id)
  } catch {
    if (ticket === request) $('#goal').textContent = '无法读取归档，请检查文件是否缺失或已被修改。'
  }
}
async function restore() {
  const reason = $('#restoreReason').value.trim()
  if (!reason) return ($('#restoreDialog .red').textContent = '请输入激活原因')
  const id = archivedItem.id
  $('#confirmRestore').disabled = true
  try {
    const res = await fetch('/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, reason }),
    })
    const result = await res.json()
    if (!res.ok) return ($('#restoreDialog .red').textContent = result.error)
    $('#restoreDialog').close()
    if (data.plans.some((x) => x.id === id)) currentPlan(id)
  } catch {
    $('#restoreDialog .red').textContent = '操作未确认，请检查连接及当前计划'
  } finally {
    $('#confirmRestore').disabled = false
  }
}
function planList(rows, archived = false) {
  const heading = archived ? '归档时间' : '创建时间'
  const items = rows
    .map((x, i) => {
      const { id, file, plan, error, state } = x
      if (error)
        return `<li><details class="plan-issue"><summary>${esc(idLabel(id))} · 待核对</summary><p>${esc(error)}。请用 validate --plan ${esc(id)} 核对计划。</p></details></li>`
      const m = archived ? x : x.metrics
      const percent = archived ? (m.total ? Math.round((100 * m.verified) / m.total) : 0) : m.acceptance
      const date = archived ? x.archivedAt : x.createdAt
      return `<li><button class="row plan" data-${archived ? 'history' : 'index'}="${i}">
 <span class="plan-title"><b>${esc(archived ? x.title : plan.title)}</b><span>${esc('.sdkplan/' + file)}</span></span>
 <span class="plan-date">${esc(stamp(date))}</span>
 <span><span class="tag">${esc(state)}</span><span class="plan-level">${levels[archived ? x.level : plan.level]}</span></span>
 <span class="plan-progress">已验收 ${esc(m.verified)} / ${esc(m.total)} · ${percent}%<span class="track"><span style="width:${percent}%"></span></span></span>
 <span class="plan-info">${archived ? '归档只读' : m.blocked + ' 项阻塞 · <span data-plan-clock="' + i + '">' + delayText(m) + '</span>'}</span>
 <b class="plan-open">查看 →</b></button></li>`
    })
    .join('')
  return `<section class="panel plans" aria-label="计划列表"><div class="row plan-head" aria-hidden="true"><span>计划名称</span><span>${heading} ↓</span><span>状态</span><span>验收进度</span><span>${archived ? '权限' : '执行情况'}</span><span></span></div><ul>${items}</ul></section>`
}
function archivedPortfolio() {
  $('h1').textContent = '历史计划'
  $('#goal').textContent = '已归档 ' + data.history.length + ' 份，按归档时间从新到旧排列。'
  $('#view').innerHTML = data.history.length ? planList(data.history, true) : '<p>暂无已归档计划。</p>'
}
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
  $('h1').textContent = '当前计划'
  const issues = data.plans.length - valid.length
  $('#goal').textContent = '按创建时间从新到旧排列。' + (issues ? issues + ' 份计划待核对，暂未计入任务统计。' : '')
  $('#view').innerHTML =
    '<div class="stats">' +
    stats.map(([label, n]) => '<div class="stat"><span>' + label + '</span><strong>' + n + '</strong></div>').join('') +
    '</div><h2>计划列表</h2>' +
    (data.plans.length ? planList(data.plans) : '<p>还没有计划，点击「新建计划」开始。</p>')
}
function choose(id, reset = true) {
  active = id
  if (reset) {
    page = 0
    $('#detail').close()
    $('#status').value = $('input').value = ''
    zoom = 36
  }
  const current = historyMode ? archivedItem : data.plans.find((x) => x.id === active)
  $('#archiveInfo').hidden = !archivedItem
  $('#history').setAttribute('aria-pressed', String(historyMode))
  $('#home').setAttribute('aria-pressed', String(!historyMode))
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
  if (p) r.timing = timing(p)
  $('#picker').value = historyMode ? '' : active
  $('#filters').style.display = 'none'
  $('nav').hidden = !p
  $('#crumb').textContent = historyMode ? '工作空间 / 历史计划' : '工作空间 / 当前计划'
  if (!p) {
    $('#detail').close()
    $('article').textContent = $('#view').textContent = $('h1').textContent = $('#goal').textContent = ''
    if (!active) historyMode ? archivedPortfolio() : portfolio()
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
  $('#sync').className = (active && failed) || missing ? 'red' : ''
  $('#sync').textContent =
    !active && failed
      ? '实时同步 · ' + failed + ' 份待核对'
      : failed || missing
        ? '数据未同步 · ' + (current?.error || (missing ? '计划已移除' : failed + ' 份计划异常'))
        : '● 实时同步 · ' + syncedAt
}
$('#picker').onchange = (e) => currentPlan(e.target.value)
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
    request++
    historyMode = false
    archivedItem = null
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
      '<option value="">当前计划</option>' +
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
    $('#history').textContent = '历史计划（' + data.history.length + '）'
    if (first) active = data.initial ?? (data.all ? '' : 'default')
    first = false
    cache = raw
    if (archivedItem && !data.history.some((x) => x.id === active && x.archivedAt === archivedItem.archivedAt)) {
      $('#restoreDialog').close()
      if (data.plans.some((x) => x.id === active)) return currentPlan(active)
      return showHistory()
    }
    if (!historyMode && active && data.history.some((x) => x.id === active)) return showHistory()
    choose(active, false)
  } catch {
    offline('请检查本地服务和计划目录')
  }
}
stream.onerror = () => offline('连接中断，正在自动重连')
function offline(message) {
  request++
  $('#restoreDialog').close()
  p = cache = null
  $('#detail').close()
  $('#switcher').hidden = $('nav').hidden = true
  $('#filters').style.display = 'none'
  $('article').textContent = $('#view').textContent = $('h1').textContent = $('#goal').textContent = ''
  $('#sync').className = 'red'
  $('#sync').textContent = '数据未同步 · ' + message
}

function refreshTime() {
  if (!cache || document.hidden || historyMode) return
  if (!p) {
    for (const el of document.querySelectorAll('[data-plan-clock]')) {
      const x = data.plans[Number(el.dataset.planClock)]
      if (x?.metrics?.timing.ticking) el.textContent = delayText({ ...x.metrics, timing: timing(x.plan) })
    }
    return
  }
  if (!r.timing.ticking) return
  const c = (r.timing = timing(p))
  const panel = $('.time-panel')
  if (panel && panel.innerHTML !== timePanel(c)) panel.innerHTML = timePanel(c)
  if ($('#delays')) $('#delays').textContent = delayText(r)
  for (const el of document.querySelectorAll('[data-clock]')) {
    const x = c.byId[el.dataset.clock]
    if (x) el.textContent = taskTime(x)
  }
  const paused = $('#detail [data-pause]')
  if (paused && c.byId[paused.dataset.pause]) paused.textContent = span(c.byId[paused.dataset.pause].pausedSeconds)
  if (page === 1 && p.tasks.some((t) => t.status === 'In Progress') && !$('#view').contains(document.activeElement)) {
    const left = $('#view .scroll')?.scrollLeft
    render()
    if (left && $('#view .scroll')) $('#view .scroll').scrollLeft = left
  }
}
setInterval(refreshTime, 1000)
document.addEventListener('visibilitychange', refreshTime)
