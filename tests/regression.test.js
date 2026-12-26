import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { draft, kit, report, validate, change } from '../lib/engine.js'
import { readPlan, planFile, catalog } from '../lib/workspace.js'
function sample(id = 'fix') {
  return readPlan(path.join(kit, 'examples', id + '.json'))
}
function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-audit-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('本次验收不能复用既有记录、失败或未执行结果', () => {
  const p = sample()
  change(p, 'T0', 'In Progress')
  change(p, 'T0', 'Completed')
  p.tasks[0].evidence.push('仅完成准备')
  const copy = structuredClone(p)
  for (const evidence of [undefined, '仅完成准备', '未执行，测试失败', 'TBD', 'failed', '失败', '暂无'])
    assert.throws(() => change(p, 'T0', 'Verified', { evidence }), /证据/)
  assert.deepEqual(p, copy)
  change(p, 'T0', 'Verified', { evidence: '复核记录 #30 全部通过', reason: '发布复核' })
  change(p, 'T0', 'In Progress', { reason: '调整范围' })
  assert.ok(p.history.at(-1).evidence.includes('复核记录 #30 全部通过'))
})
test('新需求逐步细化，真实日期、占位数据及有效覆盖', () => {
  const p = sample('feature')
  p.requirements.push({ id: 'R2', title: '未来能力', source: '待确认' })
  assert.equal(report(p).coverage, 50)
  p.tasks[0].actualEnd = '2999-01-01'
  assert.throws(() => validate(p), /未来/)
  const q = sample()
  change(q, 'T0', 'Deferred', { reason: '新优先级' })
  assert.equal(report(q).coverage, 0)
  assert.equal(report(draft()).next.length, 0)
  assert.equal(report(draft()).backlog.length, 1)
  const g = sample('global')
  g.inventory = [{ id: 'I9', title: '通用约束', state: '符合', evidence: '待确认' }]
  assert.throws(() => validate(g), /调查证据/)
})
test('返工影响下游时必须明确确认，取消不能使依赖失效', () => {
  const p = sample('feature')
  const child = p.tasks[1]
  change(p, child.id, 'In Progress')
  change(p, child.id, 'Completed')
  change(p, child.id, 'Verified', { evidence: '单测记录 A 通过' })
  assert.throws(() => change(p, 'T0', 'In Progress'), /cascade/)
  change(p, 'T0', 'In Progress', { cascade: true, reason: '接口变化' })
  assert.equal(child.status, 'Blocked')
  assert.ok(child.blocker.includes('T0'))
  assert.equal(child.actualEnd, undefined)
  assert.throws(() => change(p, 'T0', 'Cancelled', { reason: '取消' }), /后续/)
  change(p, 'T0', 'Completed')
  change(p, 'T0', 'Verified', { evidence: '接口测试 B 通过' })
  change(p, child.id, 'In Progress')
  assert.equal(child.evidence.length, 0)
})
test('工作区历史检测任务移除、证据复用，其他计划仍可查看', (t) => {
  const dir = temp(t),
    file = planFile('default', dir)
  const p = sample('feature')
  const save = () => fs.writeFileSync(file, JSON.stringify(p))
  save()
  assert.equal(catalog(dir)[0].metrics.completion, 50)
  const task = p.tasks.pop()
  p.milestones[0].tasks.pop()
  save()
  assert.match(catalog(dir)[0].error, /不能移除/)
  p.tasks.push(task)
  p.tasks[0].acceptance = '全新标准'
  save()
  assert.match(catalog(dir)[0].error, /新的验收证据/)
  assert.equal(readPlan(path.join(dir, '.history', 'default.json')).tasks.length, 2)
})
test('长依赖链不受递归深度限制', () => {
  const p = draft('fix')
  p.tasks = Array.from({ length: 7000 }, (_, i) => ({
    ...p.tasks[0],
    id: 'T' + i,
    depends: i === 6999 ? [] : ['T' + (i + 1)],
  }))
  assert.equal(report(p).waiting, 6999)
})
test('两套独立工程，非默认目录、只读预演和多计划隔离', (t) => {
  const root = temp(t)
  for (const [i, marker] of ['pyproject.toml', 'Cargo.toml'].entries()) {
    const project = path.join(root, 'project ' + i),
      dir = path.join(project, i ? 'tools/roadmap' : 'sdkplan')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(project, marker), '')
    for (const name of ['cli.js', 'lib', 'schema', 'templates', 'examples', 'package.json', 'CORE.md'])
      fs.cpSync(path.join(kit, name), path.join(dir, name), { recursive: true })
    const link = path.join(dir, 'node_modules')
    fs.symlinkSync(path.join(kit, 'node_modules'), link, 'junction')
    try {
      const run = (...argv) =>
        spawnSync(process.execPath, [path.join(dir, 'cli.js'), ...argv, '--root', project], {
          cwd: project,
          encoding: 'utf8',
        })
      const ok = (...args) => {
        const r = run(...args)
        assert.equal(r.status, 0, r.stderr)
        return r.stdout
      }
      const file = path.join(project, '.sdkplan', '修复空搜索崩溃.json')
      ok('init', '--example', 'fix', '--dry-run')
      assert.ok(!fs.existsSync(file))
      ok('init', '--example', 'fix')
      ok('adapter', 'install', 'codex')
      assert.ok(
        fs
          .readFileSync(path.join(project, 'AGENTS.md'), 'utf8')
          .includes(i ? 'tools/roadmap/CORE.md' : 'sdkplan/CORE.md'),
      )
      assert.notEqual(run('doctor', 'typo').status, 0)
      ok('plan', 'existing', '--plan', 'other', '--title', '独立目标' + i)
      assert.notEqual(run('update', 'T0', 'In Progress').status, 0)
      const anchor = '2026-01-01T10:00:00+08:00'
      ok('estimate', 'T0', '12', '--plan', 'default', '--dry-run')
      assert.equal(readPlan(file).tasks[0].estimateMinutes, undefined)
      ok('estimate', 'T0', '12', '--plan', 'default')
      ok('schedule', '--at', anchor, '--plan', 'default', '--dry-run')
      assert.equal(readPlan(file).scheduleStart, undefined)
      ok('schedule', '--at', anchor, '--plan', 'default')
      assert.equal(JSON.parse(ok('status', '--plan', 'default')).timing.deadline, '2026-01-01T02:12:00.000Z')
      ok('update', 'T0', 'In Progress', '--plan', 'default', '--dry-run')
      assert.equal(readPlan(file).tasks[0].status, 'Ready')
      ok('update', 'T0', 'In Progress', '--plan', 'default')
      assert.equal(readPlan(file).tasks[0].status, 'In Progress')
      assert.equal(
        readPlan(path.join(project, '.sdkplan', 'plans', '独立目标' + i + '.json')).tasks[0].status,
        'Backlog',
      )
      ok('rename', '--plan', 'other', '--name', '迭代整改', '--dry-run')
      assert.match(ok('plans'), /独立目标/)
      ok('rename', '--plan', 'other', '--name', '迭代整改')
      assert.equal(JSON.parse(ok('plans')).find((x) => x.id === 'other').file, 'plans/迭代整改.json')
      ok('validate', '--plan', 'other')
      assert.notEqual(run('plan', '--file', '.sdkplan/plans/english.json').status, 0)
      ok('plan', '--file', '.sdkplan/plans/备用计划.json')
      ok('validate', '--plan', '备用计划')
      assert.ok(!fs.existsSync(path.join(dir, 'workspace')))
      ok('adapter', 'remove', 'codex')
      assert.ok(!fs.existsSync(path.join(project, 'AGENTS.md')))
    } finally {
      fs.unlinkSync(link)
    }
  }
})
