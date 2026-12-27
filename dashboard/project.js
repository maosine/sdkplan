export const tabs = ['项目总览', '计划树', '路线图', '当前执行', '依赖关系', '交付物']
const descriptions = [
  '汇总当前工作区的有效计划，按任务数计算验收进度。',
  '展开计划查看阶段和任务。通过「设置关系」指定所属计划和前置计划。',
  '按计划中的阶段顺序展示验收进度，未排期的阶段不推算日期。',
  '汇总正在执行、阻塞、待验收和可开始的任务。',
  '箭头从前置指向后续。跨计划关系用于提醒，不改变任务状态。',
  '按计划汇总已交付任务的验收标准与证据。',
]
const queue = ['In Progress', 'Blocked', 'Completed', 'Ready']
export function projectView(data, tab, filter, { esc, tag, track, stamp, planList }) {
  const plans = data.plans.filter((x) => x.plan)
  const links = new Map((data.relations?.rows || []).map((row) => [row.id, row]))
  const byId = new Map(plans.map((x) => [x.id, x]))
  const tasks = plans.flatMap((x) => x.plan.tasks.map((t) => ({ x, t })))
  const count = (s) => tasks.filter(({ t }) => t.status === s).length
  const jump = (x) => `<button class="jump" data-open="${esc(x.id)}">${esc(x.plan.title)}</button>`
  const edit = (x) => `<button class="edit-link" data-edit="${esc(x.id)}">设置关系</button>`
  const task = (x, t) => `<button class="work-item" data-open="${esc(x.id)}" data-task="${esc(t.id)}">
    <span>${esc(t.id)}</span><b>${esc(t.title)}</b>${tag(t)}<span>${esc(t.owner)}</span></button>`
  const ref = (id) => {
    if (byId.has(id)) return jump(byId.get(id))
    const i = data.history.findIndex((x) => x.id === id)
    return i < 0
      ? `<span class="red">${esc(id)} · 不可用</span>`
      : `<button data-history="${i}">${esc(data.history[i].title || id)} · 已归档</button>`
  }
  const head = (x) =>
    `<div class="project-head">${jump(x)}<span>${x.metrics.verified} / ${x.metrics.total} 已验收</span>${edit(x)}</div>`
  const empty = (msg) => `<p class="panel">${msg}</p>`
  function overview() {
    const stats = [
      ['当前计划', plans.length, '计划树', 1],
      ['进行中', count('In Progress'), '待开始 ' + count('Ready'), 3],
      ['阻塞任务', count('Blocked'), '检查依赖', 4],
      ['已验收', count('Verified') + ' / ' + tasks.length, '待验收 ' + count('Completed'), 5],
    ]
    const focus = queue.flatMap((s) => tasks.filter(({ t }) => t.status === s)).slice(0, 5)
    return `<div class="stats">${stats.map(([name, n, hint, i]) => `<button class="stat" data-tab="${i}"><span>${name}</span><strong>${n}</strong>${hint} ↗</button>`).join('')}</div>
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
      const parent = links.get(x.id)?.parent
      const phases = x.plan.phases
        .map((a) => {
          const items = x.plan.tasks.filter((t) => t.phase === a.id)
          return `<details data-fold="${esc(x.id)}:${esc(a.id)}"><summary>${esc(a.title)} <span>${items.length} 项</span></summary>${items.map((t) => task(x, t)).join('')}</details>`
        })
        .join('')
      return `<div class="branch">${head(x)}${parent && !byId.has(parent) ? '所属计划 ' + ref(parent) : ''}
        <details open data-fold="${esc(x.id)}"><summary>${subs.length} 个子计划 · ${x.plan.phases.length} 个阶段</summary>
        <div class="indent">${subs.map(branch).join('')}${phases}</div></details></div>`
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
        return `<details class="stage" data-fold="${esc(x.id)}:${esc(a.id)}"><summary><span>${String(i + 1).padStart(2, '0')}</span> ${esc(a.title)} · ${n}/${ts.length} <span>${esc(range)}</span>${track((100 * n) / (ts.length || 1))}</summary>${ts.map((t) => task(x, t)).join('')}</details>`
      })
      .join(
        '',
      )}</div>`
  }
  function edges(x) {
    const index = new Map(x.plan.tasks.map((t) => [t.id, t]))
    const deps = links.get(x.id)?.depends || []
    const node = (t) =>
      `<button data-open="${esc(x.id)}" data-task="${esc(t.id)}">${esc(t.id)} · ${esc(t.title)} ${tag(t)}</button>`
    const rows = x.plan.tasks
      .filter((t) => t.depends.length)
      .map(
        (t) =>
          `<div class="edge"><div>${t.depends.map((d) => node(index.get(d))).join('')}</div>→<div>${node(t)}</div></div>`,
      )
    return `<div class="panel block">${head(x)}
      <h3>前置计划</h3>${deps.length ? deps.map((id) => `<div>${ref(id)} · ${byId.has(id) ? (byId.get(id).metrics.passed ? '已通过' : '待验收') : '请核对历史状态'}</div>`).join('') : '<p>无前置计划</p>'}
      <h3>任务依赖</h3>${rows.join('') || '<p>无任务依赖</p>'}</div>`
  }
  function groups() {
    const statuses = tab === 3 ? queue : ['Completed', 'Verified']
    return (
      plans
        .map((x) => {
          const rows = statuses.flatMap((s) => x.plan.tasks.filter((t) => t.status === s && (!filter || filter === s)))
          return rows.length
            ? `<div class="panel block">${head(x)}${rows
                .map(
                  (t) =>
                    `<div class="entry">${task(x, t)}${
                      tab === 5
                        ? `<p>${esc(t.acceptance)}</p><div class="proof">${esc(t.evidence.join('\n') || '待提交验收证据')}</div>`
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
          ? plans.map(roadmap).join('')
          : tab === 4
            ? plans.map(edges).join('')
            : groups()
  return {
    description: descriptions[tab] + (issues ? ' 有 ' + issues + ' 份异常计划未计入。' : ''),
    body: (data.relations?.error ? `<p class="red">${esc(data.relations.error)}</p>` : '') + body,
  }
}
