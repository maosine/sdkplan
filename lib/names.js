import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { workspace, ordinary, ensureWorkspace } from './storage.js'
import { checkpoint } from './history.js'

const indexName = '计划索引.json'
export function checkId(id) {
  if (
    typeof id !== 'string' ||
    !/^[a-z0-9\u4e00-\u9fff][a-z0-9\u4e00-\u9fff_-]{0,63}$/.test(id) ||
    /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(id)
  )
    throw Error('计划标识请用中文、小写字母或数字开头，可含短横线或下划线，最长 64 字')
}
function checkName(name) {
  if (
    typeof name !== 'string' ||
    !/^(?=.*[\u4e00-\u9fff])[\u4e00-\u9fff0-9_-]{1,64}$/.test(name) ||
    name + '.json' === indexName
  )
    throw Object.assign(
      Error('请指定中文文件名，可含数字、短横线或下划线，最多 64 字，无需扩展名，保留名为“计划索引”'),
      { code: 'ENAME' },
    )
}
function fromTitle(title) {
  return title
    .split('·')
    .at(-1)
    .replace(/[^\u4e00-\u9fff0-9]/g, '')
    .slice(0, 64)
}
export function readArchive(root = workspace) {
  ordinary(root)
  const dir = path.join(root, 'archive')
  ordinary(dir)
  const file = path.join(dir, '归档索引.json')
  if (!ordinary(file)) return new Map()
  const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('归档索引格式错误')
  const records = new Map(Object.entries(data))
  const files = new Set()
  for (const [id, item] of records) {
    checkId(id)
    if (
      !item ||
      typeof item.file !== 'string' ||
      !/^archive\/[a-z0-9\u4e00-\u9fff_-]{1,80}\.json$/.test(item.file) ||
      item.file === 'archive/归档索引.json' ||
      files.has(item.file) ||
      !['已完成', '已取消'].includes(item.state) ||
      typeof item.title !== 'string' ||
      typeof item.archivedAt !== 'string' ||
      !Array.isArray(item.samples) ||
      !item.samples.every((x) => Array.isArray(x) && typeof x[0] === 'string' && Number.isFinite(x[1]) && x[1] > 0)
    )
      throw Error('归档索引条目无效 ' + id)
    files.add(item.file)
  }
  return records
}
export function readIndex(root) {
  ordinary(root)
  const file = path.join(root, indexName)
  if (!ordinary(file)) return new Map()
  const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('计划索引格式错误')
  const names = new Map(Object.entries(data))
  const used = new Set()
  for (const [id, name] of names) {
    checkId(id)
    checkName(name)
    if (id === 'default') continue
    if (used.has(name)) throw Error('计划索引中存在重复文件名')
    used.add(name)
  }
  return names
}
function location(root, id, stem) {
  const dir = id === 'default' ? root : path.join(root, 'plans')
  const file = path.join(dir, stem + '.json')
  ordinary(dir)
  ordinary(file)
  return file
}
export function planFile(id = 'default', root = workspace, names = readIndex(root)) {
  checkId(id)
  if (!names.has(id) && id !== 'default' && [...names].some(([key, value]) => key !== 'default' && value === id))
    throw Error('文件名已关联其他标识，请运行 plans 查看计划标识')
  return location(root, id, names.get(id) ?? (id === 'default' ? 'plan' : id))
}
export function managedPlan(file, root = workspace) {
  file = path.resolve(file)
  const dir = path.dirname(file)
  if (dir !== root && dir !== path.join(root, 'plans')) return
  const names = readIndex(root)
  if (dir === root) return file === planFile('default', root, names) ? 'default' : undefined
  const stem = path.basename(file, '.json')
  const id = [...names].find(([key, value]) => key !== 'default' && value === stem)?.[0] ?? stem
  if (id !== 'default' && file === planFile(id, root, names)) return id
}
export function saveIndex(file, names) {
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(names), null, 2) + '\n', { flag: 'wx' })
    fs.renameSync(tmp, file)
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
  }
}
export function locked(file, dry, fn) {
  const lock = file + '.lock'
  if (ordinary(lock)) throw Error('检测到写锁，请稍后重试')
  if (dry) return fn()
  const fd = fs.openSync(lock, 'wx')
  try {
    return fn()
  } finally {
    fs.closeSync(fd)
    fs.unlinkSync(lock)
  }
}
// Keep CLI identifiers and history stable across changes to human-readable filenames.
export function register(root, id, name, plan, dry = false, afterRegister) {
  checkId(id)
  if (name === undefined && plan) name = fromTitle(plan.title)
  checkName(name)
  const index = path.join(root, indexName)
  ordinary(root)
  if (!dry) ensureWorkspace(root)
  return locked(index, dry, () => {
    const names = readIndex(root)
    if (readArchive(root).has(id)) throw Object.assign(Error('该标识已归档，请重新激活或使用新标识'), { code: 'ENAME' })
    const source = planFile(id, root, names)
    const file = location(root, id, name)
    if (plan && (names.has(id) || fs.existsSync(source)))
      throw Object.assign(Error('计划标识已使用，请换一个'), { code: 'EEXIST' })
    if (!plan && !fs.existsSync(source)) throw Error('找不到要改名的计划')
    if (
      source !== file &&
      (fs.existsSync(file) ||
        (id !== 'default' && [...names].some(([key, value]) => key !== 'default' && value === name)))
    )
      throw Object.assign(Error('中文文件名已使用，请换一个'), { code: 'ENAME' })
    if (!dry) fs.mkdirSync(path.dirname(file), { recursive: true })
    return locked(source, dry, () => {
      if (source !== file && ordinary(file + '.lock')) throw Error('目标计划存在写锁')
      if (plan) plan = { ...plan, createdAt: plan.createdAt ?? new Date().toISOString() }
      const bytes = plan ? Buffer.from(JSON.stringify(plan, null, 2) + '\n') : fs.readFileSync(source)
      const p = plan ?? JSON.parse(bytes.toString().replace(/^\uFEFF/, ''))
      checkpoint(root, id, p, false)
      if (dry) return file
      const removeSource = !plan && source !== file
      const created = Boolean(plan) || removeSource
      if (created) fs.writeFileSync(file, bytes, { flag: 'wx', mode: plan ? 0o666 : fs.statSync(source).mode })
      try {
        if (removeSource && !fs.readFileSync(source).equals(bytes)) throw Error('原计划已修改，请重试')
        saveIndex(index, new Map(names).set(id, name))
        if (afterRegister) {
          try {
            afterRegister()
          } catch (error) {
            saveIndex(index, names)
            throw error
          }
        }
      } catch (e) {
        if (created && fs.readFileSync(file).equals(bytes)) fs.unlinkSync(file)
        throw e
      }
      if (removeSource) {
        try {
          if (!fs.readFileSync(source).equals(bytes)) throw Error('原计划已修改，请重试')
          fs.unlinkSync(source)
        } catch (e) {
          saveIndex(index, names)
          if (fs.readFileSync(file).equals(bytes)) fs.unlinkSync(file)
          throw e
        }
      }
      if (plan) checkpoint(root, id, p)
      return file
    })
  })
}
