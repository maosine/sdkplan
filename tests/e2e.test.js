import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import { kit, change, report, validate } from '../lib/engine.js'
for (const s of ['new', 'existing', 'feature', 'global', 'fix'])
  test('delivery ' + s, () => {
    const p = JSON.parse(fs.readFileSync(path.join(kit, 'examples', s + '.json')))
    for (const t of p.tasks) {
      if (t.status === 'Verified') continue
      if (t.status === 'Backlog') change(p, t.id, 'Ready')
      change(p, t.id, 'In Progress')
      change(p, t.id, 'Completed')
      assert.equal(report(p).passed, false)
      assert.throws(() => change(structuredClone(p), t.id, 'Verified'), /证据/)
      change(p, t.id, 'Verified', { evidence: '模拟测试通过 ' + t.tests[0] })
    }
    if (s === 'global') {
      assert.equal(report(p).inventoryCoverage, 75)
      assert.equal(report(p).passed, false)
      for (const x of p.inventory)
        if (x.state !== '不适用') Object.assign(x, { state: '符合', evidence: '模拟复查通过' })
    }
    assert.equal(report(p).passed, true)
  })
test('three adapters, shared CLI plan and no overwrite', (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk cli-'))
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }))
  const run = (...args) =>
    spawnSync(
      process.execPath,
      [path.join(kit, 'cli.js'), ...args, '--root', cwd, ...(args[0] === 'adapter' ? [] : ['--file', 'shared.json'])],
      {
        cwd,
        encoding: 'utf8',
      },
    )
  const ok = (...a) => {
    const r = run(...a)
    assert.equal(r.status, 0, r.stderr)
    return r.stdout
  }
  ok('plan', '--example', 'fix')
  assert.notEqual(run('init').status, 0)
  for (const [agent, status] of [
    ['claude', 'In Progress'],
    ['codex', 'Completed'],
    ['deepseek', 'Verified'],
  ]) {
    ok('adapter', 'install', agent)
    ok('doctor', agent)
    ok('update', 'T0', status, ...(status === 'Verified' ? ['--evidence', '模拟回归通过'] : []))
    ok('adapter', 'remove', agent)
  }
  assert.equal(JSON.parse(ok('status')).passed, true)
  assert.deepEqual(fs.readdirSync(cwd).sort(), ['.sdkplan', 'shared.json'])
})
