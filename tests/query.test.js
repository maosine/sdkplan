import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { kit } from '../lib/engine.js'
import { artifactIndex } from '../lib/artifacts.js'
import { queryOptions } from '../lib/query.js'

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdkplan compact-'))
  const plan = JSON.parse(fs.readFileSync(path.join(kit, 'examples/feature.json')))
  const file = path.join(root, 'plan.json')
  const inputs = Array.from({ length: 451 }, (_, i) => ({
    path: '文档/' + i + '.md',
    description: '可复用产物 ' + i,
  }))
  fs.mkdirSync(path.join(root, '文档'))
  for (const entry of inputs.slice(0, -1)) fs.writeFileSync(path.join(root, entry.path), 'private data')
  plan.tasks[0].artifacts = inputs
  plan.tasks[1].artifacts = [{ path: '文档' }]
  const raw = JSON.stringify(plan)
  fs.writeFileSync(file, raw)
  t.after(() => assert.equal(fs.readFileSync(file, 'utf8'), raw))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return (...args) => {
    const cli = [path.join(kit, 'cli.js'), ...args, '--root', root, '--file', file]
    const text = execFileSync(process.execPath, cli, { encoding: 'utf8', stdio: 'pipe' })
    assert.doesNotMatch(text, /private data/)
    return JSON.parse(text)
  }
}

test('完整查询保持原形，精简摘要保留全部异常并大幅缩小输出', (t) => {
  const read = fixture(t)
  const full = read('next')
  const compact = read('next', '--compact')
  assert.equal(full[0].inputs.length, 451)
  assert.equal(compact[0].inputs, undefined)
  assert.equal(compact[0].outputs, undefined)
  assert.deepEqual(compact[0].artifactSummary.inputs, {
    total: 451,
    present: 450,
    missing: 1,
    unsafe: 0,
    unavailable: 0,
  })
  assert.equal(compact[0].artifactSummary.outputs.unsafe, 1)
  assert.ok(JSON.stringify(compact).length * 50 < JSON.stringify(full).length)
  const summary = read('status', '--compact')
  assert.deepEqual(summary.next, compact)
  assert.equal(summary.timing.byId, undefined)
  assert.equal(summary.verified, 1)
  assert.equal(typeof summary.qualityIssues, 'number')
  const issues = read('artifacts', 'T1', '--issues')
  assert.deepEqual(read('artifacts', 'T1', '--direct', '--issues'), issues)
  assert.deepEqual(
    issues.files.map((x) => [x.role, x.from, x.state]),
    [
      ['input', 'T0', 'missing'],
      ['output', 'T1', 'unsafe'],
    ],
  )
})

test('分页先筛选来源，保留层级编号、边界、末页及未知任务校验', (t) => {
  const read = fixture(t)
  const first = read('artifacts', 'T1', '--compact')
  assert.equal(first.total, 452)
  assert.equal(first.files.length, 10)
  assert.equal(first.nextOffset, 10)
  const last = read('artifacts', 'P02-T01', '--from', 'P01-T01', '--limit', '3', '--offset', '450')
  assert.equal(last.total, 451)
  assert.equal(last.nextOffset, null)
  assert.equal(last.files.length, 1)
  assert.equal(last.files[0].path, '文档/450.md')
  assert.equal(last.files[0].description, '可复用产物 450')
  assert.equal(read('artifacts', '--from', 'T1').total, 1)
  assert.deepEqual(read('artifacts', '--offset', '452').files, [])
  assert.throws(() => read('artifacts', 'T1', '--from', 'T999'), /未知来源任务/)
  assert.throws(() => read('artifacts', 'T999', '--compact'), /未知任务/)
})

test('直接交接含验收子项和显式共享，不泄露间接来源的其他文件', () => {
  const task = (id, depends = []) => ({ id, depends, status: 'Verified', artifacts: [{ path: id }] })
  const tasks = [task('A'), task('B', ['A']), task('C', ['B']), task('D')]
  tasks[3].parentTask = 'C'
  tasks[0].artifacts.push({ path: 'shared', consumers: ['C'] })
  const inputs = () => artifactIndex(tasks)('C', true).map((x) => x.path)
  assert.deepEqual(inputs(), ['B', 'D', 'shared'])
  tasks[0].status = 'In Progress'
  assert.deepEqual(inputs(), ['B', 'D'])
  tasks[1].status = 'Cancelled'
  assert.deepEqual(inputs(), ['D'])
})

test('拒绝越界、缺失任务和用在写入命令上的筛选参数', () => {
  for (const limit of ['0', '-1', '1.5', '101', '1e1', '01'])
    assert.throws(() => queryOptions('artifacts', 'T1', { limit }), /limit/)
  for (const offset of ['-1', '1.1', '9007199254740992'])
    assert.throws(() => queryOptions('artifacts', 'T1', { offset }), /offset/)
  assert.throws(() => queryOptions('artifacts', undefined, { direct: true }), /接收任务/)
  assert.throws(() => queryOptions('artifact', 'T1', { compact: true }), /compact/)
  assert.throws(() => queryOptions('next', undefined, { issues: true }), /issues/)
})
