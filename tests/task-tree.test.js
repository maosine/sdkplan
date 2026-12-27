import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { change, kit, report, validate } from '../lib/engine.js'
import { register } from '../lib/names.js'
import { addSubtask } from '../lib/relations.js'
import { outline, plot } from '../dashboard/clock.js'

test('同计划六层任务逐级交付，返工追溯全部祖先', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk-depth-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const p = JSON.parse(fs.readFileSync(path.join(kit, 'examples/fix.json')))
  delete p.tasks[0].start
  delete p.tasks[0].end
  p.tasks[0].estimateMinutes = 1
  const file = register(root, 'demo', '层级测试', p)
  const child = (n, dry = false) =>
    addSubtask(
      root,
      { plan: 'demo', parentTask: 'T' + n, title: '细分' + n, minutes: 1, acceptance: '独立交付', test: '模拟检测' },
      dry,
    )
  child(0, true)
  assert.equal(JSON.parse(fs.readFileSync(file)).tasks.length, 1)
  for (let i = 0; i < 5; i++) child(i)
  const plan = JSON.parse(fs.readFileSync(file))
  assert.equal(plan.milestones[0].tasks.length, 6)
  assert.equal(report(plan).timing.estimateSeconds, 360)
  assert.deepEqual(
    outline(plan.tasks).map((n) => n.depth),
    [0, 1, 2, 3, 4, 5],
  )
  const folded = new Set(['task:T1'])
  const chart = plot(
    plan.tasks,
    report(plan).timing,
    1,
    String,
    { Ready: '待开始', Backlog: '待办' },
    900,
    plan.phases,
    folded,
  )
  assert.match(chart, /class="branch-range"/)
  assert.match(chart, /data-fold-task="T1" aria-expanded="false"/)
  assert.doesNotMatch(chart, /data-id="T2"/)
  assert.deepEqual(report(plan).next, [])
  const broken = structuredClone(plan)
  broken.tasks[0].parentTask = 'T5'
  assert.throws(() => validate(broken), /循环/)
  broken.tasks[0].parentTask = 'T9'
  assert.throws(() => validate(broken), /父任务/)
  change(plan, 'T0', 'In Progress')
  assert.throws(() => change(plan, 'T0', 'Completed'), /子任务/)
  for (let i = 5; i >= 0; i--) {
    const id = 'T' + i
    if (i) {
      change(plan, id, 'Ready')
      change(plan, id, 'In Progress')
    }
    change(plan, id, 'Completed')
    if (i === 4) assert.throws(() => change(plan, id, 'Verified', { evidence: '独立验证通过 T5' }), /独立集成/)
    change(plan, id, 'Verified', { evidence: '独立验证通过 ' + id })
  }
  assert.ok(report(plan).passed)
  assert.throws(() => change(plan, 'T5', 'In Progress'), /cascade/)
  change(plan, 'T5', 'In Progress', { cascade: true, reason: '模拟返工' })
  assert.equal(report(plan).blocked, 5)
})
