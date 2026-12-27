import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { ordinary, workspace } from './storage.js'
import { planFile, checkId, locked, readArchive, saveIndex } from './names.js'
import { report } from './engine.js'
import { checkpoint } from './history.js'
import { archiveGuard, syncParent } from './relations.js'

export function lifecycle(plan, metrics) {
  if (plan.history.at(-1)?.impact === '重新激活计划') return '已激活'
  if (metrics.passed) return '已完成'
  if (plan.tasks.every((t) => t.status === 'Cancelled')) return '已取消'
  if (plan.tasks.some((t) => t.status === 'In Progress')) return '执行中'
  if (metrics.blocked) return '已阻塞'
  if (metrics.completed === metrics.total) return '待验收'
  if (plan.tasks.every((t) => t.status === 'Backlog')) return '草案'
  if (plan.tasks.every((t) => ['Cancelled', 'Deferred', 'Verified'].includes(t.status))) return '待复核'
  return '进行中'
}
export const terminal = (state) => state === '已完成' || state === '已取消'
export function summary(id, file, plan, metrics) {
  const phases = new Map(plan.phases.map((x) => [x.id, x.title]))
  const samples = []
  for (const t of plan.tasks) {
    const x = metrics.timing.byId[t.id]
    if (t.status === 'Verified' && !x.timingNote && x.activeSeconds && x.estimateSeconds)
      samples.push([phases.get(t.phase), x.activeSeconds / x.estimateSeconds, x.activeSeconds])
  }
  return {
    id,
    file,
    title: plan.title,
    state: lifecycle(plan, metrics),
    scenario: plan.scenario,
    level: plan.level,
    total: metrics.total,
    verified: metrics.verified,
    blocked: metrics.blocked,
    samples,
  }
}
export function historyList(root = workspace) {
  return [...readArchive(root)]
    .map(([id, { samples, digest, ...entry }]) => ({ ...entry, id }))
    .sort((a, b) => b.archivedAt.localeCompare(a.archivedAt))
}
const digest = (p) => createHash('sha256').update(JSON.stringify(p)).digest('hex')
function load(file) {
  if (!ordinary(file)?.isFile()) throw Error('找不到计划文件')
  const bytes = fs.readFileSync(file)
  return { bytes, plan: JSON.parse(bytes.toString().replace(/^\uFEFF/, '')) }
}
export function historyItem(root, id) {
  checkId(id)
  const entry = readArchive(root).get(id)
  if (!entry) throw Error('找不到该历史计划')
  const { plan } = load(path.join(root, entry.file))
  if (digest(plan) !== entry.digest) throw Error('归档文件已变化，请核对原件')
  return { id, file: entry.file, archivedAt: entry.archivedAt, state: entry.state, plan, metrics: report(plan) }
}
function targetName(root, source, records) {
  const stem = path.basename(source, '.json')
  const used = new Set([...records.values()].map((item) => item.file))
  for (let i = 1; i < 10000; i++) {
    const file = 'archive/' + stem + (i === 1 ? '' : '-' + i) + '.json'
    if (file !== 'archive/归档索引.json' && !used.has(file) && !ordinary(path.join(root, file))) return file
  }
  throw Error('归档文件重名过多')
}
// Acquire the same index and file locks as rename/update. Commit the new copy
// and index before removing the verified original, and roll back on failure.
function transfer(root, id, { dry = false, restore = false, reason, manual = false } = {}) {
  checkId(id)
  const dir = path.join(root, 'archive'),
    index = path.join(dir, '归档索引.json')
  ordinary(root)
  return locked(path.join(root, '计划索引.json'), dry, () => {
    const records = readArchive(root)
    const active = planFile(id, root)
    const old = records.get(id)
    if (restore && !old) throw Error('计划尚未归档')
    if (!restore && old) throw Error('该计划已归档')
    const source = restore ? path.join(root, old.file) : active
    return locked(source, dry, () => {
      const { bytes, plan } = load(source)
      if (restore && digest(plan) !== old.digest) throw Error('归档文件已变化，请核对原件')
      checkpoint(root, id, plan, false)
      const metrics = report(plan)
      archiveGuard(
        root,
        id,
        restore,
        plan.tasks.every((t) => t.status === 'Cancelled'),
      )
      const next = new Map(records)
      let target,
        output = bytes
      if (restore) {
        if (typeof reason !== 'string' || !reason.trim() || reason.length > 500)
          throw Error('请填写重新激活原因（最多 500 字）')
        target = active
        plan.history.push({ at: new Date().toISOString(), impact: '重新激活计划', reason: reason.trim() })
        checkpoint(root, id, plan, false)
        output = Buffer.from(JSON.stringify(plan, null, 2) + '\n')
        next.delete(id)
      } else {
        const file = targetName(root, active, records)
        const entry = summary(id, file, plan, metrics)
        if (manual && entry.state === '已激活') {
          if (metrics.passed) entry.state = '已完成'
          else if (plan.tasks.every((t) => t.status === 'Cancelled')) entry.state = '已取消'
        }
        if (!terminal(entry.state)) throw Error('仅整体验收通过或全部任务已取消的计划可以归档')
        target = path.join(root, file)
        next.set(id, { ...entry, archivedAt: new Date().toISOString(), digest: digest(plan) })
      }
      if (ordinary(target) || ordinary(target + '.lock')) throw Error('目标路径或写锁已存在，未覆盖')
      const result = {
        id,
        from: path.relative(root, source).split(path.sep).join('/'),
        file: path.relative(root, target).split(path.sep).join('/'),
        preview: dry,
      }
      if (dry) return result
      fs.mkdirSync(path.dirname(target), { recursive: true })
      return locked(target, false, () => {
        fs.writeFileSync(target, output, { flag: 'wx', mode: fs.statSync(source).mode })
        let saved = false
        try {
          if (!fs.readFileSync(target).equals(output)) throw Error('归档写入校验失败')
          saveIndex(index, next)
          saved = true
          if (!fs.readFileSync(source).equals(bytes)) throw Error('原件已变化，请重新校验')
          fs.unlinkSync(source)
        } catch (e) {
          if (saved) saveIndex(index, records)
          if (fs.readFileSync(target).equals(output)) fs.unlinkSync(target)
          throw e
        }
        checkpoint(root, id, plan)
        return result
      })
    })
  })
}
function transferLinked(root, id, options) {
  const result = transfer(root, id, options)
  if (!options.dry) {
    try {
      const linked = syncParent(root, id)
      if (linked) result.linked = linked
    } catch (error) {
      result.warning = '原操作已保存，父任务未同步。请运行 sync --plan ' + id + ' 重试。' + error.message
    }
  }
  return result
}
export const archivePlan = (root, id, dry = false, manual = false) => transferLinked(root, id, { dry, manual })
export const restorePlan = (root, id, reason, dry = false) => transferLinked(root, id, { dry, restore: true, reason })
