import fs from 'node:fs'
import path from 'node:path'
import { kit } from './engine.js'
export const projectRoot = path.dirname(kit)
export const workspace = path.join(projectRoot, '.sdkplan')
export const legacy = path.join(kit, 'workspace')
export function ordinary(target) {
  const stat = fs.lstatSync(target, { throwIfNoEntry: false })
  if (stat?.isSymbolicLink()) throw Error('拒绝通过链接读写工作区：' + target)
  return stat
}
export function ensureWorkspace(dir) {
  ordinary(dir)
  fs.mkdirSync(dir, { recursive: true })
  const ignore = path.join(dir, '.gitignore')
  if (!ordinary(ignore)) {
    const rules = ['# SDKPLAN local state', '/.history/', '/backups/', '*.lock', '*.tmp', ''].join('\n')
    try {
      fs.writeFileSync(ignore, rules, { flag: 'wx' })
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
    }
  }
}
export function privateDir(dir, name) {
  ensureWorkspace(dir)
  const target = path.join(dir, name)
  ordinary(target)
  fs.mkdirSync(target, { recursive: true })
  const ignore = path.join(target, '.gitignore')
  if (!ordinary(ignore)) {
    try {
      fs.writeFileSync(ignore, '*\n', { flag: 'wx' })
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
    }
  }
  return target
}
export function hasLegacy(dir = legacy) {
  if (!ordinary(dir)) return false
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .some((item) => !item.isDirectory() || hasLegacy(path.join(dir, item.name)))
}
