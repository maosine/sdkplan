import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { listActive, catalog, createPlan, planFile } from '../lib/workspace.js'
import { register, managedPlan } from '../lib/names.js'
import { serve } from '../lib/server.js'
import { once } from 'node:events'
function temporary(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'multi-plan-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}
test('independent plans, duplicate protection and isolated errors', (t) => {
  const root = temporary(t)
  for (const id of ['default', '搜索', 'export']) createPlan({ id, title: '计划' + id }, root)
  assert.throws(() => createPlan({ id: '搜索', title: '覆盖' }, root), { code: 'EEXIST' })
  assert.equal(catalog(root).length, 3)
  fs.writeFileSync(planFile('export', root), '{')
  const plans = catalog(root)
  assert.equal(plans.filter((x) => x.error).length, 1)
  assert.equal(plans.find((x) => x.id === '搜索').plan.title, '计划搜索')
  assert.equal(plans.find((x) => x.id === 'default').plan.title, '计划default')
})
test('reject unsafe ids', () => {
  for (const id of ['../files', 'a/b', 'a.b', 'con', 'x y', '', 'a\\b', 'X']) assert.throws(() => planFile(id))
})
test('dashboard requires local origin and file mode denies creation', async (t) => {
  const root = temporary(t)
  for (const all of [true, false]) {
    const server = serve(() => {}, 0, { root, all })
    await once(server, 'listening')
    t.after(() => server.close())
    const url = 'http://127.0.0.1:' + server.address().port
    for (const origin of ['https://example.org', url]) {
      const response = await fetch(url + '/plans', {
        method: 'POST',
        headers: { origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'demo', title: '示例' }),
      })
      assert.equal(response.status, all && origin === url ? 201 : 403)
    }
  }
})

test('中文文件名独立于标识，改名保留原文和历史，禁止覆盖或越界', (t) => {
  const root = temporary(t)
  const id = 'search'
  const file = createPlan({ id, title: '项目 · 短词搜索性能专项整改' }, root)
  assert.equal(file, path.join(root, 'plans', '短词搜索性能专项整改.json'))
  assert.equal(managedPlan(file, root), id)
  const original = fs.readFileSync(file)
  const history = path.join(root, '.history', id + '.json')
  const before = fs.readFileSync(history)
  assert.throws(() => createPlan({ id: 'other', title: '短词搜索性能专项整改' }, root), /文件名已使用/)
  assert.throws(() => createPlan({ id: 'other', title: 'English' }, root), /中文文件名/)
  for (const name of ['../不安全', 'abc', '计划索引', '123', 'a中文', '测试.json'])
    assert.throws(() => register(root, id, name))
  const dest = register(root, id, '检索优化', undefined, true)
  assert.ok(!fs.existsSync(dest))
  assert.equal(planFile(id, root), file)
  fs.writeFileSync(file + '.lock', '')
  assert.throws(() => register(root, id, '检索优化'), /写锁/)
  fs.unlinkSync(file + '.lock')
  register(root, id, '检索优化')
  assert.ok(!fs.existsSync(file))
  assert.deepEqual(fs.readFileSync(dest), original)
  assert.equal(planFile(id, root), dest)
  assert.deepEqual(
    catalog(root).map((x) => x.id),
    [id],
  )
  assert.deepEqual(fs.readFileSync(history), before)
  assert.throws(() => planFile('检索优化', root), /其他标识/)
  fs.writeFileSync(path.join(root, '计划索引.json'), JSON.stringify({ search: '../越界' }))
  assert.throws(() => catalog(root), /中文文件名/)
})
test('旧计划改名保留标识，索引写入失败时保留原件', (t) => {
  const root = temporary(t)
  const file = planFile('default', root)
  const src = createPlan({ id: 'test', title: '测试' }, root)
  fs.copyFileSync(src, file)
  const rename = fs.renameSync
  t.mock.method(fs, 'renameSync', (a, b) => {
    if (b.endsWith('计划索引.json')) throw Error('只读')
    rename(a, b)
  })
  assert.throws(() => register(root, 'default', '默认目标'), /只读/)
  assert.ok(fs.existsSync(file))
  assert.ok(!fs.existsSync(path.join(root, '默认目标.json')))
  t.mock.restoreAll()
  register(root, 'default', '默认目标')
  assert.equal(catalog(root).find((x) => x.id === 'default').file, '默认目标.json')
  assert.equal(managedPlan(path.join(root, '默认目标.json'), root), 'default')
})

test('newest first across cached lists, legacy history, edits and renames', (t) => {
  const root = temporary(t)
  const old = createPlan({ id: 'default', title: '旧计划' }, root)
  const newer = createPlan({ id: 'new', title: '新计划' }, root)
  const original = JSON.parse(fs.readFileSync(newer)).createdAt
  assert.ok(Number.isFinite(Date.parse(original)))
  const legacy = JSON.parse(fs.readFileSync(old))
  delete legacy.createdAt
  legacy.history = [{ at: '2020-01-01T00:00:00Z', impact: '开始', reason: '建立计划' }]
  fs.writeFileSync(old, JSON.stringify(legacy))
  const check = () => {
    for (const rows of [catalog(root), listActive(root), listActive(root)]) {
      assert.deepEqual(
        rows.map((x) => x.id),
        ['new', 'default'],
      )
      assert.equal(rows[0].createdAt, original)
      assert.equal(rows[1].createdAt, '2020-01-01T00:00:00.000Z')
    }
  }
  check()
  legacy.history.push({ at: '2099-01-01T00:00:00Z', impact: '更新', reason: '更改进度' })
  fs.writeFileSync(old, JSON.stringify(legacy))
  register(root, 'new', '更名计划')
  check()
})
