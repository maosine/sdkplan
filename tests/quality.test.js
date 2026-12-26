import test from 'node:test'
import assert from 'node:assert/strict'
import { draft, report, validate, change } from '../lib/engine.js'
import fs from 'node:fs'
const sample = () => JSON.parse(fs.readFileSync(new URL('../examples/fix.json', import.meta.url)))
test('blocked, deferred, cancelled retain denominator', () => {
  const p = sample()
  assert.throws(() => change(structuredClone(p), 'T0', 'Verified'))
  change(p, 'T0', 'Blocked', { reason: 'review' })
  assert.equal(report(p).blocked, 1)
  change(p, 'T0', 'Deferred', { reason: 'later' })
  assert.equal(report(p).completion, 0)
  change(p, 'T0', 'Cancelled', { reason: 'scope' })
  assert.equal(report(p).total, 1)
  assert.deepEqual(report(p).late, [])
})
test('reject invalid evidence and schedule conflicts', () => {
  const p = sample()
  change(p, 'T0', 'In Progress')
  change(p, 'T0', 'Completed')
  assert.equal(report(p).completion, 100)
  assert.equal(report(p).acceptance, 0)
  assert.throws(() => change(p, 'T0', 'Verified', { evidence: '待确认' }))
  const q = draft()
  Object.assign(q.tasks[0], { start: '2026-02-01', end: '2026-02-02' })
  Object.assign(q.tasks[1], { start: '2026-01-01', end: '2026-01-02' })
  assert.throws(() => validate(q), /排期/)
})
