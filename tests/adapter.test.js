import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { adapt, targets } from '../lib/adapter.js'
for (const [name, file] of Object.entries(targets))
  test(name + ' lifecycle', (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk plan-')),
      kit = path.join(root, 'sdkplan'),
      f = path.join(root, file)
    t.after(() => fs.rmSync(root, { recursive: true, force: true }))
    const run = (a, d) => adapt(root, kit, a, name, d)
    const original = '\uFEFF用户配置\r\n'
    fs.writeFileSync(f, original)
    run('install', true)
    assert.equal(fs.readFileSync(f, 'utf8'), original)
    run('install')
    assert.match(fs.readFileSync(f, 'utf8'), /artifacts 任务编号.*artifact 任务编号 相对路径/)
    assert.match(fs.readFileSync(f, 'utf8'), /next --compact.*status --compact/)
    assert.match(fs.readFileSync(f, 'utf8'), /默认不另写.*报告/)
    assert.equal(run('doctor'), 'ok')
    assert.equal(run('update'), 'unchanged')
    run('remove')
    assert.equal(fs.readFileSync(f, 'utf8'), original)
    assert.equal(fs.readdirSync(path.join(root, '.sdkplan', 'backups')).filter((x) => x !== '.gitignore').length, 2)
    run('install')
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('CORE', 'CUSTOM'))
    assert.throws(() => run('remove'))
  })
