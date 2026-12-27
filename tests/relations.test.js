import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { relations, updateRelations } from '../lib/relations.js'
import { projectView, tabs } from '../dashboard/project.js'
import { draft, report } from '../lib/engine.js'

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
  assert.deepEqual(put(1, 'b', '').rows, [])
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
  assert.match(views[0].body, /0 \/ 4/)
  assert.match(views[1].body, /1 个子计划/)
  for (const id of ['a', 'b']) assert.ok(views[2].body.includes('data-open="' + id + '" data-task="T0"'))
  assert.match(views[3].body, /没有符合条件/)
  assert.match(views[4].body, /任务依赖/)
  assert.match(views[5].body, /暂无符合条件/)
})
