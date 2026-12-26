import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { migrate } from '../lib/migrate.js'
import { catalog, createPlan } from '../lib/workspace.js'
import { draft } from '../lib/engine.js'
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'project data-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const src = path.join(root, 'tool', 'workspace'),
    dst = path.join(root, '.sdkplan')
  for (const sub of ['plans', 'backups', '.history']) fs.mkdirSync(path.join(src, sub), { recursive: true })
  const plan = JSON.stringify(draft('new'), null, 2)
  fs.writeFileSync(path.join(src, 'plan.json'), plan)
  fs.writeFileSync(path.join(src, '.history', 'default.json'), plan)
  fs.writeFileSync(path.join(src, 'plans', '导出.json'), JSON.stringify(draft('feature')))
  fs.writeFileSync(path.join(src, 'backups', 'config'), 'private')
  return { src, dst, root }
}
test('无损迁移、预演、重复运行和业务仓库忽略策略', (t) => {
  const { src, dst, root } = fixture(t)
  assert.deepEqual(migrate(src, dst, true).plans.sort(), ['default', '导出'])
  assert.equal(fs.existsSync(dst), false)
  const { archive } = migrate(src, dst)
  assert.ok(!fs.existsSync(src))
  for (const f of ['plan.json', 'plans/导出.json', 'backups/config', '.history/default.json'])
    assert.deepEqual(fs.readFileSync(path.join(archive, f)), fs.readFileSync(path.join(dst, f)))
  assert.equal(catalog(dst).length, 2)
  assert.ok(migrate(src, dst).message)
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  git('init', '-q')
  for (const f of ['write.tmp', 'plan.json.lock']) fs.writeFileSync(path.join(dst, f), '')
  assert.deepEqual(
    git('-c', 'core.quotepath=false', 'ls-files', '--others', '--exclude-standard', '.sdkplan').split(/\r?\n/).sort(),
    ['.sdkplan/.gitignore', '.sdkplan/plan.json', '.sdkplan/plans/导出.json'],
  )
  git('add', '.sdkplan')
  git(
    '-c',
    'user.email=local@example.invalid',
    '-c',
    'user.name=Test',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'test shared plans',
  )
  const restored = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-plans-'))
  t.after(() => fs.rmSync(restored, { recursive: true, force: true }))
  git('clone', '--quiet', '--no-local', root, restored)
  const live = path.join(restored, '.sdkplan')
  for (const local of ['backups', '.history', 'plan.json.lock', 'write.tmp'])
    assert.ok(!fs.existsSync(path.join(live, local)))
  assert.deepEqual(
    catalog(live).map((x) => x.plan),
    catalog(dst).map((x) => x.plan),
  )
})
test('不同内容拒绝覆盖，同内容可以继续迁移', (t) => {
  const { src, dst } = fixture(t)
  fs.mkdirSync(dst)
  const file = path.join(dst, 'plan.json')
  fs.writeFileSync(file, 'other')
  assert.throws(() => migrate(src, dst), /冲突/)
  assert.equal(fs.readFileSync(file, 'utf8'), 'other')
  fs.copyFileSync(path.join(src, 'plan.json'), file)
  assert.ok(migrate(src, dst).archive)
})
test('检测写锁和无效数据时不改动目标', (t) => {
  const { src, dst } = fixture(t)
  const lock = path.join(src, 'plan.json.lock')
  fs.writeFileSync(lock, '')
  assert.throws(() => migrate(src, dst), /写锁/)
  fs.unlinkSync(lock)
  fs.writeFileSync(path.join(src, 'plans', 'bad.json'), '{')
  assert.throws(() => migrate(src, dst))
  assert.ok(!fs.existsSync(dst))
})
test('新工作区不覆盖已有忽略配置', (t) => {
  const { dst } = fixture(t)
  fs.mkdirSync(dst)
  const ignore = path.join(dst, '.gitignore')
  fs.writeFileSync(ignore, 'mine')
  createPlan({ id: 'demo', title: '计划' }, dst)
  assert.equal(fs.readFileSync(ignore, 'utf8'), 'mine')
  assert.equal(fs.readFileSync(path.join(dst, '.history', '.gitignore'), 'utf8').trim(), '*')
})

test('目录被占用时逐文件归档，保持全部原件', (t) => {
  const { src, dst } = fixture(t)
  const rename = fs.renameSync
  t.mock.method(fs, 'renameSync', (a, b) => {
    if (a === src) throw Object.assign(Error('busy'), { code: 'EPERM' })
    return rename(a, b)
  })
  const { archive } = migrate(src, dst)
  assert.equal(fs.readFileSync(path.join(archive, 'backups', 'config'), 'utf8'), 'private')
  assert.equal(catalog(dst).length, 2)
  assert.ok(migrate(src, dst).message)
})
