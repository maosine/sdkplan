import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { codes, setPhaseCode } from '../lib/codes.js'
import { draft, kit, validate } from '../lib/engine.js'
import { register } from '../lib/names.js'
import { editPhaseCode } from '../lib/relations.js'

test('工作台拒绝用过时的阶段代号覆盖新值', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk-phase-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const p = JSON.parse(fs.readFileSync(path.join(kit, 'examples/fix.json')))
  const file = register(root, 'demo', '阶段代号测试', p)
  const edit = (value) => editPhaseCode(root, { plan: 'demo', phase: p.phases[0].id, expected: 'P01', value })
  assert.equal(edit('seo').code, 'SEO')
  assert.throws(() => edit('GEO'), /编号已变化/)
  const saved = JSON.parse(fs.readFileSync(file))
  assert.equal(codes(saved).tasks.get('T0').code, 'SEO-T01')
  assert.deepEqual(saved.tasks, p.tasks)
})

test('分组独立编号，重排、取消、插入、跨父级移动后旧编号不转让', () => {
  const p = draft('feature', 'L2')
  const child = (id, parentTask) => ({ ...p.tasks[0], id, parentTask, depends: [] })
  p.tasks.push(child('A', 'T0'), child('B', 'T0'), child('C', 'B'), child('D', 'C'))
  const original = codes(p, true)
  assert.equal(original.tasks.get('D').code, 'P01-T01.02.01.01')
  assert.equal(original.tasks.get('T1').code, 'P02-T01')
  p.phases.reverse()
  p.tasks.reverse()
  Object.assign(
    p.tasks.find((t) => t.id === 'A'),
    { status: 'Cancelled', reason: '样例取消' },
  )
  p.tasks.unshift(child('E', 'T0'))
  const after = codes(p, true)
  assert.equal(after.tasks.get('E').code, 'P01-T01.03')
  assert.equal(after.tasks.get('D').code, original.tasks.get('D').code)
  p.tasks.find((t) => t.id === 'E').parentTask = 'B'
  p.tasks.push(child('F', 'T0'))
  assert.equal(codes(p, true).tasks.get('F').code, 'P01-T01.04')
  setPhaseCode(p, 'P01', 'seo')
  const named = codes(validate(p))
  for (const key of ['D', 'SEO-T01.02.01.01', 'P01-T01.02.01.01']) assert.equal(named.resolve(key), 'D')
  assert.throws(() => setPhaseCode(structuredClone(p), 'P02', 'SEO'), /重复/)
  assert.throws(() => setPhaseCode(structuredClone(p), 'P02', 'P01'), /保留/)
  assert.throws(() => setPhaseCode(structuredClone(p), 'P02', '0a'), /代号/)
  p.tasks.push(child('SEO-T01', 'T0'))
  assert.throws(() => validate(p), /冲突/)
})

test('超过 99 后继续编号，读取旧计划不修改原件', () => {
  const plan = draft('fix')
  for (let i = 1; i < 101; i++) plan.tasks.push({ ...plan.tasks[0], id: 'T' + i })
  const index = codes(plan)
  assert.equal(index.tasks.get('T99').code, 'P01-T100')
  assert.equal(plan.numbering, undefined)
})

test('CLI 默认编号、阶段代号与固定 ID 共用同一任务', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk-codes-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const run = (...args) =>
    execFileSync(process.execPath, [path.join(kit, 'cli.js'), ...args, '--root', root, '--plan', 'demo'], {
      encoding: 'utf8',
    })
  run('plan', '--example', 'fix', '--name', '编号测试')
  run('phase-code', 'P01', 'SEO')
  assert.equal(JSON.parse(run('next'))[0].code, 'SEO-T01')
  run('estimate', 'P01-T01', '6')
  const sub = JSON.parse(run('subtask', 'SEO-T01', '--title', '实例子任务', '--dry-run'))
  assert.equal(sub.task.parentTask, 'T0')
  assert.equal(sub.code, 'SEO-T01.01')
  assert.equal(JSON.parse(run('split', 'SEO-T01', '--child', 'part', '--title', '演练子计划', '--dry-run')).task, 'T0')
  run('update', 'SEO-T01', 'In Progress')
  assert.equal(JSON.parse(run('next'))[0].id, 'T0')
  run('update', 'T0', 'Completed')
  run('phase-code', 'SEO', 'reset')
  assert.equal(JSON.parse(run('status')).codes.tasks.T0.code, 'P01-T01')
})
