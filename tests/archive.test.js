import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import assert from 'node:assert/strict'
import { change, kit, draft } from '../lib/engine.js'
import { register } from '../lib/names.js'
import { archivePlan, historyList, historyItem, restorePlan } from '../lib/archive.js'
import { catalog, listActive, calibrate } from '../lib/workspace.js'
function fixture(t) {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk-archive-'))
  t.after(() => fs.rmSync(project, { recursive: true, force: true }))
  const root = path.join(project, '.sdkplan')
  const run = (...argv) =>
    spawnSync(process.execPath, [path.join(kit, 'cli.js'), ...argv, '--root', project], { encoding: 'utf8' })
  const ok = (...args) => {
    const r = run(...args)
    assert.equal(r.status, 0, r.stderr)
    return r.stdout
  }
  return { root, run, ok }
}
function sample() {
  const p = JSON.parse(fs.readFileSync(path.join(kit, 'examples/fix.json')))
  change(p, 'T0', 'In Progress')
  change(p, 'T0', 'Completed')
  return p
}
function passed() {
  const p = sample()
  change(p, 'T0', 'Verified', { evidence: '回归测试记录通过' })
  return p
}
test('CLI 终验自动归档，预演无写入，历史只读，激活后保留验收与返工记录', (t) => {
  const { root, ok, run } = fixture(t)
  const file = register(root, 'fix', '缺陷修复', sample())
  const args = ['update', 'T0', 'Verified', '--evidence', '回归测试记录通过', '--plan', 'fix']
  ok(...args, '--dry-run')
  assert.equal(historyList(root).length, 0)
  assert.ok(fs.existsSync(file))
  ok(...args)
  const dest = path.join(root, 'archive', '缺陷修复.json')
  assert.ok(!fs.existsSync(file) && fs.existsSync(dest))
  assert.deepEqual(JSON.parse(ok('plans')), [])
  assert.equal(JSON.parse(ok('plans', '--history'))[0].state, '已完成')
  assert.equal(JSON.parse(ok('history', '--plan', 'fix')).plan.tasks[0].status, 'Verified')
  assert.equal(JSON.parse(ok('status', '--plan', 'fix')).passed, true)
  for (const flag of [
    ['--plan', 'fix'],
    ['--file', dest],
  ])
    assert.notEqual(run('update', 'T0', 'In Progress', ...flag).status, 0)
  assert.throws(() => register(root, 'fix', '另一个计划', sample()))
  const restore = ['restore', '--plan', 'fix', '--reason', '新问题']
  ok(...restore, '--dry-run')
  assert.ok(fs.existsSync(dest))
  ok(...restore)
  assert.equal(JSON.parse(ok('plans'))[0].state, '已激活')
  ok('update', 'T0', 'In Progress', '--plan', 'fix', '--reason', '返工')
  assert.equal(JSON.parse(fs.readFileSync(file)).tasks[0].status, 'In Progress')
  assert.equal(historyList(root).length, 0)
})
test('整体验收门槛、取消、临时锁与目标冲突', (t) => {
  const { root } = fixture(t)
  const p = passed()
  p.inventory.push({ id: 'I9', state: '未知', title: '待确认' })
  register(root, 'open', '待复核', p)
  assert.throws(() => archivePlan(root, 'open'), /整体验收/)
  const cancelled = draft('fix')
  change(cancelled, 'T0', 'Cancelled', { reason: '需求取消' })
  const source = register(root, 'default', '取消计划', cancelled)
  const raw = fs.readFileSync(source)
  const dry = archivePlan(root, 'default', true)
  assert.equal(dry.file, 'archive/取消计划.json')
  assert.ok(!fs.existsSync(path.join(root, 'archive')))
  fs.writeFileSync(source + '.lock', '')
  assert.throws(() => archivePlan(root, 'default'), /写锁/)
  fs.unlinkSync(source + '.lock')
  const rows = listActive(root)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].id, 'open')
  assert.equal(historyList(root)[0].state, '已取消')
  assert.deepEqual(fs.readFileSync(path.join(root, dry.file)), raw)
  fs.writeFileSync(source, '保留')
  assert.throws(() => restorePlan(root, 'default', '复查'), /未覆盖/)
  assert.equal(fs.readFileSync(source, 'utf8'), '保留')
  assert.throws(() => historyItem(root, '../file'))
})
test('CLI 自动估时预演不落盘，采用后保留来源', (t) => {
  const { ok, root } = fixture(t)
  ok('plan', 'feature', 'L1', '--title', '校准测试')
  ok('estimate', 'T0', '40')
  const preview = JSON.parse(ok('estimate', 'T0', 'auto', '--dry-run'))
  assert.equal(preview.plan.tasks[0].estimateMinutes, 3)
  assert.equal(catalog(root)[0].plan.tasks[0].estimateMinutes, 40)
  ok('estimate', 'T0', 'auto')
  const task = catalog(root)[0].plan.tasks[0]
  assert.equal(task.estimateMinutes, 3)
  assert.equal(task.estimateSource, 'template')
})
test('轻量列表和估时校准不重新读取历史正文或未变更的当前计划', (t) => {
  const { root } = fixture(t)
  const current = register(root, 'next', '待验收', sample())
  for (let i = 0; i < 3; i++) {
    const p = passed()
    p.tasks[0].estimateMinutes = 10
    p.history[0].at = '2025-01-01T00:00:00Z'
    p.history[1].at = '2025-01-01T00:15:00Z'
    register(root, 'old' + i, '历史计划' + i, p)
  }
  assert.equal(listActive(root).length, 1)
  assert.equal(historyList(root).length, 3)
  const read = fs.readFileSync
  const reads = []
  t.mock.method(fs, 'readFileSync', (f, ...args) => {
    reads.push(String(f))
    return read(f, ...args)
  })
  assert.equal(listActive(root)[0].id, 'next')
  const q = calibrate(draft('fix'), root)
  assert.equal(q.tasks[0].estimateSource, 'history')
  assert.equal(q.tasks[0].estimateMinutes, 15)
  assert.ok(!reads.includes(current))
  assert.ok(!reads.some((f) => f.includes('历史计划')))
  fs.writeFileSync(current, '{')
  assert.ok(listActive(root)[0].error)
  assert.equal(catalog(root).length, 1)
})
test('索引写入失败不丢原件，不覆盖同名归档，篡改文件拒绝恢复', (t) => {
  const { root } = fixture(t)
  const file = register(root, 'original', '原件', passed())
  const rename = fs.renameSync
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to.endsWith('归档索引.json')) throw Error('只读')
    return rename(from, to)
  })
  assert.throws(() => archivePlan(root, 'original'), /只读/)
  t.mock.restoreAll()
  assert.ok(fs.existsSync(file))
  const occupied = path.join(root, 'archive', '原件.json')
  assert.ok(!fs.existsSync(occupied))
  fs.writeFileSync(occupied, '保留')
  const result = archivePlan(root, 'original')
  assert.notEqual(result.file, 'archive/原件.json')
  assert.equal(fs.readFileSync(occupied, 'utf8'), '保留')
  fs.writeFileSync(path.join(root, result.file), JSON.stringify(draft()))
  assert.throws(() => restorePlan(root, 'original', '恢复'), /已变化/)
  assert.ok(!fs.existsSync(file))
})
