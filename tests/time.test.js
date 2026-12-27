import test from 'node:test'
import assert from 'node:assert/strict'
import { draft, change, reviseTime, report, validate } from '../lib/engine.js'
import { summary } from '../lib/archive.js'
import { timing } from '../lib/time.js'
import { calibrate, autoEstimate } from '../lib/workspace.js'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const start = Date.parse('2025-01-01T08:00:00+08:00')
const at = (s) => new Date(start + s * 1000).toISOString()
function ready(n = 1) {
  const p = draft('feature', 'L1', '测试')
  Object.assign(p, { goal: '目标', scope: '模块', nonGoals: '其他模块' })
  p.requirements[0].source = '测试需求'
  const t = p.tasks[0]
  p.tasks = Array.from({ length: n }, (_, i) => ({
    ...t,
    id: 'T' + i,
    estimateMinutes: 10,
    status: 'Ready',
    owner: '执行者',
    acceptance: '断言通过',
    tests: ['测试'],
    uncertainty: '无',
  }))
  return p
}
function tick(p, id, to, s) {
  change(p, id, to, { reason: '测试', evidence: '记录 ' + s })
  p.history.at(-1).at = at(s)
  p.scheduleStart = at(0)
}
test('暂停、等待验收、返工、超时与延期独立计时', () => {
  const p = ready()
  change(p, 'T0', 'In Progress')
  assert.equal(p.scheduleStart, p.history.at(-1).at)
  p.history.at(-1).at = p.scheduleStart = at(0)
  tick(p, 'T0', 'Blocked', 120)
  const frozen = timing(p, start + 800000)
  assert.equal(frozen.activeSeconds, 120)
  assert.equal(frozen.pausedSeconds, 680)
  assert.equal(frozen.delaySeconds, 200)
  assert.deepEqual(frozen.overtime, [])
  assert.equal(frozen.projectedEnd, null)
  tick(p, 'T0', 'In Progress', 900)
  tick(p, 'T0', 'Completed', 1380)
  tick(p, 'T0', 'Verified', 1900)
  assert.equal(report(p).timing.activeSeconds, 600)
  assert.equal(report(p).timing.delaySeconds, 780)
  tick(p, 'T0', 'In Progress', 2000)
  tick(p, 'T0', 'Completed', 2180)
  const r = report(p).timing
  assert.equal(r.activeSeconds, 780)
  assert.equal(r.overtimeSeconds, 180)
  assert.equal(r.pausedSeconds, 780)
  assert.equal(r.delaySeconds, 1580)
  assert.equal(r.byId.T0.runs.length, 3)
  assert.throws(() => reviseTime(p, 'estimate', 'T0', '5'), /已开工/)
})
test('并行分支合并按最长路径排期，执行区间去重，单项超时不必然延期', () => {
  const p = ready(3)
  p.tasks[1].estimateMinutes = 20
  Object.assign(p.tasks[2], { depends: ['T0', 'T1'], status: 'Backlog', estimateMinutes: 5 })
  tick(p, 'T0', 'In Progress', 0)
  tick(p, 'T1', 'In Progress', 0)
  const running = timing(p, start + 780000)
  assert.equal(running.estimateSeconds, 1500)
  assert.equal(running.workSeconds, 2100)
  assert.equal(running.activeSeconds, 780)
  assert.equal(running.overtimeSeconds, 180)
  assert.equal(running.delaySeconds, 0)
  assert.equal(running.byId.T2.plannedStart, at(1200))
  tick(p, 'T0', 'Completed', 780)
  const result = timing(p, start + 780000)
  assert.equal(result.remainingSeconds, 720)
  assert.equal(result.projectedEnd, at(1500))
})
test('预估和排期支持时区，对日期旧计划不虚构秒数', () => {
  const p = ready()
  const q = reviseTime(p, 'estimate', 'T0', '12')
  const s = reviseTime(q, 'schedule', null, null, { at: '2025-01-01T08:00:00+08:00' })
  assert.equal(report(s).timing.deadline, at(720))
  assert.throws(() => reviseTime(q, 'schedule', null, null, { at: '2025-01-01T08:00:00' }))
  assert.throws(() => reviseTime(p, 'estimate', 'T0', '0'))
  assert.throws(() => reviseTime(s, 'estimate', 'T0', '5'), /reason/)
  const t = p.tasks[0]
  delete t.estimateMinutes
  delete t.estimateSource
  Object.assign(t, { status: 'Completed', actualStart: '2025-01-01', actualEnd: '2025-01-01' })
  assert.equal(report(p).timing.byId.T0.activeSeconds, null)
  assert.equal(report(p).timing.estimateSeconds, null)
  assert.equal(report(p).timing.delaySeconds, null)
})
test('历史样本仅在相同场景、深度和阶段达到三条时校准', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'timing-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'plans'))
  for (let i = 0; i < 3; i++) {
    const p = ready()
    tick(p, 'T0', 'In Progress', 0)
    tick(p, 'T0', 'Completed', 900)
    tick(p, 'T0', 'Verified', 930)
    fs.writeFileSync(path.join(root, 'plans', 'sample' + i + '.json'), JSON.stringify(validate(p)))
  }
  const p = calibrate(ready(), root)
  assert.equal(p.tasks[0].estimateMinutes, 15)
  assert.equal(p.tasks[0].estimateSource, 'history')
  assert.equal(calibrate(draft('fix', 'L1'), root).tasks[0].estimateSource, 'template')
  assert.equal(fs.existsSync(path.join(root, '.history')), false)
})

test('计时使用结构化事件，仍兼容旧版变更记录，拒绝时间倒序', () => {
  const p = ready()
  assert.equal(report(p).timing.projectedEnd, null)
  tick(p, 'T0', 'In Progress', 10)
  tick(p, 'T0', 'Completed', 40)
  const legacy = structuredClone(p)
  for (const h of legacy.history) delete h.transition
  assert.equal(report(legacy).timing.activeSeconds, 30)
  p.history[0].impact = '开始执行'
  assert.equal(report(p).timing.activeSeconds, 30)
  p.history[1].at = at(9)
  assert.throws(() => validate(p), /时间倒序/)
})

test('AI 初值、同类任务校准及原估算保护', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-estimate-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'plans'))
  const base = ready()
  assert.deepEqual(
    ['L1', 'L2', 'L3'].map((level) => draft('feature', level).tasks.map((t) => t.estimateMinutes)),
    [[3], [2, 1, 3, 2], [3, 2, 4, 4, 4]],
  )
  assert.equal(autoEstimate(base, 'T0', root).tasks[0].estimateMinutes, 3)
  for (const seconds of [65, 110, 1200, 14, 7, 8]) {
    const p = ready()
    p.tasks[0].estimateMinutes = 45
    tick(p, 'T0', 'In Progress', 0)
    tick(p, 'T0', 'Completed', seconds)
    tick(p, 'T0', 'Verified', seconds + 1)
    fs.writeFileSync(path.join(root, 'plans', 'sample' + seconds + '.json'), JSON.stringify(p))
  }
  const calibrated = autoEstimate(base, 'T0', root)
  assert.equal(calibrated.tasks[0].estimateMinutes, 2)
  assert.equal(calibrated.tasks[0].estimateSource, 'history')
  assert.match(calibrated.history.at(-1).reason, /3 项/)
  assert.equal(calibrate(draft('feature', 'L1'), root).tasks[0].estimateMinutes, 2)
  assert.equal(base.tasks[0].estimateMinutes, 10)
  base.scheduleStart = at(0)
  assert.throws(() => autoEstimate(base, 'T0', root), /reason/)
  assert.equal(calibrate(base, root).tasks[0].estimateMinutes, 10)
  tick(base, 'T0', 'In Progress', 0)
  assert.throws(() => autoEstimate(base, 'T0', root, { reason: '复核' }), /已开工/)
})
test('批量开工交付保留精确计时和验收结果，但不参与估时训练', () => {
  const p = ready(2)
  for (const [i, id] of ['T0', 'T1'].entries()) tick(p, id, 'In Progress', i)
  for (const [i, id] of ['T0', 'T1'].entries()) tick(p, id, 'Completed', 456 + i)
  for (const [i, id] of ['T0', 'T1'].entries()) tick(p, id, 'Verified', 500 + i)
  const r = report(p)
  assert.equal(r.timing.reviewCount, 2)
  assert.equal(r.timing.activeSeconds, 457)
  assert.equal(r.timing.byId.T0.activeSeconds, 456)
  assert.equal(r.acceptance, 100)
  assert.deepEqual(summary('test', 'demo.json', p, r).samples, [])
})
