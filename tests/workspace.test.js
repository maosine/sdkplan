import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { catalog, createPlan, planFile } from '../lib/workspace.js'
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
  assert.equal(plans[0].plan.title, '计划default')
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
