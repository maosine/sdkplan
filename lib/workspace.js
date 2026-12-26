import { checkpoint } from './history.js'
import fs from 'node:fs'
import path from 'node:path'
import { draft, report, validate } from './engine.js'

import { workspace, ordinary } from './storage.js'
import { managedPlan, planFile, readIndex, register } from './names.js'
export { workspace, managedPlan, planFile }
export const readPlan = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
export function checkedRead(file, root = workspace, save = true) {
  const id = managedPlan(file, root)
  const p = readPlan(file)
  return id ? checkpoint(root, id, p, save) : p
}
export function createPlan({ id, title, scenario, level, name }, root = workspace) {
  if (typeof id !== 'string' || !id || typeof title !== 'string' || !title.trim() || title.length > 120)
    throw Error('请输入计划标识和名称')
  return register(root, id, name, calibrate(validate(draft(scenario, level, title.trim())), root))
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
export function catalog(root = workspace, cache, save = true) {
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
  if (cache) for (const key of cache.keys()) if (!ids.has(key)) cache.delete(key)
  return [...ids]
    .sort((a, b) => (a === 'default' ? -1 : b === 'default' ? 1 : a.localeCompare(b)))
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
      const result = snapshot(id, () => checkpoint(root, id, readPlan(file ?? planFile(id, root, names)), save))
      if (file) result.file = path.relative(root, file).split(path.sep).join('/')
      if (stamp && !result.error) cache.set(id, { stamp, result })
      else cache?.delete(id)
      return result
    })
}

// Read existing plans once at draft creation. No history writes, including dry runs.
export function calibrate(p, root) {
  const samples = new Map()
  for (const { plan, metrics } of catalog(root, undefined, false)) {
    if (!plan || plan.scenario !== p.scenario || plan.level !== p.level) continue
    for (const task of plan.tasks) {
      const x = metrics.timing.byId[task.id]
      if (task.status !== 'Verified' || !x.activeSeconds || !x.estimateSeconds) continue
      const phase = plan.phases.find((a) => a.id === task.phase).title
      if (!samples.has(phase)) samples.set(phase, [])
      samples.get(phase).push(x.activeSeconds / x.estimateSeconds)
    }
  }
  for (const task of p.tasks) {
    const values = samples.get(p.phases.find((a) => a.id === task.phase).title)
    if (!values || values.length < 3) continue
    values.sort((a, b) => a - b)
    const median = (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2
    task.estimateMinutes = Math.max(1, Math.round(task.estimateMinutes * Math.min(2, Math.max(0.5, median))))
    task.estimateSource = 'history'
  }
  return p
}
