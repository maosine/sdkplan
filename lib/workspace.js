import { applyBrief } from './planning.js'
import { checkpoint } from './history.js'
import { codes } from './codes.js'
import fs from 'node:fs'
import path from 'node:path'
import { reviseTime, draft, report, validate } from './engine.js'

import { archivePlan, summary, terminal } from './archive.js'
import { workspace, ordinary, privateDir } from './storage.js'
import { managedPlan, planFile, readIndex, register, readArchive, saveIndex } from './names.js'
export { workspace, managedPlan, planFile }
export const readPlan = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
export function checkedRead(file, root = workspace, save = true) {
  const id = managedPlan(file, root)
  const p = readPlan(file)
  return id ? checkpoint(root, id, p, save) : p
}
export function createPlan({ id, title, scenario, level, name, goal, scope, nonGoals, source }, root = workspace) {
  if (typeof id !== 'string' || !id || typeof title !== 'string' || !title.trim() || title.length > 120)
    throw Error('请输入计划标识和名称')
  return register(
    root,
    id,
    name,
    calibrate(validate(applyBrief(draft(scenario, level, title.trim()), { goal, scope, nonGoals, source })), root),
  )
}
export function snapshot(id, read) {
  try {
    const plan = read()
    return { id, plan, metrics: report(plan) }
  } catch (e) {
    const error =
      e instanceof SyntaxError
        ? '计划文件的 JSON 语法有误'
        : e.code === 'ENOENT'
          ? '找不到计划文件'
          : /[\u4e00-\u9fff]/.test(e.message) && !e.code
            ? e.message
            : '计划字段缺失或格式不正确，请运行校验命令'
    return { id, error }
  }
}
export function creationTime(plan, file) {
  if (plan.createdAt) return plan.createdAt
  const first = plan.history.reduce((min, event) => Math.min(min, Date.parse(event.at)), Infinity)
  return Number.isFinite(first) ? new Date(first).toISOString() : fs.statSync(file).birthtime.toISOString()
}
export function catalog(root = workspace, cache, save = true, { compact = false, auto = false } = {}) {
  const archived = readArchive(root)
  const dir = path.join(root, 'plans')
  const names = readIndex(root)
  const ids = new Set(names.keys())
  const stems = new Set([...names].filter(([id]) => id !== 'default').map(([, stem]) => stem))
  if (fs.existsSync(path.join(root, 'plan.json'))) ids.add('default')
  if (ordinary(dir))
    for (const f of fs.readdirSync(dir)) {
      const stem = f.slice(0, -5)
      if (f.endsWith('.json') && f !== 'default.json' && !stems.has(stem)) ids.add(stem)
    }
  for (const id of archived.keys()) ids.delete(id)
  if (cache) for (const key of cache.keys()) if (!ids.has(key)) cache.delete(key)
  return [...ids]
    .map((id) => {
      let file, stamp
      try {
        file = planFile(id, root, names)
        if (cache) {
          const meta = fs.statSync(file, { bigint: true })
          stamp = [file, meta.ino, meta.mtimeNs, meta.ctimeNs, meta.size].join('/')
        }
      } catch {
        cache?.delete(id)
      }
      if (stamp && cache.get(id)?.stamp === stamp) return cache.get(id).result
      let createdAt
      const result = snapshot(id, () => {
        file ??= planFile(id, root, names)
        const plan = checkpoint(root, id, readPlan(file), save)
        createdAt = creationTime(plan, file)
        return plan
      })
      if (file) result.file = path.relative(root, file).split(path.sep).join('/')
      let entry = result
      if (!result.error) {
        const info = summary(id, result.file, result.plan, result.metrics)
        if (auto && terminal(info.state)) {
          try {
            archivePlan(root, id)
            cache?.delete(id)
            return null
          } catch (e) {
            // Keep a completed plan visible until its archive succeeds.
            result.error = '自动归档失败，请检查文件与写锁。' + e.message
          }
        }
        entry = compact
          ? result.error
            ? { id, file: result.file, error: result.error }
            : info
          : { ...result, state: info.state }
      }
      if (createdAt) entry.createdAt = createdAt
      if (stamp && !entry.error) cache.set(id, { stamp, result: entry, sampleFormat: 2 })
      else cache?.delete(id)
      return entry
    })
    .filter(Boolean)
    .sort(
      (a, b) =>
        (b.createdAt ? Date.parse(b.createdAt) : -Infinity) - (a.createdAt ? Date.parse(a.createdAt) : -Infinity) ||
        a.id.localeCompare(b.id),
    )
}

// The local summary cache is disposable. Never use it to authorize a write.
export function listActive(root = workspace, save = true) {
  const dir = path.join(root, '.history'),
    file = path.join(dir, 'active-summary.v1.json')
  ordinary(root)
  ordinary(dir)
  let raw = ''
  if (ordinary(file)) raw = fs.readFileSync(file, 'utf8')
  const cache = new Map()
  try {
    for (const [id, entry] of Object.entries(JSON.parse(raw || '{}'))) {
      if (
        entry?.result?.id === id &&
        entry.result.createdAt &&
        entry.sampleFormat === 2 &&
        Array.isArray(entry.result.samples) &&
        !terminal(entry.result.state)
      )
        cache.set(id, entry)
    }
  } catch {
    cache.clear()
  }
  const rows = catalog(root, cache, save, { compact: true, auto: save })
  if (save && (cache.size || raw) && raw !== JSON.stringify(Object.fromEntries(cache), null, 2) + '\n') {
    privateDir(root, '.history')
    saveIndex(file, cache)
  }
  return rows
}
// Keep the old ratio in the index for backwards compatibility. Ratios alone
// cannot establish actual duration or whether timing was trustworthy.
function historyByPhase(p, root) {
  const samples = new Map()
  for (const row of [...listActive(root, false), ...readArchive(root).values()]) {
    if (row.error || row.scenario !== p.scenario || row.level !== p.level) continue
    for (const [phase, , seconds] of row.samples) {
      if (!Number.isSafeInteger(seconds) || seconds <= 0) continue
      if (!samples.has(phase)) samples.set(phase, [])
      samples.get(phase).push(seconds)
    }
  }
  const estimates = new Map()
  for (const [phase, values] of samples) {
    if (values.length < 3) continue
    values.sort((a, b) => a - b)
    const median = (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2
    estimates.set(phase, { minutes: Math.min(525600, Math.ceil(median / 60)), count: values.length })
  }
  return estimates
}
export function calibrate(p, root) {
  codes(p, true)
  const estimates = historyByPhase(p, root)
  const parents = new Set(p.tasks.map((t) => t.parentTask))
  const phases = new Map(p.phases.map((x) => [x.id, x.title]))
  for (const t of p.tasks) {
    if (t.actualStart || t.estimateSource !== 'template' || t.status === 'Cancelled' || p.scheduleStart) continue
    if (t.parentTask || parents.has(t.id)) continue
    const match = estimates.get(phases.get(t.phase))
    if (!match) continue
    t.estimateMinutes = match.minutes
    t.estimateSource = 'history'
  }
  return p
}
export function autoEstimate(p, id, root, opt = {}) {
  const task = p.tasks.find((t) => t.id === id)
  if (!task || task.status === 'Cancelled') throw Error('请指定有效任务')
  if (task.actualStart) throw Error('已开工任务保留原估算')
  if (p.scheduleStart && !opt.reason?.trim()) throw Error('调整已排期计划需 --reason 说明原因')
  const phase = p.phases.find((x) => x.id === task.phase).title
  const nested = task.parentTask || p.tasks.some((t) => t.parentTask === id)
  const match = nested ? undefined : historyByPhase(p, root).get(phase)
  const template = draft(p.scenario, p.level)
  const index = template.phases.findIndex((x) => x.title === phase)
  const exact = template.tasks.find(
    (t) =>
      t.phase === template.phases[index]?.id &&
      t.id === id &&
      t.title === task.title &&
      t.parentTask === task.parentTask,
  )
  let initial = nested ? (exact?.estimateMinutes ?? task.estimateMinutes) : template.tasks[index]?.estimateMinutes
  if (!match && !initial && p.scenario === 'new' && p.level === 'L3') {
    const site = draft('software-site')
    const stage = site.phases.find((x) => x.title === phase)
    initial = site.tasks.find((t) => t.phase === stage?.id && t.id === id && t.title === task.title)?.estimateMinutes
  }
  const minutes = match?.minutes ?? initial
  if (!minutes) throw Error('自定义阶段缺少同类计时样本，请按实际改动和验证成本指定分钟数')
  const basis = match ? match.count + ' 项同阶段执行时长中位数' : 'AI 阶段初值，需复核'
  const result = reviseTime(p, 'estimate', id, String(minutes), {
    ...opt,
    reason: [opt.reason, basis].filter(Boolean).join(' · '),
  })
  result.tasks.find((t) => t.id === id).estimateSource = match ? 'history' : 'template'
  return validate(result)
}
