import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import { change, draft, kit, report, validate } from '../lib/engine.js'
import { serve } from '../lib/server.js'
import { planFile, readPlan } from '../lib/workspace.js'

test('官网草案覆盖完整生命周期，独立于通用新项目', () => {
  assert.equal(draft('new', 'L3').tasks.filter((t) => !t.parentTask).length, 3)
  assert.throws(() => draft('software-site', 'L2'), /L3/)
  const p = validate(draft('software-site'))
  assert.equal(p.scenario, 'new')
  assert.equal(p.level, 'L3')
  assert.equal(p.phases.length, 12)
  assert.equal(p.tasks.filter((t) => !t.parentTask).length, 44)
  assert.equal(p.tasks.filter((t) => t.parentTask).length, 8)
  assert.equal(report(p).coverage, 100)
  assert.throws(() => change(structuredClone(p), 'T1', 'Ready'), /草案/)
  for (const [i, phase] of p.phases.entries()) {
    const ids = p.tasks.filter((t) => t.phase === phase.id).map((t) => t.id)
    assert.ok(ids.length)
    assert.deepEqual(p.milestones[i].tasks, ids)
  }
  assert.deepEqual(p.tasks.find((t) => t.id === 'T40').depends, ['T39'])
  Object.assign(p, { goal: '模拟目标', scope: '模拟范围' })
  for (const r of p.requirements) r.source = '模拟委托'
  while (p.tasks.some((t) => t.status !== 'Verified')) {
    const t = p.tasks.find((t) => t.id === report(p).backlog[0]?.id)
    assert.ok(t, '草案必须有可推进的任务')
    Object.assign(t, { owner: '模拟执行人', uncertainty: '模拟环境' })
    for (const state of ['Ready', 'In Progress', 'Completed', 'Verified'])
      change(p, t.id, state, { evidence: '合成场景测试通过 ' + t.id })
  }
  assert.ok(report(p).passed)
  assert.equal(draft('software-site').tasks[0].status, 'Backlog')
})

test('命令行与工作台创建相同官网任务，支持按任务预估', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk-site-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const workspace = path.join(root, '.sdkplan')
  const run = (...args) =>
    execFileSync(process.execPath, [path.join(kit, 'cli.js'), ...args, '--root', root, '--plan', 'demo'], {
      encoding: 'utf8',
    })
  run('plan', 'software-site', '--title', '官网示例')
  const p = readPlan(planFile('demo', workspace))
  assert.equal(p.title, '官网示例')
  const preview = JSON.parse(run('estimate', 'T2', 'auto', '--dry-run'))
  assert.equal(preview.plan.tasks[1].estimateMinutes, p.tasks[1].estimateMinutes)
  const server = serve(() => {}, 0, { root: workspace, all: true })
  await once(server, 'listening')
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const response = await fetch(origin + '/plans', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'web', scenario: 'software-site', title: '官网面板' }),
  })
  assert.equal(response.status, 201)
  assert.deepEqual(readPlan(planFile('web', workspace)).tasks, p.tasks)
})
