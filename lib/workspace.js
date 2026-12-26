import { checkpoint } from './history.js'
import fs from 'node:fs'
import path from 'node:path'
import { draft, report, validate } from './engine.js'

import { workspace, ensureWorkspace } from './storage.js'
export { workspace }
export function planFile(id = 'default', root = workspace) {
  if (
    id !== 'default' &&
    (!/^[a-z0-9\u4e00-\u9fff][a-z0-9\u4e00-\u9fff_-]{0,63}$/.test(id) ||
      /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(id))
  )
    throw Error('计划标识请用中文、小写字母或数字开头，可含短横线或下划线，最长 64 字')
  const dir = id === 'default' ? root : path.join(root, 'plans')
  const file = path.join(dir, id === 'default' ? 'plan.json' : id + '.json')
  for (const entry of [root, dir, file])
    if (fs.lstatSync(entry, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error('计划路径不支持符号链接')
  return file
}
export const readPlan = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
export function managedPlan(file, root = workspace) {
  const id = path.resolve(file) === path.join(root, 'plan.json') ? 'default' : path.basename(file, '.json')
  if (path.dirname(file) !== path.join(root, 'plans') && id !== 'default') return
  if (path.resolve(file) === planFile(id, root)) return id
}
export function checkedRead(file, root = workspace, save = true) {
  const id = managedPlan(file, root)
  const p = readPlan(file)
  return id ? checkpoint(root, id, p, save) : p
}
export function createPlan({ id, title, scenario, level }, root = workspace) {
  if (typeof id !== 'string' || !id || typeof title !== 'string' || !title.trim() || title.length > 120)
    throw Error('请输入计划标识和名称')
  const file = planFile(id, root)
  const p = validate(draft(scenario, level, title.trim()))
  if (fs.existsSync(file)) throw Object.assign(Error('计划已存在'), { code: 'EEXIST' })
  checkpoint(root, id, p, false)
  ensureWorkspace(root)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(p, null, 2) + '\n', { flag: 'wx' })
  checkpoint(root, id, p)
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
export function catalog(root = workspace, cache) {
  const dir = path.join(root, 'plans')
  const ids = []
  if (fs.existsSync(path.join(root, 'plan.json'))) ids.push('default')
  if (
    fs.lstatSync(root, { throwIfNoEntry: false })?.isSymbolicLink() ||
    fs.lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()
  )
    throw Error('计划目录不支持链接')
  if (fs.existsSync(dir))
    for (const f of fs.readdirSync(dir).sort()) {
      if (f.endsWith('.json') && f !== 'default.json') ids.push(f.slice(0, -5))
    }
  const present = new Set(ids)
  if (cache) for (const key of cache.keys()) if (!present.has(key)) cache.delete(key)
  return ids.map((id) => {
    if (!cache) return snapshot(id, () => checkedRead(planFile(id, root), root))
    let stamp
    try {
      const meta = fs.statSync(planFile(id, root), { bigint: true })
      stamp = [meta.ino, meta.mtimeNs, meta.ctimeNs, meta.size].join('/')
    } catch {
      cache.delete(id)
    }
    if (stamp && cache.get(id)?.stamp === stamp) return cache.get(id).result
    const result = snapshot(id, () => checkedRead(planFile(id, root), root))
    if (stamp && !result.error) cache.set(id, { stamp, result })
    else cache.delete(id)
    return result
  })
}
