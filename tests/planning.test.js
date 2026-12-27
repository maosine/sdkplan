import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { draft, kit, report, validate } from '../lib/engine.js'
import { applyBrief } from '../lib/planning.js'
import { createPlan } from '../lib/workspace.js'
import { adapt } from '../lib/adapter.js'

function temp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk-brief-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}
test('空工作区按目标创建单项修复、功能交付和新项目', (t) => {
  const root = temp(t)
  for (const scenario of ['fix', 'feature', 'new', 'existing', 'global']) {
    const f = createPlan(
      {
        id: scenario,
        scenario,
        title: '模拟计划' + draft(scenario).title,
        goal: '达到预期结果',
        scope: '本次范围',
        nonGoals: '明确排除',
        source: '模拟委托',
      },
      root,
    )
    const p = validate(JSON.parse(fs.readFileSync(f)))
    assert.equal(p.goal, '达到预期结果')
    assert.equal(
      p.tasks.some((t) => t.parentTask),
      scenario !== 'fix',
    )
    assert.equal(report(p).quality.leaves, p.tasks.length - (scenario === 'fix' ? 0 : 1))
    assert.equal(p.requirements[0].source, '模拟委托')
    assert.equal(p.tasks[0].status, 'Backlog')
  }
  for (const name of ['claude', 'codex', 'deepseek']) {
    adapt(root, kit, 'install', name)
    assert.equal(adapt(root, kit, 'doctor', name), 'ok')
  }
  assert.match(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8'), /WBS.*quality/)
})

test('从需求说明建树，追加子树可预演，错误输入不写入', (t) => {
  const root = temp(t)
  const run = (...args) =>
    spawnSync(process.execPath, [path.join(kit, 'cli.js'), ...args, '--root', root, '--plan', 'demo'], {
      encoding: 'utf8',
    })
  const ok = (...args) => {
    const r = run(...args)
    assert.equal(r.status, 0, r.stderr)
    return r.stdout.trim()
  }
  const args = ['plan', 'feature', 'L2', '--title', '消息导出', '--brief', path.join(kit, 'docs/brief.json')]
  const preview = JSON.parse(ok(...args, '--dry-run'))
  assert.equal(fs.existsSync(preview.file), false)
  const file = ok(...args)
  const read = () => fs.readFileSync(file, 'utf8')
  const before = read(),
    p = validate(JSON.parse(before))
  assert.deepEqual(p.tasks[3].depends, ['T0', 'T2'])
  assert.equal(p.tasks[3].parentTask, 'T1')
  const review = JSON.parse(ok('quality'))
  assert.equal(review.phases[0].state, '当前复核')
  assert.equal(review.phases[1].state, '等待或后续')
  const tree = ['tree', 'P02-T01.01', path.join(kit, 'docs/children.json')]
  assert.equal(JSON.parse(ok(...tree, '--dry-run')).created[1].code, 'P02-T01.01.02')
  for (const bad of [
    { title: '非法状态', status: 'Verified' },
    { title: '无效前置', after: ['missing'] },
    { title: '错误预估', minutes: -1 },
  ]) {
    fs.writeFileSync(path.join(root, 'bad.json'), JSON.stringify([{ title: '合法条目' }, bad]))
    assert.notEqual(run('tree', 'T2', 'bad.json').status, 0)
    assert.equal(read(), before)
  }
  ok(...tree)
  const changed = validate(JSON.parse(read()))
  assert.equal(changed.tasks.length, 6)
  assert.equal(changed.tasks.at(-1).parentTask, 'T2')
  assert.ok(changed.milestones[1].tasks.includes('T5'))
  assert.deepEqual(changed.tasks.at(-1).depends, ['T0'])
})

test('规划复核区分粗粒度、父子重复验收和近期缺项，不阻止读取旧计划', () => {
  const p = applyBrief(draft('feature'), { phases: [{ title: '阶段', tasks: [{ title: '交付', minutes: 30 }] }] })
  const messages = () =>
    report(validate(p))
      .quality.issues.map((i) => i.message)
      .join(' ')
  assert.match(messages(), /尚无子任务/)
  assert.match(messages(), /超过 15/)
  assert.match(messages(), /验收标准/)
  p.tasks[0].acceptance = '同一标准'
  p.tasks.push({ ...p.tasks[0], id: 'T1', parentTask: 'T0' })
  assert.match(messages(), /父子验收相同/)
  assert.doesNotMatch(messages(), /尚无子任务/)
})
