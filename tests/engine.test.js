import test from 'node:test'
import assert from 'node:assert/strict'
import { draft, validate, report } from '../lib/engine.js'
test('15 combinations', () => {
  for (const s of ['new', 'existing', 'feature', 'global', 'fix'])
    for (const l of ['L1', 'L2', 'L3']) validate(draft(s, l))
})
test('reject malformed plans', () => {
  for (const patch of [
    { depends: ['T1'] },
    { depends: ['X'] },
    { id: 'M0' },
    { start: '2026-02-30', end: '2026-03-01' },
    { start: '2026-02-20' },
    { owner: '' },
    { status: 'Blocked' },
  ]) {
    const p = draft()
    Object.assign(p.tasks[0], patch)
    assert.throws(() => validate(p))
  }
})
test('metrics', () => {
  const p = draft('global')
  Object.assign(p.tasks[0], { status: 'Blocked', blocker: 'review', start: '2025-01-01', end: '2025-01-02' })
  const r = report(p, '2025-01-03')
  assert.equal(r.blocked, 1)
  assert.equal(r.waiting, 2)
  assert.deepEqual(r.late, ['T0'])
  assert.equal(r.inventoryCoverage, 0)
  assert.equal(r.passed, false)
})
