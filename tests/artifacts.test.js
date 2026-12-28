import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { kit, validate } from '../lib/engine.js'
import { artifactIndex } from '../lib/artifacts.js'
import { artifactReport } from '../lib/artifact-files.js'

const name = 'docs/接口 约定.md'
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plan files-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  fs.mkdirSync(path.join(root, 'docs'))
  fs.writeFileSync(path.join(root, name), 'private test contents')
  function run(...args) {
    return spawnSync(process.execPath, [path.join(kit, 'cli.js'), ...args, '--root', root, '--plan', 'sample'], {
      encoding: 'utf8',
    })
  }
  function ok(...args) {
    const r = run(...args)
    assert.equal(r.status, 0, r.stderr)
    assert.doesNotMatch(r.stdout, /private test contents/)
    return r.stdout.trim()
  }
  ok('plan', '--example', 'feature', '--title', '临时计划')
  return { root, run, ok, json: (...args) => JSON.parse(ok(...args)) }
}
test('既有任务补录，层级编号，交接，缺件提示和撤销登记', (t) => {
  const { root, run, json, ok } = fixture(t)
  assert.equal(json('next')[0].inputs, undefined)
  assert.match(run('artifact', 'T0', name).stderr, /reason/)
  const args = ['artifact', 'P01-T01', name, '--description', '校对字段', '--reason', '补录原件']
  const preview = json(...args, '--dry-run')
  assert.deepEqual(json('artifacts'), [])
  ok(...args)
  const first = JSON.parse(fs.readFileSync(preview.file))
  ok(...args)
  const saved = JSON.parse(fs.readFileSync(preview.file))
  assert.deepEqual(saved, first)
  assert.equal(saved.history.length, 1)
  assert.equal(saved.history[0].impact, preview.plan.history[0].impact)
  const file = { path: name, description: '校对字段', state: 'present' }
  assert.deepEqual(json('artifacts')[0].outputs, [file])
  const inputs = [{ ...file, from: 'T0' }]
  assert.deepEqual(json('artifacts', 'T1').inputs, inputs)
  assert.deepEqual(json('next')[0].inputs, inputs)
  assert.deepEqual(json('status').next[0].inputs, inputs)
  assert.match(run('artifact', 'T0', name, '--remove').stderr, /reason/)
  fs.renameSync(path.join(root, name), path.join(root, 'new.md'))
  assert.equal(json('next')[0].inputs[0].state, 'missing')
  ok('artifact', 'T0', name, '--remove', '--reason', '文件移动')
  assert.deepEqual(json('artifacts'), [])
  assert.ok(fs.existsSync(path.join(root, 'new.md')))
})
test('进行中登记与用途修订，验收仍需证据，归档仅可查询', (t) => {
  const { run, json, ok } = fixture(t)
  assert.notEqual(run('artifact', 'T1', name).status, 0)
  ok('update', 'T1', 'In Progress')
  ok('artifact', 'T1', name)
  ok('artifact', 'T1', name, '--description', '接口', '--reason', '补用途')
  assert.equal(json('next')[0].outputs[0].description, '接口')
  ok('update', 'T1', 'Completed')
  assert.match(run('update', 'T1', 'Verified').stderr, /证据/)
  ok('update', 'T1', 'Verified', '--evidence', '模拟复核通过')
  assert.equal(json('artifacts', 'T1').outputs[0].path, name)
  assert.match(run('artifact', 'T1', name, '--remove', '--reason', '模拟').stderr, /只读/)
})
test('拒绝越界、链接、特殊配置，保留写锁及旧数据', (t) => {
  const { root, run, json } = fixture(t)
  const probe = ['artifact', 'T0', name, '--reason', '补录']
  const { file, plan } = json(...probe, '--dry-run')
  const before = fs.readFileSync(file, 'utf8')
  const link = path.join(root, 'shortcut')
  fs.symlinkSync(path.join(root, 'docs'), link, 'junction')
  for (const bad of ['docs', 'shortcut/接口 约定.md', 'missing.md', '../a', '/tmp/a', 'C:\\a', '.env', '.sdkplan/a']) {
    assert.notEqual(run('artifact', 'T0', bad, '--reason', '补录').status, 0)
  }
  fs.writeFileSync(file + '.lock', 'busy')
  assert.notEqual(run(...probe).status, 0)
  assert.equal(fs.readFileSync(file, 'utf8'), before)
  const outputs = plan.tasks[0].artifacts
  outputs.push({ path: name })
  assert.throws(() => validate(plan), /重复/)
  outputs[1].path = 'a/../../b'
  assert.throws(() => validate(plan), /相对/)
  outputs.pop()
  const current = path.join(root, 'docs')
  fs.renameSync(current, path.join(root, 'moved'))
  fs.symlinkSync(path.join(root, 'moved'), current, 'junction')
  assert.equal(artifactReport(plan.tasks, root).list()[0].outputs[0].state, 'unsafe')
})
test('复用验收依赖图，含子任务与多级前置，汇合去重且隔离返工及无关任务', () => {
  const task = (id, depends = []) => ({ id, depends, status: 'Verified', artifacts: [{ path: id }] })
  const tasks = [task('A'), task('B', ['A']), task('C', ['A']), task('D', ['B', 'C']), task('E'), task('F')]
  tasks[4].parentTask = 'B'
  const sources = () => artifactIndex(tasks)('D').map((x) => x.from)
  assert.deepEqual(sources(), ['B', 'C', 'A', 'E'])
  tasks[1].status = 'In Progress'
  assert.deepEqual(sources(), ['C', 'A'])
  tasks[2].status = 'Cancelled'
  assert.deepEqual(sources(), [])
})

test('工作台交付物展示路径和用途，文本不作为 HTML 解析', async () => {
  const { projectView } = await import('../dashboard/project.js')
  const { report } = await import('../lib/engine.js')
  const plan = JSON.parse(fs.readFileSync(path.join(kit, 'examples/feature.json')))
  plan.tasks[0].artifacts = [{ path: name, description: '<b>字段表</b>' }]
  const data = { plans: [{ id: 'sample', plan, metrics: report(plan) }], history: [] }
  const esc = (s) => String(s).replaceAll('<', '&lt;')
  const helpers = { esc, tag: (t) => t.status, track: String, stamp: String, planList: () => '' }
  const { body } = projectView(data, 5, '', helpers)
  assert.ok(body.includes(name))
  assert.ok(body.includes('&lt;b>字段表&lt;/b>'))
  assert.ok(!body.includes('<b>字段表</b>'))
})

test('指定使用任务只共享该文件，补录和清空名单不改变排期或验收', (t) => {
  const { root, ok, run, json } = fixture(t)
  const args = ['artifact', 'T0', name, '--description', '共用字段', '--reason', '共享']
  const { file } = json(...args, '--dry-run')
  const p = JSON.parse(fs.readFileSync(file))
  p.tasks.push({ ...p.tasks[1], id: 'T2', depends: [] })
  fs.writeFileSync(file, JSON.stringify(p))
  for (const invalid of ['T0', 'T9', 'T2,T2']) assert.notEqual(run(...args, '--for', invalid).status, 0)
  fs.writeFileSync(path.join(root, 'other.txt'), '')
  ok('artifact', 'T0', 'other.txt', '--reason', '独立')
  ok(...args, '--for', 'T1,P02-T02')
  const shared = json('artifacts', 'T2').inputs
  assert.equal(shared.length, 1)
  assert.equal(shared[0].path, name)
  assert.equal(shared[0].description, '共用字段')
  assert.deepEqual(shared[0].consumers, ['T1', 'T2'])
  assert.equal(json('artifacts', 'T1').inputs.length, 2)
  const after = JSON.parse(fs.readFileSync(file))
  assert.deepEqual(after.tasks[2], p.tasks[2])
  after.tasks[0].status = 'In Progress'
  assert.deepEqual(artifactIndex(after.tasks)('T2'), [])
  ok('artifact', 'T0', name, '--for', '-', '--reason', '清空指定使用者')
  assert.deepEqual(json('artifacts', 'T2').inputs, [])
  assert.equal(json('artifacts', 'T1').inputs.length, 2)
})
