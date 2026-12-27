import { timing } from './time.js'
import { span, stamp, timePanel, delayText, taskTime, plot, outline, branchToggle } from './clock.js'
// A running older server serves updated files but lacks the new module route.
const { projectView, tabs, relationPanel } = await import('./project.js').catch(() => ({
  tabs: ['项目总览'],
  projectView: (data) => ({
    description: '项目视图未加载，请重启工作台服务后刷新。现有计划仍可查看。',
    body: planList(data.plans),
  }),
}))
const $ = (s) => document.querySelector(s),
  esc = (x) =>
    String(x ?? '—')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
const views = ['计划总览', '甘特图', '任务列表']
let page = 0,
  zoom = 1,
  p,
  r,
  cache,
  selected,
  selectedPhase = ''
const tag = (t) => '<span class="tag ' + t.status + '">' + labels[t.status] + '</span>'
const line = (a, b) => '<div class="line"><b>' + a + '</b><span>' + b + '</span></div>'
const track = (x) => '<div class="track"><div style="width:' + x + '%"></div></div>'
const timer = (t) => '<span data-clock="' + t.id + '">' + taskTime(r.timing.byId[t.id]) + '</span>'
const taskCode = (id) => r?.codes?.tasks?.[id]?.code || id
const phaseCode = (id) => r?.codes?.phases?.[id]?.code || id
const taskHead = '<div class="row"><span>编号</span>任务<span>状态</span>负责人<span>执行 / 预估</span></div>'
const taskRows = (ts) =>
  outline(ts, taskFolds())
    .map((node) => {
      const { t, depth, count } = node
      const nested = depth || count
      return `<div class="row task-line"><button data-id="${t.id}" title="${t.id}">${esc(taskCode(t.id))}</button>
    <div class="task-name" style="--depth:${Math.min(depth, 8)}">${branchToggle(node, taskCode(t.id))}
    <button data-id="${t.id}"><b>${esc(t.title)}</b>${nested ? `<span class="depth-tag">${depth + 2}级${count ? ' · ' + count + ' 个子任务' : ''}</span>` : ''}</button></div>
    ${tag(t)}<span>${esc(t.owner)}</span>${timer(t)}</div>`
    })
    .join('')
const table = (ts) => '<div class="panel scroll">' + taskHead + taskRows(ts) + '</div>'
function taskStats(ts) {
  const total = ts.length
  const count = (status) => ts.filter((t) => t.status === status).length
  const verified = count('Verified')
  const delivered = verified + count('Completed')
  const percent = total ? Math.round((100 * verified) / total) : 0
  let state = '待办',
    tone = 'todo'
  if (!total) state = '无任务'
  else if (verified === total) [state, tone] = ['已验收', 'done']
  else if (ts.every((t) => t.status === 'Cancelled')) [state, tone] = ['已取消', 'todo']
  else if (count('In Progress')) [state, tone] = ['进行中', 'active']
  else if (count('Blocked')) [state, tone] = ['已阻塞', 'blocked']
  else if (count('Completed')) [state, tone] = ['待验收', 'review']
  else if (verified > 0) [state, tone] = ['部分验收', 'active']
  else if (count('Ready')) [state, tone] = ['待开始', 'ready']
  else if (count('Deferred') && !count('Backlog')) state = '已暂缓'
  const statuses = ['In Progress', 'Blocked', 'Completed', 'Ready', 'Backlog', 'Deferred', 'Cancelled']
    .filter((status) => count(status))
    .map((status) => labels[status] + ' ' + count(status))
  const waiting = new Set(
    ts.filter((t) => t.parentTask && !['Verified', 'Cancelled'].includes(t.status)).map((t) => t.parentTask),
  )
  const candidates = ts.filter((t) => !waiting.has(t.id))
  const next =
    candidates.find((t) => t.status === 'In Progress') ||
    candidates.find((t) => t.status === 'Ready') ||
    candidates.find((t) => t.status === 'Blocked') ||
    candidates.find((t) => t.status === 'Completed') ||
    candidates.find((t) => t.status === 'Backlog')
  return { ts, total, verified, delivered, percent, state, tone, statuses, next }
}
function phaseStats(phase) {
  return taskStats(p.tasks.filter((t) => t.phase === phase.id))
}
function phaseCard(phase, index) {
  const x = phaseStats(phase)
  const prefix = { 'In Progress': '进行中', Ready: '待开始', Blocked: '阻塞', Completed: '待验收', Backlog: '待办' }
  const next = x.next
    ? (prefix[x.next.status] || '当前') + '：' + taskCode(x.next.id) + ' ' + x.next.title
    : '暂无待推进任务'
  return (
    '<button class="phase-card" data-phase="' +
    esc(phase.id) +
    '"><span class="phase-top"><span class="phase-no">' +
    phaseCode(phase.id) +
    '</span><b>' +
    esc(phase.title) +
    '</b><span class="tag ' +
    x.tone +
    '">' +
    x.state +
    '</span></span><span class="phase-progress"><strong>' +
    x.percent +
    '%</strong><span>已验收 ' +
    x.verified +
    ' / ' +
    x.total +
    (x.delivered !== x.verified ? ' · 已交付 ' + x.delivered + ' / ' + x.total : '') +
    '</span></span><span class="track"><span style="width:' +
    x.percent +
    '%"></span></span><span class="phase-meta">' +
    esc(x.statuses.length ? x.statuses.join(' · ') : x.state) +
    '</span><span class="phase-next">' +
    esc(next) +
    '</span><span class="phase-more">查看二级计划 →</span></button>'
  )
}
function phaseDetail(phase) {
  const x = phaseStats(phase)
  return (
    '<button id="backPhases" class="back-link">← 返回一级计划</button>' +
    (data.numbering && !historyMode ? '<button id="edit-phase-code">编辑阶段代号</button>' : '') +
    '<section class="panel phase-detail" aria-label="一级计划详情">' +
    '<div class="phase-top"><span class="phase-no">' +
    phaseCode(phase.id) +
    '</span><h2>' +
    esc(phase.title) +
    '</h2><span class="tag ' +
    x.tone +
    '">' +
    x.state +
    '</span></div>' +
    '<p class="phase-progress-text"><strong>' +
    x.percent +
    '%</strong> 已验收 ' +
    x.verified +
    ' / ' +
    x.total +
    (x.delivered !== x.verified ? ' · 已交付 ' + x.delivered + ' / ' + x.total : '') +
    '</p><div class="track"><div style="width:' +
    x.percent +
    '%"></div></div>' +
    '<p>' +
    esc(x.statuses.length ? x.statuses.join(' · ') : x.state) +
    '</p></section><h2>二级计划（' +
    x.total +
    ' 项）</h2>' +
    (x.total ? table(x.ts) : '<p>该阶段暂无任务。</p>')
  )
}
function taskList(ts) {
  const known = new Set(p.phases.map((phase) => phase.id))
  const groups = p.phases.map((phase, index) => ({
    id: phase.id,
    index: index + 1,
    title: phase.title,
    stats: phaseStats(phase),
    rows: ts.filter((t) => t.phase === phase.id),
  }))
  const rest = ts.filter((t) => !known.has(t.phase))
  if (rest.length)
    groups.push({
      id: 'other',
      index: groups.length + 1,
      title: '未归属阶段',
      stats: taskStats(rest),
      rows: rest,
    })
  return (
    '<div class="task-groups">' +
    groups
      .filter((group) => group.rows.length)
      .map(({ id, index, title, stats, rows }) => {
        const x = stats
        const shown = rows.length === x.total ? x.total + ' 项' : '显示 ' + rows.length + ' / ' + x.total + ' 项'
        return (
          '<details class="panel task-group" open data-fold="phase:' +
          esc(id) +
          '"><summary><span class="phase-no">' +
          phaseCode(id) +
          '</span><b>' +
          esc(title) +
          '</b><span class="tag ' +
          x.tone +
          '">' +
          x.state +
          '</span><span class="task-group-meta">已验收 ' +
          x.verified +
          ' / ' +
          x.total +
          ' · ' +
          x.percent +
          '%</span><span class="task-group-meta">' +
          shown +
          '</span><span class="track"><span style="width:' +
          x.percent +
          '%"></span></span></summary><div class="scroll task-rows">' +
          taskHead +
          taskRows(rows) +
          '</div></details>'
        )
      })
      .join('') +
    '</div>'
  )
}
function planningReview() {
  const q = r.quality
  if (!q || historyMode) return ''
  const current = q.phases.filter((x) => x.state === '当前复核')
  return `<details class="panel planning-review" data-fold="planning-review">
    <summary>规划复核 · ${q.leaves} 个末级任务 · ${q.issues.length} 条提示</summary>
    <p>${current.length ? '当前复核 ' + current.map((x) => esc(x.code + ' ' + x.title)).join('、') : '核对前置条件、阻塞和阶段验收'}</p>
    <p>确认子任务覆盖交付范围，父任务只估自身工作。阶段切换前复核下一阶段的依赖与验收标准。</p>
    ${q.issues.map((issue) => `<div>${issue.id ? `<button data-id="${esc(issue.id)}">${esc(issue.code)}</button> ` : ''}${esc(issue.message)}</div>`).join('')}
    </details>`
}
function overview() {
  const activePhase = p.phases.find((x) => x.id === selectedPhase)
  if (activePhase) return phaseDetail(activePhase)
  const stats = [
    ['任务完成', r.completion + '%', r.completed + ' / ' + r.total + ' 项交付'],
    ['验收通过', r.acceptance + '%', r.verified + ' 项已验证'],
    ['需求关联', r.coverage + '%', p.requirements.length + ' 项需求 · 已有验收任务 ' + r.verifiedCoverage + '%'],
    ['风险任务', r.blocked + ' 阻塞', '<span id="delays">' + delayText(r) + '</span> · ' + r.waiting + ' 等待依赖'],
  ]
  return (
    '<p class="verdict">' +
    (r.passed ? '计划已通过验收' : r.verified === r.total ? '任务已验收，计划仍有未满足的条件' : '计划尚未全部验收') +
    '</p>' +
    planningReview() +
    (p.phases.length
      ? '<section class="phase-section" aria-label="一级计划"><div class="section-head"><div><h2>一级计划</h2><p>共 ' +
        p.phases.length +
        ' 个阶段。点击卡片查看阶段任务，独立子计划在计划树中管理。</p></div><span class="phase-total">本计划已验收 ' +
        r.verified +
        ' / ' +
        r.total +
        ' 项</span></div><div class="phase-grid">' +
        p.phases.map(phaseCard).join('') +
        '</div></section>'
      : '') +
    '<h2>计划汇总</h2><div class="stats">' +
    stats
      .map(([k, v, d]) => '<div class="stat"><span>' + k + '</span><strong>' + v + '</strong>' + d + '</div>')
      .join('') +
    '</div><div class="panel time-panel">' +
    timePanel(r.timing) +
    '</div>'
  )
}
const foldCache = new Map()
function ganttFolds() {
  const key = JSON.stringify(['sdkplan.gantt', active, p.createdAt || p.title, historyMode])
  if (!foldCache.has(key)) {
    let saved
    try {
      saved = JSON.parse(localStorage.getItem(key))
    } catch {}
    foldCache.set(key, new Set(Array.isArray(saved) ? saved : []))
  }
  return { key, folded: foldCache.get(key) }
}
function taskFolds() {
  const { folded } = ganttFolds()
  return page && ($('input').value || $('#status').value) ? searchFolds : folded
}
const searchFolds = new Set()
function foldChart(button) {
  const { key, folded } = ganttFolds()
  const phase = button.dataset.foldPhase
  const task = button.dataset.foldTask
  const ts = filteredTasks()
  const tree = taskFolds()
  if (task) {
    const id = 'task:' + task
    if (tree.has(id)) tree.delete(id)
    else tree.add(id)
  } else {
    const ids = phase ? [phase] : ganttGroups(ts).map((g) => g.id)
    const collapse = phase ? !folded.has(phase) : button.dataset.foldAll === 'collapse'
    for (const id of ids) collapse ? folded.add(id) : folded.delete(id)
    if (button.dataset.foldAll)
      for (const t of ts)
        if (t.parentTask) {
          const id = 'task:' + t.parentTask
          if (collapse) tree.add(id)
          else tree.delete(id)
        }
  }
  try {
    localStorage.setItem(key, JSON.stringify([...folded]))
  } catch {}
  const scrolls = [...document.querySelectorAll('#view .scroll')].map((el) => el.scrollLeft)
  const closed = [...document.querySelectorAll('#view details:not([open])')].map((el) => el.dataset.fold)
  render()
  for (const el of document.querySelectorAll('#view details')) if (closed.includes(el.dataset.fold)) el.open = false
  document.querySelectorAll('#view .scroll').forEach((el, i) => (el.scrollLeft = scrolls[i] || 0))
  const focus = task
    ? $(`[data-fold-task="${task}"]`)
    : phase
      ? [...document.querySelectorAll('[data-fold-phase]')].find((el) => el.dataset.foldPhase === phase)
      : $('[data-fold-all]:not(:disabled)')
  focus?.focus({ preventScroll: true })
}
function ganttGroups(ts) {
  const { folded } = ganttFolds()
  const present = new Set(ts.map((t) => t.phase))
  const groups = p.phases
    .map((phase, index) => {
      const x = phaseStats(phase)
      return {
        id: phase.id,
        index: phaseCode(phase.id),
        title: phase.title,
        state: x.state,
        tone: x.tone,
        meta: '已验收 ' + x.verified + ' / ' + x.total + ' · ' + x.percent + '%',
      }
    })
    .filter((group) => present.has(group.id))
  if (ts.some((t) => !p.phases.some((phase) => phase.id === t.phase)))
    groups.push({ id: 'other', index: '', title: '未归属阶段', state: '', tone: 'todo', meta: '' })
  return groups.map((g) => ({ ...g, collapsed: folded.has(g.id) }))
}
function ganttPlot(ts) {
  return plot(
    ts.map((t) => ({ ...t, displayCode: taskCode(t.id) })),
    r.timing,
    zoom,
    esc,
    labels,
    $('#view').clientWidth,
    ganttGroups(ts),
    taskFolds(),
  )
}
function gantt(ts) {
  const progress = (name, n, percent) =>
    `<div><b>${name} ${percent}%</b> <span>${n} / ${r.total} 项</span>${track(percent)}</div>`
  const header =
    '<div class="gantt-progress">' +
    progress('全计划交付', r.completed, r.completion) +
    progress('验收通过', r.verified, r.acceptance) +
    '</div>'
  return header + (ganttPlot(ts) || '<p>暂无排期或实际执行记录</p>' + taskList(ts))
}
function filteredTasks() {
  const matches = p.tasks.filter(
    (t) =>
      (!$('#status').value || t.status === $('#status').value) &&
      [t.id, taskCode(t.id), r?.codes?.tasks?.[t.id]?.standard, t.title, t.owner]
        .join(' ')
        .toLowerCase()
        .includes($('input').value.toLowerCase()),
  )
  if (matches.length === p.tasks.length) return matches
  const index = new Map(p.tasks.map((t) => [t.id, t]))
  const ids = new Set(matches.map((t) => t.id))
  for (const id of ids) if (index.get(id)?.parentTask) ids.add(index.get(id).parentTask)
  return p.tasks.filter((t) => ids.has(t.id))
}
function syncCrumb() {
  const space = data.all ? '工作空间' : '计划预览'
  const phase = page === 0 && selectedPhase ? p?.phases.find((x) => x.id === selectedPhase) : null
  $('#crumb').textContent = p
    ? historyMode && archivedItem
      ? '工作空间 / 历史计划 / ' + p.title
      : space + ' / ' + p.title + ' / ' + views[page] + (phase ? ' / ' + phaseCode(phase.id) + ' ' + phase.title : '')
    : historyMode
      ? space + ' / 历史计划'
      : space + ' / 项目工作台'
}
function render() {
  renderBar()
  if (!p) return
  syncCrumb()
  $('h1').textContent = p.title
  $('#goal').textContent = levels[p.level] + ' · ' + p.goal
  $('#filters').style.display = page ? 'flex' : 'none'
  const ts = filteredTasks()
  $('#view').innerHTML = !page
    ? overview()
    : !ts.length
      ? '<p>没有匹配的任务</p>'
      : page === 1
        ? gantt(ts)
        : taskList(ts)
}
function detail(id) {
  const t = p.tasks.find((t) => t.id === id)
  if (!t) return $('#detail').close()
  const resetScroll = selected !== id || !$('#detail').open
  selected = id
  const x = r.timing.byId[t.id]
  $('#detailTitle').textContent = taskCode(t.id) + ' · ' + t.title
  const child = data.relations?.rows?.find((row) => row.parent === active && row.task === id)
  const subs = p.tasks.filter((row) => row.parentTask === id)
  const path = []
  const index = new Map(p.tasks.map((row) => [row.id, row]))
  for (let parent = index.get(t.parentTask); parent; parent = index.get(parent.parentTask)) path.unshift(parent)
  const canAdd =
    data.taskTree &&
    !historyMode &&
    !child &&
    !data.relations?.error &&
    ['Backlog', 'Ready', 'In Progress'].includes(t.status)
  const jump = (row) => `<button data-id="${row.id}">${esc(taskCode(row.id))} · ${esc(row.title)}</button>`
  const archived = child ? data.history.findIndex((x) => x.id === child.id) : -1
  const splitAction = child
    ? `<button ${archived >= 0 ? 'data-history="' + archived + '"' : 'data-open="' + esc(child.id) + '"'}>查看子计划 · ${esc(child.id)} →</button>`
    : !subs.length &&
        data.hierarchy &&
        !historyMode &&
        !data.relations?.error &&
        ['Backlog', 'Ready', 'In Progress'].includes(t.status)
      ? '<button id="split-task">展开为子计划</button>'
      : ''
  $('article').innerHTML =
    (path.length ? `<div class="task-path">${path.map(jump).join(' / ')}</div>` : '') +
    '<div class="line task-actions">' +
    tag(t) +
    `<span>${path.length + 2}级任务</span>` +
    (canAdd ? '<button class="primary" id="add-subtask">＋ 添加子任务</button>' : '') +
    splitAction +
    '</div>' +
    (subs.length
      ? `<div class="task-path"><b>直属子任务 · ${subs.filter((t) => t.status === 'Verified').length} / ${subs.length} 已验收</b>${subs.map(jump).join('')}</div>`
      : '') +
    '<p>执行 / 预估　' +
    timer(t) +
    '</p><p>暂停累计　<span data-pause="' +
    t.id +
    '">' +
    span(x.pausedSeconds) +
    '</span></p>' +
    [
      ...(x.timingNote ? [['计时待核对', x.timingNote + '。保留记录，不纳入历史估时。']] : []),
      ['固定 ID', t.id],
      ['默认编号', r?.codes?.tasks?.[t.id]?.standard || t.id],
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
    t.depends.map((d) => '<button data-id="' + d + '">' + esc(taskCode(d)) + '</button>').join('')
  $('#detail').showModal()
  if (resetScroll) {
    $('#detailTitle').scrollTop = 0
    $('article').scrollTop = 0
  }
}
const codeForm = $('#phase-code-form')
codeForm.onsubmit = async (event) => {
  event.preventDefault()
  const save = codeForm.querySelector('.primary')
  save.disabled = true
  try {
    const value = codeForm.elements.alias.value.toUpperCase() || 'reset'
    const res = await fetch('/phase-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...codeForm.dataset, value }),
    })
    if (!res.ok) throw Error((await res.json()).error)
    $('#phase-code').close()
  } catch (error) {
    codeForm.querySelector('.red').textContent = error.message
  } finally {
    save.disabled = false
  }
}
document.onclick = (e) => {
  const b = e.target.closest('button')
  if (!b && e.target.closest('.task-line'))
    return detail(e.target.closest('.task-line').querySelector('[data-id]').dataset.id)
  if (!b) return
  if (b.id === 'cancel-code') return $('#phase-code').close()
  if (b.id === 'edit-phase-code') {
    const phase = p.phases.find((x) => x.id === selectedPhase)
    Object.assign(codeForm.dataset, { plan: active, phase: phase.id, expected: phaseCode(phase.id) })
    codeForm.elements.alias.value = phase.code || ''
    codeForm.querySelector('.red').textContent = ''
    $('#code-title').textContent = '编辑阶段代号 · ' + phase.title
    return $('#phase-code').showModal()
  }
  if (b.dataset.foldPhase || b.dataset.foldAll || b.dataset.foldTask) return foldChart(b)
  if (b.id === 'cancel-subtask') return $('#subtask').close()
  if (b.id === 'add-subtask') {
    const form = $('#subtask-form')
    form.reset()
    form.dataset.plan = active
    form.dataset.parent = selected
    $('#subtask-source').textContent = $('#detailTitle').textContent
    $('#subtask-form .red').textContent = ''
    return $('#subtask').showModal()
  }
  if (b.id === 'cancel-split') return $('#split').close()
  if (b.id === 'split-task') {
    const task = p.tasks.find((t) => t.id === selected)
    const form = $('#split-form')
    form.dataset.parent = active
    form.dataset.task = selected
    form.elements.namedItem('title').value = task.title.slice(0, 112) + '专项'
    form.elements.namedItem('id').value = (active + '-' + selected.toLowerCase()).slice(-64).replace(/^[-_]+/, '')
    $('#split-source').textContent = p.title + ' / ' + taskCode(selected)
    $('#split-form .red').textContent = ''
    return $('#split').showModal()
  }
  if (b.id === 'return-project') return currentPlan('')
  if (b.id === 'cancel-rel') return $('#relations').close()
  if (b.dataset.edit) return editRelations(b.dataset.edit)
  if (b.dataset.open) {
    currentPlan(b.dataset.open)
    if (b.dataset.task && p) detail(b.dataset.task)
    return
  }
  if (b.dataset.plan) return currentPlan(b.dataset.plan)
  if (b.dataset.phase) {
    selectedPhase = b.dataset.phase
    render()
    window.scrollTo(0, 0)
    return
  }
  if (b.id === 'backPhases') {
    selectedPhase = ''
    render()
    window.scrollTo(0, 0)
    return
  }
  if (b.dataset.tab !== undefined || b.id === 'home') {
    tab = Number(b.dataset.tab || 0)
    currentPlan('')
    if (b.dataset.filter !== undefined && !workFilter.hidden) {
      workFilter.value = b.dataset.filter
      portfolio()
    }
    return
  }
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
  if (b.dataset.page !== undefined) {
    page = Number(b.dataset.page)
    selectedPhase = ''
  }
  if (b.dataset.z) zoom = b.dataset.z === 'fit' ? 1 : Math.max(1, Math.min(64, zoom * Number(b.dataset.z)))
  if (b.id === 'reset') $('input').value = $('#status').value = ''
  render()
}
$('input').oninput = $('#status').onchange = () => {
  searchFolds.clear()
  render()
}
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
function renderPlans() {
  $('#plan-count').textContent = data.plans.length ? data.plans.length + ' 份' : ''
  $('#plan-list').innerHTML = data.plans.length
    ? data.plans
        .map((x) => {
          const title = esc(x.plan?.title || idLabel(x.id))
          const state = esc(x.error ? '待核对' : x.state || '')
          return `<button class="plan-link${x.error ? ' invalid' : ''}" data-plan="${esc(x.id)}"><b>${title}</b><span>${state}</span></button>`
        })
        .join('')
    : '<p class="side-empty">暂无计划</p>'
}
function markSidebar() {
  const current = (el, on) => (on ? el.setAttribute('aria-current', 'page') : el.removeAttribute('aria-current'))
  current($('#home'), !historyMode && !active)
  current($('#history'), historyMode)
  for (const el of document.querySelectorAll('#plan-list .plan-link'))
    current(el, !historyMode && el.dataset.plan === active)
}
let barMode = ''
function renderBar() {
  const bar = $('#project-bar')
  const mode = p ? 'plan' : !historyMode && data?.all && !active ? 'project' : ''
  bar.hidden = !mode
  if (!mode) return
  if (barMode !== mode) {
    barMode = mode
    $('#tabs').innerHTML = (mode === 'plan' ? views : tabs)
      .map(
        (name, i) =>
          `<button data-${mode === 'plan' ? 'page' : 'tab'}="${i}" aria-pressed="false">${esc(name)}</button>`,
      )
      .join('')
    $('#tabs').setAttribute('aria-label', mode === 'plan' ? '计划视图' : '项目视图')
  }
  const current = mode === 'plan' ? page : tab
  for (const el of $('#tabs').children) {
    const i = Number(el.dataset.page ?? el.dataset.tab)
    el.setAttribute('aria-pressed', String(i === current))
  }
  if (mode === 'project' && [2, 3, 5].includes(tab)) {
    workFilter.hidden = false
    if (workFilter.dataset.tab !== String(tab)) {
      const keys = tab === 3 ? ['In Progress', 'Blocked', 'Completed', 'Ready'] : ['Completed', 'Verified']
      workFilter.innerHTML =
        '<option value="">全部状态</option>' + keys.map((s) => `<option value="${s}">${labels[s]}</option>`).join('')
      if (tab === 3) {
        workFilter.add(new Option('待开始 · 可推进', 'Available'))
        workFilter.add(new Option('待开始 · 等待前置', 'Waiting'))
      }
      if (tab === 2)
        workFilter.innerHTML =
          '<option value="">全部周期</option><option value="roadmap">长期路线图</option><option value="execution">短期执行</option><option value="unset">未分类</option>'
      workFilter.dataset.tab = String(tab)
    }
  } else workFilter.hidden = true
}
function archivedPortfolio() {
  $('#crumb').textContent = '工作空间 / 历史计划'
  $('h1').textContent = '历史计划'
  $('#goal').textContent = '已归档 ' + data.history.length + ' 份，按归档时间从新到旧排列。'
  $('#view').innerHTML = data.history.length ? planList(data.history, true) : '<p>暂无已归档计划。</p>'
  renderBar()
  markSidebar()
}
let tab = 0
const workFilter = $('#work-filter')
workFilter.onchange = () => portfolio()
function portfolio() {
  const saved = new Map([...document.querySelectorAll('[data-fold]')].map((el) => [el.dataset.fold, el.open]))
  renderBar()
  const { description, body } = projectView(data, tab, workFilter.value, { esc, tag, track, stamp, planList })
  $('#crumb').textContent = '工作空间 / 项目工作台'
  $('h1').textContent = tabs[tab]
  $('#goal').textContent = description
  $('#view').innerHTML = body
  for (const el of document.querySelectorAll('[data-fold]'))
    if (saved.has(el.dataset.fold)) el.open = saved.get(el.dataset.fold)
  markSidebar()
}
const relationForm = $('#relation-form')
$('#subtask-form').onsubmit = async (e) => {
  e.preventDefault()
  const form = e.currentTarget
  const submit = $('#subtask-form .primary')
  const input = Object.fromEntries(new FormData(form))
  if (!input.minutes) delete input.minutes
  submit.disabled = true
  try {
    const res = await fetch('/subtask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...input, plan: form.dataset.plan, parentTask: form.dataset.parent }),
    })
    const result = await res.json()
    if (!res.ok) throw Error(result.error)
    $('#subtask').close()
    const { key, folded } = ganttFolds()
    folded.delete('task:' + form.dataset.parent)
    searchFolds.delete('task:' + form.dataset.parent)
    try {
      localStorage.setItem(key, JSON.stringify([...folded]))
    } catch {}
    if (p.tasks.some((t) => t.id === result.task.id)) {
      render()
      detail(result.task.id)
    } else selected = result.task.id
  } catch (err) {
    $('#subtask-form .red').textContent = err.message
  } finally {
    submit.disabled = false
  }
}
$('#split-form').onsubmit = async (e) => {
  e.preventDefault()
  const form = e.currentTarget
  const submit = $('#split-form .primary')
  submit.disabled = true
  try {
    const res = await fetch('/split', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        parent: form.dataset.parent,
        task: form.dataset.task,
        ...Object.fromEntries(new FormData(form)),
      }),
    })
    const result = await res.json()
    if (!res.ok) throw Error(result.error)
    $('#split').close()
    currentPlan(result.id)
  } catch (err) {
    $('#split-form .red').textContent = err.message
  } finally {
    submit.disabled = false
  }
}
function editRelations(id) {
  const plans = data.plans.filter((x) => x.plan && x.id !== id)
  const selected = data.relations.rows?.find((x) => x.id === id)
  const unavailable = (key) => key && !plans.some((x) => x.id === key)
  const previous = (key) => {
    const item = data.history.find((x) => x.id === key)
    return esc(item ? item.title + ' · ' + item.state + '（归档）' : key + ' · 不可用')
  }
  relationForm.dataset.id = id
  relationForm.elements.horizon.value = selected?.horizon || ''
  relationForm.elements.parent.disabled = Boolean(selected?.task)
  relationForm.dataset.revision = data.relations.revision
  $('#rel-title').textContent = '设置关系 · ' + data.plans.find((x) => x.id === id).plan.title
  relationForm.elements.parent.innerHTML =
    '<option value="">独立计划</option>' +
    (unavailable(selected?.parent)
      ? `<option value="${esc(selected.parent)}">${previous(selected.parent)}</option>`
      : '') +
    plans.map((x) => `<option value="${esc(x.id)}">${esc(x.plan.title)} · ${esc(x.id)}</option>`).join('')
  relationForm.elements.parent.value = selected?.parent || ''
  const retained = (selected?.depends || []).filter(unavailable)
  $('#prereqs').innerHTML =
    retained
      .map((key) => `<label><input type="checkbox" name="depends" value="${esc(key)}" checked>${previous(key)}</label>`)
      .join('') +
      plans
        .map(
          (x) =>
            `<label><input type="checkbox" name="depends" value="${esc(x.id)}" ${selected?.depends.includes(x.id) ? 'checked' : ''}>${esc(x.plan.title)} · ${esc(x.id)}</label>`,
        )
        .join('') || '<p>暂无其他当前计划</p>'
  $('#relation-form .red').textContent =
    data.relations.error ||
    (retained.length || unavailable(selected?.parent) ? '已有历史关联默认保留，解除后无法直接重新选择。' : '')
  $('#relation-form .primary').disabled = Boolean(data.relations.error) || !data.hierarchy
  if (!data.hierarchy) $('#relation-form .red').textContent = '请重启工作台服务后编辑关联。'
  $('#relations').showModal()
}
relationForm.onsubmit = async (e) => {
  e.preventDefault()
  const form = new FormData(relationForm)
  const submit = $('#relation-form .primary')
  submit.disabled = true
  try {
    const res = await fetch('/relations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: relationForm.dataset.id,
        revision: Number(relationForm.dataset.revision),
        parent: relationForm.elements.parent.value,
        horizon: form.get('horizon'),
        depends: form.getAll('depends'),
      }),
    })
    const result = await res.json()
    if (!res.ok) throw Error(result.error)
    $('#relations').close()
    if (result.revision > data.relations.revision) data.relations = result
    if (!active && !historyMode) portfolio()
  } catch (err) {
    $('#relation-form .red').textContent = err.message
  } finally {
    submit.disabled = false
  }
}
function choose(id, reset = true) {
  active = id
  if (reset) {
    searchFolds.clear()
    page = 0
    selectedPhase = ''
    $('#detail').close()
    $('#status').value = $('input').value = ''
    zoom = 1
  }
  const current = historyMode ? archivedItem : data.plans.find((x) => x.id === active)
  $('#archiveInfo').hidden = !archivedItem
  $('#return-project').hidden = !current?.plan || !data.all || historyMode || !tab
  $('#return-project').textContent = '← 返回' + tabs[tab]
  $('#plan-relations').innerHTML =
    current?.plan && data.all && !historyMode && relationPanel ? relationPanel(data, id, esc) : ''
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
  $('#filters').style.display = 'none'
  syncCrumb()
  markSidebar()
  if (!p) {
    $('#detail').close()
    $('article').textContent = $('h1').textContent = $('#goal').textContent = ''
    if (active || historyMode) $('#view').textContent = ''
    if (!active) historyMode ? archivedPortfolio() : portfolio()
    else if (data.all) {
      $('h1').textContent = idLabel(active)
      $('#goal').textContent = '数据未同步 · ' + (current?.error || '计划已移除，请选择其他计划')
    }
  } else if (!unchanged) {
    const scroll = $('#view .scroll')?.scrollLeft
    const expanded = [...document.querySelectorAll('#view details[open]')].map((el) =>
      el.querySelector('summary').textContent.slice(0, 4),
    )
    render()
    if (scroll && $('#view .scroll')) $('#view .scroll').scrollLeft = scroll
    for (const el of document.querySelectorAll('#view details'))
      el.open = expanded.includes(el.querySelector('summary').textContent.slice(0, 4))
    if ($('#detail').open) detail(selected)
  }
  renderBar()
  markSidebar()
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
function updateLevelGuide() {
  const { scenario, level } = $('form').elements
  const recommended = scenario.selectedOptions[0].dataset.level
  const site = scenario.value === 'software-site'
  if (site) level.value = ''
  level.disabled = site
  $('#site-guide').hidden = !site
  $('#level-guide').hidden = site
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
    const solo = !data.all
    document.body.classList.toggle('solo', solo)
    $('#soloBrand').hidden = !solo
    $('#switcher').hidden = !data.all
    renderPlans()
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
  $('#relations').close()
  $('#split').close()
  $('#subtask').close()
  $('#return-project').hidden = true
  $('#plan-relations').textContent = ''
  $('#project-bar').hidden = $('#switcher').hidden = true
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
  if (page === 1 && p.tasks.some((t) => t.status === 'In Progress')) redrawChart()
}
function redrawChart() {
  if (p && page === 1 && $('#view .chart')) {
    const old = $('#view .scroll')
    const index = [...old.querySelectorAll('button')].indexOf(document.activeElement)
    const left = old.scrollLeft
    const ts = filteredTasks()
    const temp = document.createElement('template')
    temp.innerHTML = ganttPlot(ts)
    const next = temp.content.querySelector('.scroll')
    if (!next) return
    $('.gantt .line b').textContent = temp.content.querySelector('.line b').textContent
    if (!old.isEqualNode(next)) {
      old.replaceWith(next)
      next.scrollLeft = left
      if (index >= 0) next.querySelectorAll('button')[index]?.focus({ preventScroll: true })
    }
  }
}
window.addEventListener('resize', redrawChart)
setInterval(refreshTime, 1000)
document.addEventListener('visibilitychange', refreshTime)
