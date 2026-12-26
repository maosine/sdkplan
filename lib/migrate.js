import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { ordinary, privateDir, hasLegacy } from './storage.js'
import { planFile, readPlan } from './workspace.js'
import { checkpoint } from './history.js'
function list(root, relative = '') {
  const entries = []
  for (const name of fs.readdirSync(path.join(root, relative)).sort()) {
    const rel = path.join(relative, name),
      file = path.join(root, rel)
    const stat = ordinary(file)
    if (stat.isDirectory()) entries.push(...list(root, rel))
    else if (!stat.isFile() || /\.(lock|tmp)$/i.test(name)) throw Error('检测到写锁、临时文件或特殊文件：' + rel)
    else entries.push(rel)
  }
  return entries
}
function classify(rel) {
  if (rel === 'plan.json') return 'default'
  if (rel.startsWith('plans' + path.sep) && rel.endsWith('.json')) {
    const id = rel.slice(6, -5)
    if (!id || id === 'default') throw Error('计划标识无效：' + rel)
    return id
  }
}
function inspect(source, target, rel) {
  const from = path.join(source, rel),
    to = path.join(target, rel)
  const id = classify(rel)
  if (id) {
    if (planFile(id, target) !== to) throw Error('计划路径无效：' + rel)
    const plan = readPlan(from)
    checkpoint(source, id, plan, false)
    checkpoint(target, id, plan, false)
  }
  const [folder, name, ...extra] = rel.split(path.sep)
  const ancillary = ['.history', 'backups'].includes(folder) && name && name !== '.gitignore' && !extra.length
  if (!id && !ancillary) return
  ordinary(path.dirname(to))
  const exists = ordinary(to)
  if (exists && (!exists.isFile() || !fs.readFileSync(to).equals(fs.readFileSync(from))))
    throw Error('目标内容冲突，未覆盖：' + rel)
  return { from, to, id, rel, exists: Boolean(exists) }
}
// Windows can hold a directory open even when all of its files can be renamed.
function archiveOriginals(source, archive, files) {
  try {
    fs.renameSync(source, archive)
    return
  } catch (err) {
    if (!['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err
  }
  const src = fs.realpathSync(source)
  const parent = fs.realpathSync(path.dirname(archive))
  const dst = path.join(parent, path.basename(archive))
  if (src !== path.resolve(source) || parent !== path.resolve(path.dirname(archive)))
    throw Error('归档路径已变化，请复核目录')
  fs.mkdirSync(dst)
  const moved = []
  try {
    for (const rel of files) {
      const from = path.resolve(src, rel),
        to = path.resolve(dst, rel)
      if (!from.startsWith(src + path.sep) || !to.startsWith(dst + path.sep) || fs.realpathSync(from) !== from)
        throw Error('文件路径已变化')
      fs.mkdirSync(path.dirname(to), { recursive: true })
      fs.renameSync(from, to)
      moved.push(rel)
    }
    if (list(source).length) throw Error('旧目录出现新文件，请暂停写入后重试')
  } catch (e) {
    for (const rel of moved.reverse()) {
      const original = path.join(src, rel)
      if (!fs.existsSync(original)) fs.renameSync(path.join(dst, rel), original)
    }
    throw Error('归档失败，请检查目录占用和归档 ' + dst + '：' + e.message)
  }
  const dirs = new Set()
  for (const rel of files) {
    let dir = path.dirname(path.join(src, rel))
    while (dir.startsWith(src + path.sep)) {
      dirs.add(dir)
      dir = path.dirname(dir)
    }
  }
  for (const dir of [...dirs].sort((a, b) => b.length - a.length).concat(src)) {
    try {
      fs.rmdirSync(dir)
    } catch {
      /* Keep locked or non-empty directories. */
    }
  }
}
export function migrate(source, target, dry = false) {
  if (!hasLegacy(source)) return { message: '没有需要迁移的旧工作区', target }
  ordinary(target)
  const relative = path.relative(source, target)
  if (!relative || (!relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)))
    throw Error('工作区目录不能重叠')
  const files = list(source)
  const actions = files.map((rel) => inspect(source, target, rel)).filter(Boolean)
  const summary = {
    source,
    target,
    plans: actions.filter((x) => x.id).map((x) => x.id),
    copy: actions.filter((x) => !x.exists).length,
    archiveOnly: files.length - actions.length,
  }
  if (dry) return { ...summary, preview: true }
  const backups = privateDir(target, 'backups')
  privateDir(target, '.history')
  const archive = path.join(backups, 'legacy-' + randomUUID())
  for (const item of actions) {
    if (item.exists) continue
    fs.mkdirSync(path.dirname(item.to), { recursive: true })
    fs.copyFileSync(item.from, item.to, fs.constants.COPYFILE_EXCL)
  }
  if (JSON.stringify(list(source)) !== JSON.stringify(files)) throw Error('迁移期间源目录变化，请关闭写入进程并重试')
  for (const item of actions) {
    if (!fs.readFileSync(item.to).equals(fs.readFileSync(item.from))) throw Error('复制校验失败：' + item.rel)
  }
  // Only archive the original after every active file has been compared byte for byte.
  archiveOriginals(source, archive, files)
  return { ...summary, archive }
}
