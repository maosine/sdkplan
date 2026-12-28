import { outline } from './clock.js'
export const tabs = ['项目总览', '计划树', '路线图', '当前执行', '依赖关系', '交付物']
const descriptions = [
  '汇总当前工作区的有效计划，按任务数计算验收进度。',
  '展开计划查看阶段和任务。层级汇总包含归档子计划，每份计划只计一次。',
  '按长期路线图与短期执行分层。通过「设置关系」调整周期，未排期的阶段不推算日期。',
  '汇总正在执行、阻塞、待验收和可开始的任务。',
  '箭头从前置指向后续。前置计划未通过时，命令行会拦截开工。',
  '按计划汇总已交付任务的文件、验收标准与证据。',
]
function fileLabel(file) {
  const recipients = !file.from && file.consumers?.length ? '指定给 ' + file.consumers.join('、') : ''
  return [file.path, file.description, recipients].filter(Boolean).join(' · ')
}

export function artifactFields(tasks, task, code, artifactIndex) {
  if (!tasks.some((t) => t.artifacts?.length)) return []
  const fields = []
  if (task.artifacts?.length) fields.push(['本任务产物', task.artifacts.map(fileLabel)])
  if (!artifactIndex) return [...fields, ['上游文件', '重启工作台后刷新以查看来源。']]
  const inputs = artifactIndex(tasks)(task.id)
  if (inputs.length) {
    const rows = inputs.map((f) => code(f.from) + ' · ' + fileLabel(f))
    fields.push(['上游文件（来源任务已验收）', rows])
  }
  return fields
}

function deliveryDetails(t, esc) {
  const files = t.artifacts?.length ? '<p><b>产物文件</b>\n' + esc(t.artifacts.map(fileLabel).join('\n')) + '</p>' : ''
  const proof = esc(t.evidence.join('\n') || '待提交验收证据')
  return files + `<p>${esc(t.acceptance)}</p><div class="proof">${proof}</div>`
}

const queue = ['In Progress', 'Blocked', 'Completed', 'Ready']
// Only parent edges contribute to totals. A shared prerequisite is never a child by implication.
export function projectIndex(data) {
  const active = new Map(data.plans.filter((x) => x.plan).map((x) => [x.id, x]))
  const archived = new Map(data.history.map((x, i) => [x.id, { ...x, index: i }]))
  const links = new Map((data.relations?.rows || []).map((row) => [row.id, row]))
  const children = new Map()
  for (const { id, parent } of links.values()) {
    if (!parent) continue
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent).push(id)
  }
  const cache = new Map()
  function summary(id) {
    if (cache.has(id)) return cache.get(id)
    const current = active.get(id)
    const old = archived.get(id)
    const m = current?.metrics || old
    const result = {
      total: m?.total ?? 0,
      verified: m?.verified ?? 0,
      blocked: m?.blocked ?? 0,
      archived: !current && old ? 1 : 0,
      missing: m ? 0 : 1,
      passed: current ? current.metrics.passed && current.state !== '已激活' : old?.state === '已完成',
    }
    for (const child of children.get(id) || []) {
      const sub = summary(child)
      const source = links.get(child).task
      if (source && !sub.missing) {
        // A delegated task remains in its own plan for sign-off, not in the combined work count.
        const task = current?.plan.tasks.find((t) => t.id === source)
        if (task || old) {
          result.total--
          if (task?.status === 'Verified' || old?.state === '已完成') result.verified--
        }
      }
      for (const key of ['total', 'verified', 'blocked', 'archived', 'missing']) result[key] += sub[key]
      result.passed &&= sub.passed
    }
    for (const dep of links.get(id)?.depends || []) result.passed &&= summary(dep).passed
    cache.set(id, result)
    return result
  }
  function state(id) {
    const x = active.get(id)
    const old = archived.get(id)
    if (!x && !old) return '不可用'
    if (x?.state === '已激活') return '已激活，待复核'
    if (!x && old.state === '已取消') return '已取消'
    if (summary(id).passed) return '已通过'
    if (x?.metrics.blocked) return '已阻塞'
    return x && !x.metrics.passed ? x.state || '未验收' : '关联计划未通过'
  }
  const waiting = (id) => {
    const result = new Set()
    let row = links.get(id)
    while (row) {
      for (const key of row.depends) if (!summary(key).passed) result.add(key)
      if (!row.task) break
      const task = active.get(row.parent)?.plan.tasks.find((t) => t.id === row.task)
      if (!['Ready', 'In Progress'].includes(task?.status)) result.add(row.parent)
      row = links.get(row.parent)
    }
    return [...result]
  }
  return { active, archived, links, children, summary, state, waiting }
}

export function relationPanel(data, id, esc) {
  const { active, archived, links, children, summary, state, waiting } = projectIndex(data)
  const subs = children.get(id) || []
  const parent = links.get(id)?.parent
  const deps = links.get(id)?.depends || []
  if (!subs.length && !parent && !deps.length) return ''
  const s = summary(id)
  const link = (key) => {
    const x = active.get(key),
      old = archived.get(key)
    if (!x && !old) return `<span class="red">${esc(key)} · 不可用</span>`
    const target = x ? `data-open="${esc(key)}"` : `data-history="${old.index}"`
    return `<button class="rel-chip" ${target}>${esc(x?.plan.title || old?.title || key)} · ${x ? '' : '归档 · '}${state(key)}</button>`
  }
  const row = (label, keys) =>
    keys.length ? `<div class="rel-row"><b>${label}</b>${keys.map(link).join('')}</div>` : ''
  return `<div class="panel rel-panel">
    ${subs.length ? `<div class="rel-row"><b>含子计划</b>已验收 ${s.verified} / ${s.total} 项 · 阻塞 ${s.blocked} 项 · 归档 ${s.archived} 份${s.missing ? ' · 未计入 ' + s.missing + ' 份异常计划' : ''}</div>` : ''}
    ${row('所属计划', parent ? [parent] : [])}${links.get(id)?.task ? `<button data-open="${esc(parent)}" data-task="${esc(links.get(id).task)}">来源任务 ${esc(active.get(parent)?.metrics?.codes?.tasks?.[links.get(id).task]?.code || links.get(id).task)} →</button>` : ''}${row('子计划', subs)}${row('前置计划', deps)}
    ${waiting(id).length ? '<p class="red">前置计划尚未通过，请先核对依赖。</p>' : ''}</div>`
}
export function projectView(data, tab, filter, { esc, tag, track, stamp, planList }) {
  const plans = data.plans.filter((x) => x.plan)
  const { links, active: byId, summary, state, waiting, children: allChildren } = projectIndex(data)
  const delegated = new Set(
    [...links.values()].filter((r) => r.task && byId.has(r.id)).map((r) => r.parent + ':' + r.task),
  )
  const parents = new Set(
    plans.flatMap((x) =>
      x.plan.tasks
        .filter((t) => t.parentTask && !['Verified', 'Cancelled'].includes(t.status))
        .map((t) => x.id + ':' + t.parentTask),
    ),
  )
  const proxy = (x, t) =>
    (delegated.has(x.id + ':' + t.id) || parents.has(x.id + ':' + t.id)) && ['Ready', 'In Progress'].includes(t.status)
  const tasks = plans.flatMap((x) => x.plan.tasks.map((t) => ({ x, t })))
  const readyGroup = (x) => (data.relations?.error || waiting(x.id).length ? 'Waiting' : 'Available')
  const count = (s) => tasks.filter(({ t }) => t.status === s).length
  const jump = (x) => `<button class="jump" data-open="${esc(x.id)}">${esc(x.plan.title)}</button>`
  const edit = (x) => `<button class="edit-link" data-edit="${esc(x.id)}">设置关系</button>`
  const task = (x, t) => `<button class="work-item" data-open="${esc(x.id)}" data-task="${esc(t.id)}">
    <span title="${esc(t.id)}">${esc(x.metrics?.codes?.tasks?.[t.id]?.code || t.id)}</span><b>${esc(t.title)}</b>${tag(t)}<span>${esc(t.owner)}</span></button>`
  const ref = (id) => {
    if (byId.has(id)) return jump(byId.get(id))
    const i = data.history.findIndex((x) => x.id === id)
    return i < 0
      ? `<span class="red">${esc(id)} · 不可用</span>`
      : `<button data-history="${i}">${esc(data.history[i].title || id)} · 已归档</button>`
  }
  function taskTree(x, items) {
    if (!items.some((t) => t.parentTask)) return items.map((t) => task(x, t)).join('')
    let html = '',
      open = 0
    for (const { t, depth, count } of outline(items)) {
      while (open > depth) {
        html += '</details>'
        open--
      }
      if (count) {
        html += `<details class="nested-group" data-fold="${esc(x.id)}:task:${t.id}" open><summary>${esc(x.metrics?.codes?.tasks?.[t.id]?.code || t.id)} · ${depth + 2}级 · ${esc(t.title)} · ${count} 个子任务</summary>`
        open++
      }
      html += task(x, t)
    }
    return html + '</details>'.repeat(open)
  }
  const head = (x) => {
    const pending = waiting(x.id)
    return (
      `<div class="project-head">${jump(x)}<span>本计划 ${x.metrics.verified} / ${x.metrics.total} 已验收</span>${edit(x)}</div>` +
      (pending.length
        ? `<p class="red">前置未通过 · ${pending.map((id) => esc(byId.get(id)?.plan.title || id) + '（' + state(id) + '）').join('、')}</p>`
        : '')
    )
  }
  const empty = (msg) => `<p class="panel">${msg}</p>`
  function overview() {
    const stats = [
      ['当前计划', plans.length, '计划树', 1],
      [
        '进行中',
        tasks.filter(({ x, t }) => t.status === 'In Progress' && !proxy(x, t)).length,
        '查看执行中',
        3,
        'In Progress',
      ],
      ['阻塞任务', count('Blocked'), '查看原因', 3, 'Blocked'],
      [
        '已验收',
        count('Verified') + ' / ' + tasks.filter(({ x, t }) => !delegated.has(x.id + ':' + t.id)).length,
        '待验收 ' + count('Completed'),
        5,
      ],
    ]
    const needsReview = plans.filter((x) => waiting(x.id).length)
    const ready = tasks.filter(({ x, t }) => t.status === 'Ready' && !proxy(x, t))
    const available = ready.filter(({ x }) => readyGroup(x) === 'Available').length
    const focus = queue
      .flatMap((s) =>
        tasks
          .filter(({ x, t }) => t.status === s && !proxy(x, t) && (s !== 'Ready' || readyGroup(x) === 'Available'))
          .sort((a, b) => a.t.priority.localeCompare(b.t.priority)),
      )
      .slice(0, 5)
    return `<div class="stats">${stats.map(([name, n, hint, i, status]) => `<button class="stat" data-tab="${i}" data-filter="${status || ''}"><span>${name}</span><strong>${n}</strong>${hint} ↗</button>`).join('')}</div>
      ${
        ready.length
          ? `<div class="ready-summary"><b>待开始 ${ready.length} 项</b>
        <button data-tab="3" data-filter="Available">可推进 ${available} →</button>
        <button data-tab="3" data-filter="Waiting">等待前置 ${ready.length - available} →</button></div>`
          : ''
      }
      ${needsReview.length ? `<button class="review-deps" data-tab="4">${needsReview.length} 份计划的前置条件尚未满足，查看依赖 →</button>` : ''}
      ${focus.length ? `<div class="panel focus"><div class="project-head"><h2>当前执行</h2><button data-tab="3">查看全部 →</button></div>${focus.map(({ x, t }) => `<div class="focus-line">${jump(x)}${task(x, t)}</div>`).join('')}</div>` : ''}
      <h2>计划列表</h2>${data.plans.length ? planList(data.plans) : empty('还没有计划，点击「新建计划」开始。')}`
  }
  function tree() {
    const children = new Map()
    for (const x of plans) {
      const parent = links.get(x.id)?.parent
      const key = byId.has(parent) ? parent : ''
      if (!children.has(key)) children.set(key, [])
      children.get(key).push(x)
    }
    function branch(x) {
      const subs = children.get(x.id) || []
      const ids = allChildren.get(x.id) || []
      const others = ids.filter((key) => !byId.has(key))
      const s = summary(x.id)
      const parent = links.get(x.id)?.parent
      const phases = x.plan.phases
        .map((a) => {
          const items = x.plan.tasks.filter((t) => t.phase === a.id)
          return `<details data-fold="${esc(x.id)}:${esc(a.id)}"><summary>${esc(x.metrics.codes?.phases?.[a.id]?.code || a.id)} ${esc(a.title)} <span>${items.length} 项</span></summary>${taskTree(x, items)}</details>`
        })
        .join('')
      return `<div class="branch">${head(x)}${parent && !byId.has(parent) ? '所属计划 ' + ref(parent) : ''}
        ${ids.length ? `<div class="rollup">含子计划 · 已验收 ${s.verified} / ${s.total} 项 · 阻塞 ${s.blocked} 项 · 归档 ${s.archived} 份${s.missing ? ' · 未计入 ' + s.missing + ' 份异常计划' : ''}${track((100 * s.verified) / (s.total || 1))}</div>` : ''}
        <details open data-fold="${esc(x.id)}"><summary>${ids.length} 个子计划 · ${x.plan.phases.length} 个阶段</summary>
        <div class="indent">${subs.map(branch).join('')}${others.map((key) => `<div>${ref(key)} · ${state(key)}</div>`).join('')}${phases}</div></details></div>`
    }
    return (children.get('') || []).map((x) => `<div class="panel block">${branch(x)}</div>`).join('')
  }
  function roadmap(x) {
    return `<div class="panel block">${head(x)}<p>${esc(x.plan.goal)}</p>${x.plan.phases
      .map((a, i) => {
        const ts = x.plan.tasks.filter((t) => t.phase === a.id)
        const n = ts.filter((t) => t.status === 'Verified').length
        const dates = ts
          .flatMap((t) => {
            const c = x.metrics.timing.byId[t.id]
            return [c.plannedStart || t.start, c.plannedEnd || t.end]
              .filter(Boolean)
              .map((d) => new Date(d).getTime())
              .filter(Number.isFinite)
          })
          .sort((a, b) => a - b)
        const range = dates.length
          ? stamp(new Date(dates[0]).toISOString()) + ' — ' + stamp(new Date(dates.at(-1)).toISOString())
          : '未排期'
        return `<details class="stage" data-fold="${esc(x.id)}:${esc(a.id)}"><summary><span>${esc(x.metrics.codes?.phases?.[a.id]?.code || a.id)}</span> ${esc(a.title)} · ${n}/${ts.length} <span>${esc(range)}</span>${track((100 * n) / (ts.length || 1))}</summary>${taskTree(x, ts)}</details>`
      })
      .join('')}</div>`
  }
  function horizons() {
    const groups = [
      ['roadmap', '长期路线图'],
      ['execution', '短期执行'],
      ['unset', '未分类'],
    ]
    return (
      groups
        .map(([key, title]) => {
          const rows = plans.filter((x) => (links.get(x.id)?.horizon || 'unset') === key)
          if (!rows.length || (filter && filter !== key)) return ''
          return `<h2>${title} · ${rows.length} 份</h2>${rows.map(roadmap).join('')}`
        })
        .join('') || empty('该周期暂无计划。请在「设置关系」中调整周期。')
    )
  }
  function edges(x) {
    const index = new Map(x.plan.tasks.map((t) => [t.id, t]))
    const deps = links.get(x.id)?.depends || []
    const node = (t) =>
      `<button data-open="${esc(x.id)}" data-task="${esc(t.id)}">${esc(x.metrics?.codes?.tasks?.[t.id]?.code || t.id)} · ${esc(t.title)} ${tag(t)}</button>`
    const rows = x.plan.tasks
      .filter((t) => t.depends.length)
      .map(
        (t) =>
          `<div class="edge"><div>${t.depends.map((d) => node(index.get(d))).join('')}</div>→<div>${node(t)}</div></div>`,
      )
    return `<div class="panel block">${head(x)}
      <h3>前置计划</h3>${deps.length ? deps.map((id) => `<div>${ref(id)} · ${state(id)}</div>`).join('') : '<p>无前置计划</p>'}
      <h3>任务依赖</h3>${rows.join('') || '<p>无任务依赖</p>'}</div>`
  }
  function groups() {
    const statuses = tab === 3 ? queue : ['Completed', 'Verified']
    return (
      plans
        .map((x) => {
          const rows = statuses.flatMap((s) =>
            x.plan.tasks.filter(
              (t) =>
                t.status === s &&
                !proxy(x, t) &&
                (!filter || filter === s || (s === 'Ready' && filter === readyGroup(x))),
            ),
          )
          return rows.length
            ? `<div class="panel block">${head(x)}${rows
                .map(
                  (t) =>
                    `<div class="entry">${task(x, t)}${
                      tab === 5
                        ? deliveryDetails(t, esc)
                        : `<p>${esc(t.blocker || t.priority + ' · ' + t.acceptance)}</p>`
                    }</div>`,
                )
                .join('')}</div>`
            : ''
        })
        .join('') || empty(tab === 3 ? '没有符合条件的执行任务。' : '暂无符合条件的交付记录。')
    )
  }
  const issues = data.plans.length - plans.length
  const body = !tab
    ? overview()
    : !plans.length
      ? empty('暂无可用计划。')
      : tab === 1
        ? tree()
        : tab === 2
          ? horizons()
          : tab === 4
            ? plans.map(edges).join('')
            : groups()
  return {
    description: descriptions[tab] + (issues ? ' 有 ' + issues + ' 份异常计划未计入。' : ''),
    body: (data.relations?.error ? `<p class="red">${esc(data.relations.error)}</p>` : '') + body,
  }
}
