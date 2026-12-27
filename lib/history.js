import { privateDir } from './storage.js'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { validate } from './engine.js'

// Only managed workspace plans participate. External files stay portable.
export function checkpoint(root, id, p, save = true) {
  validate(p)
  const dir = path.join(root, '.history'),
    file = path.join(dir, id + '.json')
  for (const f of [dir, file, file + '.previous'])
    if (fs.lstatSync(f, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error('历史记录不支持链接')
  const raw = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
  const current = JSON.stringify(p)
  if (raw === current) return p
  if (raw) {
    const before = JSON.parse(raw)
    if (before.numbering?.some((slot, i) => p.numbering?.[i] !== slot))
      throw Error('已分配的编号只能追加，请保留原有编号记录')
    for (const key of ['tasks', 'requirements', 'inventory']) {
      const ids = new Set(p[key].map((x) => x.id))
      const missing = before[key].filter((x) => !ids.has(x.id))
      if (missing.length)
        throw Error(
          '不能移除已登记项 ' +
            missing.map((x) => x.id).join('、') +
            '。请从 .sdkplan/.history/' +
            id +
            '.json 恢复，任务用取消或暂缓保留',
        )
    }
    if (!isDeepStrictEqual(before.history, p.history.slice(0, before.history.length)))
      throw Error('变更历史只允许追加，请恢复已有记录')
    const tasks = new Map(before.tasks.map((t) => [t.id, t]))
    for (const t of p.tasks) {
      const prev = tasks.get(t.id)
      if (!prev) continue
      if (prev.actualStart && prev.estimateMinutes != null && prev.estimateMinutes !== t.estimateMinutes)
        throw Error(t.id + ' 已开工任务需保留原估算')
      if (
        t.status === 'Verified' &&
        (prev.status !== 'Verified' ||
          !isDeepStrictEqual(prev.tests, t.tests) ||
          prev.acceptance !== t.acceptance ||
          prev.title !== t.title ||
          prev.parentTask !== t.parentTask ||
          !isDeepStrictEqual(prev.depends, t.depends) ||
          !isDeepStrictEqual(prev.requirements, t.requirements)) &&
        prev.evidence.includes(t.evidence.at(-1))
      )
        throw Error(t.id + ' 任务变化后需要新的验收证据')
    }
  }
  if (save) {
    privateDir(root, '.history')
    const tmp = file + '.' + randomUUID() + '.tmp'
    try {
      fs.writeFileSync(tmp, current, { flag: 'wx', mode: 0o600 })
      if (raw !== null) fs.copyFileSync(file, file + '.previous')
      fs.renameSync(tmp, file)
    } finally {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
    }
  }
  return p
}
