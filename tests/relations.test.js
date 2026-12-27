import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { relations, updateRelations } from '../lib/relations.js'
import { projectIndex, projectView, relationPanel, tabs } from '../dashboard/project.js'
import { draft, report } from '../lib/engine.js'

test('任务展开后工作台按周期筛选，执行汇总不重复展示来源任务', () => {
  const plans = ['main', 'part'].map((id) => {
    const plan = draft('feature', 'L2', id)
    const metrics = report(plan)
    plan.tasks[0].status = 'Ready'
    return { id, plan, metrics }
  })
  const data = {
    plans,
    history: [],
    relations: {
      rows: [
        { id: 'main', parent: '', depends: [], horizon: 'roadmap' },
        { id: 'part', parent: 'main', task: 'T0', depends: [], horizon: 'execution' },
      ],
    },
  }
  const helpers = { esc: String, tag: (t) => t.status, track: String, stamp: String, planList: () => '' }
  assert.equal(projectIndex(data).summary('main').total, 7)
  assert.match(projectView(data, 0, '', helpers).body, /0 \/ 7/)
  assert.doesNotMatch(projectView(data, 2, 'execution', helpers).body, /data-open="main"/)
  assert.doesNotMatch(projectView(data, 2, 'roadmap', helpers).body, /data-open="part"/)
  assert.doesNotMatch(projectView(data, 3, 'Available', helpers).body, /data-open="main"/)
  plans[0].plan.tasks[0].status = 'Backlog'
  assert.match(projectView(data, 3, 'Waiting', helpers).body, /data-open="part"/)
})

test('多级汇总包含历史子计划，不重复计入共享依赖，区分取消与完成', () => {
  const plans = ['root', 'child', 'consumer'].map((id) => {
    const plan = draft('feature', 'L2', id)
    return { id, plan, metrics: report(plan) }
  })
  const data = {
    plans,
    history: [
      { id: 'done', title: '已存档', state: '已完成', total: 3, verified: 3 },
      { id: 'stop', title: '取消项', state: '已取消', total: 2, verified: 0 },
    ],
    relations: {
      rows: [
        { id: 'child', parent: 'root', depends: ['done'] },
        { id: 'done', parent: 'child', depends: [] },
        { id: 'consumer', parent: '', depends: ['done', 'stop', 'missing'] },
      ],
    },
  }
  const index = projectIndex(data)
  assert.deepEqual(index.summary('root'), { total: 11, verified: 3, blocked: 0, archived: 1, missing: 0, passed: false })
  assert.equal(index.summary('consumer').total, 4)
  assert.deepEqual(index.waiting('consumer'), ['stop', 'missing'])
  assert.equal(index.state('done'), '已通过')
  assert.equal(index.state('stop'), '已取消')
  assert.match(relationPanel(data, 'root', String), /3 \/ 11/)
  assert.match(relationPanel(data, 'child', String), /data-history="0"/)
  plans[2].plan.tasks[0].status = 'Ready'
  const helpers = { esc: String, tag: (t) => t.status, track: String, stamp: String, planList: () => '' }
  assert.doesNotMatch(projectView(data, 0, '', helpers).body, /data-open="consumer"/)
  assert.match(projectView(data, 3, 'Ready', helpers).body, /前置未通过/)
  plans[1].plan.tasks[0].status = 'Ready'
  assert.match(projectView(data, 0, '', helpers).body, /可推进 1/)
  assert.match(projectView(data, 0, '', helpers).body, /等待前置 1/)
  assert.doesNotMatch(projectView(data, 3, 'Available', helpers).body, /data-open="consumer"/)
  assert.match(projectView(data, 3, 'Waiting', helpers).body, /data-open="consumer"/)
  assert.doesNotMatch(projectView(data, 3, 'Waiting', helpers).body, /data-open="child"/)
})

test('层级、跨计划依赖和并发保护', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk-rel-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const put = (revision, id, parent, depends = []) =>
    updateRelations(root, { revision, id, parent, depends }, new Set(['a', 'b', 'c']))
  assert.deepEqual(relations(root).rows, [])
  put(0, 'b', 'a', ['c'])
  assert.equal(relations(root).rows[0].parent, 'a')
  assert.throws(() => put(0, 'b', ''), /重新打开/)
  assert.throws(() => put(1, 'a', 'b'), /循环/)
  assert.throws(() => put(1, 'c', '', ['a']), /循环/)
  assert.throws(() => put(1, 'b', 'missing'), /有效/)
  const active = new Set(['b', 'd'])
  const edit = (parent, depends) => updateRelations(root, { revision: 1, id: 'b', parent, depends }, active)
  assert.throws(() => edit('c', ['a']), /有效/)
  assert.throws(() => edit('a', ['missing']), /有效/)
  assert.deepEqual(edit('a', ['c', 'd']).rows, [{ id: 'b', parent: 'a', depends: ['c', 'd'] }])
  assert.deepEqual(put(2, 'b', '').rows, [])
})

test('项目视图保留同编号任务的所属计划，异常计划不计入汇总', () => {
  const plans = ['a', 'b'].map((id) => {
    const plan = draft('feature', 'L2', id)
    return { id, plan, metrics: report(plan) }
  })
  const data = {
    plans: [...plans, { id: 'c', error: '模拟异常' }],
    history: [],
    relations: { rows: [{ id: 'b', parent: 'a', depends: [] }] },
  }
  const helpers = { esc: String, tag: (t) => t.status, track: String, stamp: String, planList: () => '' }
  const views = tabs.map((_, i) => projectView(data, i, '', helpers))
  assert.match(views[0].description, /1 份异常/)
  assert.match(views[0].body, /0 \/ 8/)
  assert.match(views[1].body, /1 个子计划/)
  for (const id of ['a', 'b']) assert.ok(views[2].body.includes('data-open="' + id + '" data-task="T0"'))
  assert.match(views[3].body, /没有符合条件/)
  assert.match(views[4].body, /任务依赖/)
  assert.match(views[5].body, /暂无符合条件/)
})
