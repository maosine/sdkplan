const $ = (s) => document.querySelector(s),
  esc = (x) =>
    String(x ?? '—')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
const views = ['项目总览', '甘特图', '看板', '时间线', '任务列表']
let page = 0,
  zoom = 36,
  p,
  r,
  cache,
  selected
const tag = (t) => '<span class="tag ' + t.status + '">' + t.status + '</span>'
const line = (a, b) => '<div class="line"><b>' + a + '</b><span>' + b + '</span></div>'
const track = (x) => '<div class="track"><div style="width:' + x + '%"></div></div>'
const card = (t) =>
  '<button class="card" data-id="' +
  t.id +
  '">' +
  line(t.id, t.priority) +
  esc(t.title) +
  '<span>' +
  esc(t.owner) +
  ' · ' +
  esc(t.end) +
  '</span>' +
  tag(t) +
  '</button>'
const table = (ts) =>
  '<div class="panel scroll"><div class="row"><span>ID</span>任务<span>状态</span>负责人<span>截止日期</span></div>' +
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
function overview() {
  const stats = [
    ['任务完成', r.completion + '%', r.completed + ' / ' + r.total + ' 项交付'],
    ['验收通过', r.acceptance + '%', r.verified + ' 项已验证'],
    ['需求覆盖', r.coverage + '%', p.requirements.length + ' 项需求'],
    ['风险任务', r.blocked + ' 阻塞', r.late.length + ' 延期 · ' + r.waiting + ' 等待依赖'],
  ]
  return (
    '<div class="stats">' +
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
          m.tasks.every((id) => p.tasks.find((t) => t.id === id).status === 'Verified') ? '已通过' : m.due || '未排期',
        ),
      )
      .join('') +
    '<p>' +
    esc(r.warnings.join(' · ')) +
    '</p>' +
    p.risks.map((x) => '<p>' + esc(x) + '</p>').join('') +
    '</div></div>' +
    (p.inventory.length
      ? '<div class="panel"><h2>影响清单 · 调查 ' +
        r.inventoryCoverage +
        '% · 符合 ' +
        (r.compliance === null ? '—' : r.compliance + '%') +
        '</h2>' +
        p.inventory.map((x) => line(esc(x.title), x.state + ' ' + esc(x.evidence))).join('') +
        '</div>'
      : '') +
    '<h2>下一步</h2>' +
    table(r.next.map((x) => p.tasks.find((t) => t.id === x.id)))
  )
}
function gantt(ts) {
  const dates = ts
    .flatMap((t) => [t.start, t.end, t.actualStart, t.actualEnd])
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
            : '<span>未排期</span>') + bar(t, t.actualStart, t.actualEnd, 'actual'),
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
  $('#goal').textContent = p.level + ' · ' + p.goal
  $('#filters').style.display = page ? 'flex' : 'none'
  const ts = p.tasks.filter(
    (t) =>
      (!$('select').value || t.status === $('select').value) &&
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
                return '<div class="lane">' + line(s, items.length) + items.map(card).join('') + '</div>'
              })
              .join('') +
            '</div>'
          : page === 3
            ? timeline(ts)
            : table(ts)
}
function detail(id) {
  const t = p.tasks.find((t) => t.id === id)
  if (!t) return $('dialog').close()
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
      ['计划 / 实际', [t.start, t.end, t.actualStart, t.actualEnd].map((x) => x || '—').join(' / ')],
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
  $('dialog').showModal()
}
document.onclick = (e) => {
  const b = e.target.closest('button')
  if (!b) return
  if (b.id === 'close') return $('dialog').close()
  if (b.dataset.id) return detail(b.dataset.id)
  if (b.dataset.page) page = Number(b.dataset.page)
  if (b.dataset.z) zoom = Math.max(2, Math.min(144, zoom * Number(b.dataset.z)))
  if (b.id === 'reset') $('input').value = $('select').value = ''
  render()
}
$('input').oninput = $('select').onchange = render
async function poll() {
  try {
    const res = await fetch('/plan', { signal: AbortSignal.timeout(4000) }),
      raw = await res.text()
    if (raw !== cache) {
      const data = JSON.parse(raw)
      if (!res.ok) throw Error(data.error)
      p = data.plan
      r = data.metrics
      if (!$('select').options.length)
        $('select').innerHTML =
          '<option value="">全部状态</option>' + data.statuses.map((x) => '<option>' + x + '</option>').join('')
      render()
      if ($('dialog').open) detail(selected)
      cache = raw
      $('#sync').className = ''
      $('#sync').textContent = '● 已同步 · ' + new Date().toLocaleTimeString()
    }
  } catch (e) {
    p = cache = null
    $('dialog').close()
    $('article').textContent = $('#view').textContent = $('h1').textContent = $('#goal').textContent = ''
    $('#sync').className = 'red'
    $('#sync').textContent = '数据未同步 · ' + e.message
  } finally {
    setTimeout(poll, 1200)
  }
}
poll()
