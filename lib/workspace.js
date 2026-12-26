import fs from 'node:fs'
import path from 'node:path'
import { draft, kit, report, validate } from './engine.js'

export const workspace = path.join(kit, 'workspace')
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
export function createPlan({ id, title, scenario, level }, root = workspace) {
  if (typeof id !== 'string' || !id || typeof title !== 'string' || !title.trim() || title.length > 120)
    throw Error('请输入计划标识和名称')
  const file = planFile(id, root)
  const p = validate(draft(scenario, level, title.trim()))
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(p, null, 2) + '\n', { flag: 'wx' })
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
export function catalog(root = workspace) {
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
  return ids.map((id) => snapshot(id, () => readPlan(planFile(id, root))))
}
