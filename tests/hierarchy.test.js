import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import { kit, change } from '../lib/engine.js'
import { register, planFile } from '../lib/names.js'
import { archivePlan, restorePlan } from '../lib/archive.js'
import { splitTask, guard, updateRelations, relations, syncParent } from '../lib/relations.js'

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk-linked-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const root = path.join(dir, '.sdkplan')
  const sample = () => JSON.parse(fs.readFileSync(path.join(kit, 'examples/fix.json')))
  register(root, 'parent', '长期计划', sample())
  const read = (id) => JSON.parse(fs.readFileSync(planFile(id, root)))
  const run = (...args) =>
    spawnSync(process.execPath, [path.join(kit, 'cli.js'), ...args, '--root', dir], { encoding: 'utf8' })
  const ok = (...args) => {
    const r = run(...args)
    assert.equal(r.status, 0, r.stderr)
    return r.stdout
  }
  return { root, read, run, ok, sample }
}
test('CLI 拆分、父任务自动开工、交付、独立验收和子计划返工', (t) => {
  const { root, read, run, ok } = fixture(t)
  const args = ['split', 'T0', '--plan', 'parent', '--child', 'child', '--title', '执行专项']
  ok(...args, '--dry-run')
  assert.equal(fs.existsSync(planFile('child', root)), false)
  ok(...args)
  ok('horizon', 'roadmap', '--plan', 'parent')
  const state = relations(root)
  assert.throws(
    () =>
      updateRelations(
        root,
        { id: 'parent', parent: '', depends: ['child'], revision: state.revision },
        new Set(['parent', 'child']),
      ),
    /循环/,
  )
  assert.equal(read('child').tasks[1].acceptance, read('parent').tasks[0].acceptance)
  assert.throws(() => splitTask(root, { parent: 'parent', task: 'T0', id: 'dup' }), /已展开/)
  assert.deepEqual(JSON.parse(ok('next', '--plan', 'parent')), [])
  const update = (id, status, ...rest) => ok('update', id, status, '--plan', 'child', ...rest)
  for (const id of ['T0', 'T1']) {
    update(id, 'Ready')
    update(id, 'In Progress')
    assert.equal(read('parent').tasks[0].status, 'In Progress')
    assert.throws(() => guard(root, 'parent', 'T0', 'Completed'), /子计划/)
    update(id, 'Completed')
    update(id, 'Verified', '--evidence', '模拟专项验证通过 ' + id)
  }
  assert.equal(read('parent').tasks[0].status, 'Completed')
  assert.deepEqual(read('parent').tasks[0].evidence, [])
  restorePlan(root, 'child', '模拟返工')
  assert.equal(read('parent').tasks[0].status, 'In Progress')
  const lock = planFile('parent', root) + '.lock'
  fs.writeFileSync(lock, '')
  assert.match(archivePlan(root, 'child', false, true).warning, /sync/)
  fs.unlinkSync(lock)
  assert.equal(syncParent(root, 'child', true).to, 'Completed')
  assert.equal(read('parent').tasks[0].status, 'In Progress')
  ok('sync', '--plan', 'child')
  assert.equal(read('parent').tasks[0].status, 'Completed')
  assert.equal(syncParent(root, 'child'), undefined)
  ok('update', 'T0', 'Verified', '--plan', 'parent', '--evidence', '模拟整体验收通过')
  assert.notEqual(run('restore', '--plan', 'child', '--reason', '复查').status, 0)
})
test('前置计划未验收拦截命令，取消子计划阻塞父任务', (t) => {
  const { root, read, run, ok, sample } = fixture(t)
  register(root, 'pre', '前置计划', sample())
  updateRelations(
    root,
    { id: 'parent', revision: 0, parent: '', depends: ['pre'], horizon: 'roadmap' },
    new Set(['parent', 'pre']),
  )
  assert.match(run('update', 'T0', 'In Progress', '--plan', 'parent').stderr, /前置/)
  assert.deepEqual(JSON.parse(ok('status', '--plan', 'parent')).links.waiting, ['pre'])
  splitTask(root, { parent: 'parent', task: 'T0', id: 'child', title: '临时子计划' })
  assert.throws(() => guard(root, 'child', 'T0', 'Ready'), /前置/)
  const c = read('child')
  for (const id of ['T1', 'T0']) change(c, id, 'Cancelled', { reason: '模拟取消' })
  fs.writeFileSync(planFile('child', root), JSON.stringify(c))
  archivePlan(root, 'child')
  assert.equal(read('parent').tasks[0].status, 'Blocked')
  assert.equal(relations(root).rows[0].horizon, 'roadmap')
})
