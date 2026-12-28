import { chromium } from 'playwright-core'
import { register } from '../lib/names.js'
import { serve } from '../lib/server.js'
import { draft } from '../lib/engine.js'
import { once } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk-browser-')),
  file = path.join(dir, 'plan.json')
const p = draft('feature', 'L1')

fs.writeFileSync(file, JSON.stringify(p))
const server = serve(() => JSON.parse(fs.readFileSync(file)), 0, { all: true, root: dir })
await once(server, 'listening')
let browser
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  let polls = 0
  page.on('request', (req) => {
    if (req.url().endsWith('/plans') && req.method() === 'GET') polls++
  })
  await page.goto('http://127.0.0.1:' + server.address().port)
  await page.click('.plan')
  await page.waitForSelector('.stat')
  assert.match(await page.innerText('.time-panel'), /3分钟/)
  assert.match(await page.innerText('.stat:last-child'), /首次开工/)
  assert.equal(await page.locator('#tabs button').count(), 3)
  assert.doesNotMatch(await page.innerText('#tabs'), /看板|时间线/)
  assert.equal(await page.locator('#plan-list .plan-link[aria-current="page"]').count(), 1)
  assert.equal(await page.locator('.phase-card').count(), 1)
  assert.match(await page.locator('.phase-card').first().innerText(), /单项交付与验证/)
  await page.locator('.phase-card').first().click()
  await page.waitForSelector('.phase-detail')
  assert.match(await page.innerText('#view'), /二级计划（1 项）/)
  assert.equal(await page.locator('.task-line').count(), 1)
  await page.click('.task-line')
  await page.waitForSelector('dialog[open]')
  await page.click('#close')
  await page.click('#backPhases')
  await page.waitForSelector('.phase-card')
  await page.click('[data-page="1"]')
  await page.waitForSelector('.plot.group')
  assert.equal(await page.locator('.plot.group').count(), 1)
  assert.match(await page.locator('.plot.group').innerText(), /单项交付与验证/)
  for (const width of [1600, 1024, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await page.waitForFunction(
      () => Math.abs(document.querySelector('.bar').clientWidth - document.querySelector('.axis').clientWidth) < 2,
    )
    await page.waitForFunction(() => {
      const el = document.querySelector('.scroll')
      return el.scrollWidth <= el.clientWidth + 1
    })
  }
  await page.setViewportSize({ width: 1280, height: 720 })
  assert.match(await page.innerText('#view'), /相对排期 · 分钟/)
  const longPlan = structuredClone(p)
  longPlan.tasks[0].estimateMinutes = 250
  fs.writeFileSync(file, JSON.stringify(longPlan))
  await page.getByText('+4小时10分钟', { exact: true }).waitFor()
  assert.ok(
    await page.locator('.bar.planned').evaluate((el) => Math.abs(el.clientWidth - el.parentElement.clientWidth) < 2),
  )
  const dayOnly = JSON.parse(fs.readFileSync('examples/fix.json'))
  Object.assign(dayOnly.tasks[0], {
    status: 'In Progress',
    actualStart: '2026-01-01',
    owner: '测试',
    uncertainty: '无',
    acceptance: '核对图表',
    tests: ['浏览器测试'],
  })
  fs.writeFileSync(file, JSON.stringify(dayOnly))
  await page.waitForSelector('.bar.dates')
  assert.equal(await page.locator('.bar.actual').count(), 0)
  await page.click('[data-page="0"]')
  const live = JSON.parse(fs.readFileSync('examples/fix.json'))
  Object.assign(live.tasks[0], {
    estimateMinutes: p.tasks[0].estimateMinutes,
    status: 'Verified',
    actualStart: '2026-01-01',
    actualEnd: '2026-01-01',
    evidence: ['模拟通过'],
  })
  const running = structuredClone(live)
  const now = Date.now()
  running.scheduleStart = new Date(now - 620000).toISOString()
  running.tasks[0].status = 'In Progress'
  delete running.tasks[0].actualEnd
  running.tasks[0].evidence = []
  running.history.push({ at: running.scheduleStart, impact: 'T0 Ready → In Progress', reason: '计时测试' })
  live.history = structuredClone(running.history)
  live.history.push({ at: new Date().toISOString(), impact: 'T0 In Progress → Completed', reason: '计时测试' })
  p.history = structuredClone(live.history)
  fs.writeFileSync(file, JSON.stringify(running))
  await page.waitForFunction(() => document.querySelector('#delays')?.textContent.includes('1 项超时'))
  assert.match(await page.innerText('#delays'), /计划延期/)
  const elapsed = await page.innerText('.time-panel')
  await page.waitForFunction((s) => document.querySelector('.time-panel').innerText !== s, elapsed)
  await page.click('[data-page="1"]')
  assert.match(await page.innerText('.gantt-progress'), /全计划交付 0%/)
  assert.equal(await page.locator('.bar.actual').count(), 1)
  assert.ok(
    (await page.locator('.bar.actual').boundingBox()).width > (await page.locator('.bar.planned').boundingBox()).width,
  )
  await page.click('[data-page="0"]')
  const start = Date.now()
  fs.writeFileSync(file, JSON.stringify(live))
  await page.waitForSelector('[data-history]')
  assert.ok(!fs.existsSync(file))
  const archive = path.join(dir, 'archive', 'plan.json')
  assert.ok(fs.existsSync(archive))
  await page.click('[data-history]')
  await page.waitForFunction(() => document.querySelector('.stat strong')?.textContent === '100%')
  console.log('写入至浏览器确认更新', Date.now() - start, 'ms')
  assert.deepEqual(await page.locator('.stat strong').allTextContents(), ['100%', '100%', '100%', '0 阻塞'])
  assert.match(await page.innerText('.phase-grid'), /已验收 1 \/ 1/)
  assert.equal(await page.innerText('.phase-grid .tag.done'), '已验收')
  assert.equal(await page.locator('.task-line').count(), 0)
  await page.click('[data-page="1"]')
  assert.match(await page.innerText('.gantt-progress'), /验收通过 100%/)
  await page.click('#reactivate')
  await page.fill('#restoreReason', '需重新核查')
  await page.click('#confirmRestore')
  await page.waitForSelector('#archiveInfo', { state: 'hidden' })
  assert.ok(fs.existsSync(file))
  assert.ok(!fs.existsSync(archive))
  live.history = JSON.parse(fs.readFileSync(file)).history
  assert.equal(live.history.at(-1).reason, '需重新核查')
  p.history = structuredClone(live.history)
  live.requirements.push({ id: 'R9', title: '补充需求', source: '模拟' })
  Object.assign(live.tasks[0], { status: 'Blocked', blocker: '待核查' })
  delete live.tasks[0].actualEnd
  fs.writeFileSync(file, JSON.stringify(live))
  await page.waitForFunction(() => document.querySelector('.stat strong')?.textContent === '0%')
  assert.deepEqual(await page.locator('.stat strong').allTextContents(), ['0%', '0%', '50%', '1 阻塞'])
  Object.assign(p.tasks[0], { start: '2026-01-01', end: '2026-01-10' })
  p.requirements.push(live.requirements[1])
  p.tasks.push({ ...p.tasks[0], id: 'T1', title: '第二项', requirements: ['R9'] })
  fs.writeFileSync(file, JSON.stringify(p))
  await page.getByRole('heading', { name: p.title }).waitFor()
  for (const i of [1, 2]) {
    await page.click('[data-page="' + i + '"]')
    if (i === 1) {
      const width = async () => (await page.locator('.bar').first().boundingBox()).width
      const before = await width()
      await page.click('[data-z="2"]')
      assert.ok((await width()) > before)
      await page.click('[data-z="fit"]')
      assert.ok(Math.abs((await width()) - before) < 1)
    }
    await page
      .locator(i === 1 ? '.bar' : '#view [data-id]')
      .first()
      .click()
    await page.waitForSelector('dialog[open]')
    await page.click('#close')
  }
  await page.fill('input', 'T1')
  assert.equal(await page.locator('.task-line').count(), 1)
  fs.writeFileSync(file, '{')
  await page.waitForSelector('#sync.red')
  assert.equal(await page.innerText('#view'), '')
  p.title = '恢复同步'
  fs.writeFileSync(file, JSON.stringify(p))
  await page.getByRole('heading', { name: '恢复同步' }).waitFor()
  const reduced = structuredClone(p)
  reduced.tasks.pop()
  fs.writeFileSync(file, JSON.stringify(reduced))
  await page.waitForSelector('#sync.red')
  assert.match(await page.innerText('#sync'), /不能移除/)
  fs.writeFileSync(file, JSON.stringify(p))
  await page.waitForSelector('#sync:not(.red)')
  await page.click('#newPlan')
  const activeLevel = page.locator('#level-guide [aria-current=true]')
  assert.equal(await page.locator('#level-guide li').count(), 3)
  for (const id of ['new', 'existing', 'global', 'fix', 'feature']) {
    await page.selectOption('[name=scenario]', id)
    assert.equal(await activeLevel.getAttribute('data-level'), draft(id).level)
  }
  await page.selectOption('[name=level]', 'L1')
  assert.match(await activeLevel.innerText(), /一次可验证的小修复/)
  await page.selectOption('[name=level]', '')
  assert.match(await activeLevel.innerText(), /按可验证的结果拆分子任务/)
  const scenario = await page.selectOption('[name=scenario]', { label: '功能新增与变更' })
  assert.deepEqual(scenario, ['feature'])
  await page.fill('[name=title]', '独立开发计划')
  await page.fill('#create [name=goal]', '用户可检索记录')
  await page.fill('[name=id]', '搜索')
  await page.click('form .primary')
  await page.getByRole('heading', { name: '独立开发计划' }).waitFor()
  await page.click('[data-page="2"]')
  assert.equal(await page.locator('.task-group').count(), 2)
  assert.equal(await page.locator('.task-line').count(), 4)
  await page.click('[data-fold-task="T1"]')
  assert.equal(await page.locator('.task-line').count(), 2)
  await page.click('[data-page="0"]')
  assert.match(await page.innerText('#goal'), /用户可检索记录/)
  await page.click('.planning-review summary')
  assert.match(await page.innerText('.planning-review'), /当前复核/)
  await page.click('.planning-review [data-id]')
  await page.waitForSelector('#detailTitle:has-text("P01-T01")')
  await page.click('#close')
  await page.click('[data-page="2"]')
  assert.match(await page.locator('.task-group').first().innerText(), /范围与方案/)
  assert.match(await page.innerText('#view'), /待办/)
  assert.doesNotMatch(await page.innerText('#view'), /Backlog|P1/)
  await page.click('#home')
  assert.equal(await page.locator('.plan').count(), 2)
  assert.match(await page.locator('.plan').first().innerText(), /独立开发计划/)
  for (const [width, height] of [
    [1600, 1000],
    [1024, 720],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    const rows = await page.locator('.plan').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()))
    assert.ok(rows[1].top >= rows[0].bottom && rows[0].right <= width)
  }
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.locator('#plan-list .plan-link').filter({ hasText: '恢复同步' }).click()
  assert.equal(await page.innerText('h1'), '恢复同步')
  await page.click('#newPlan')
  await page.fill('[name=title]', '不可覆盖')
  await page.fill('[name=id]', '搜索')
  await page.click('form .primary')
  await page.getByText('计划标识已使用，请换一个').waitFor()
  await page.click('#cancel')
  const created = path.join(dir, 'plans', '独立开发计划.json')
  const original = fs.readFileSync(created)
  await page.click('#newPlan')
  await page.fill('[name=title]', '独立开发计划')
  await page.fill('[name=id]', 'another')
  await page.click('form .primary')
  await page.getByText('中文文件名已使用，请换一个').waitFor()
  await page.click('#cancel')
  fs.writeFileSync(created, '{')
  await page.waitForSelector('#sync.red')
  assert.equal(await page.innerText('h1'), '恢复同步')
  await page.click('#home')
  assert.equal(await page.locator('.plan').count(), 1)
  await page.click('.plan-issue summary')
  assert.match(await page.innerText('.plan-issue'), /JSON/)
  await page.click('.plan')
  assert.equal(await page.innerText('h1'), '恢复同步')
  console.log('多计划新建、中文任务列表、汇总、切换、重名保护和错误隔离通过')
  assert.equal(polls, 0)
  fs.writeFileSync(created, original)
  await page.waitForSelector('#sync:not(.red)')
  const renamed = register(dir, 'default', '默认计划')
  await page.click('#home')
  await page.getByText('.sdkplan/默认计划.json', { exact: true }).waitFor()
  await page.locator('#plan-list .plan-link').filter({ hasText: '恢复同步' }).click()
  p.title = '改名后同步'
  fs.writeFileSync(renamed, JSON.stringify(p))
  await page.getByRole('heading', { name: p.title }).waitFor()
  server.closeAllConnections()
  await page.waitForSelector('#sync.red')
  await page.waitForSelector('#sync:not(.red)')
  assert.equal(await page.innerText('h1'), '改名后同步')
  const sample = JSON.parse(fs.readFileSync('examples/fix.json'))
  sample.title = '任务状态演示'
  const states = ['Backlog', 'Ready', 'In Progress', 'Blocked', 'Completed', 'Verified', 'Deferred', 'Cancelled']
  const names = [
    '确认接口范围',
    '准备测试数据',
    '实现输入校验',
    '对接查询服务',
    '检查空白输入',
    '校对搜索结果',
    '扩展筛选条件',
    '旧版兼容',
  ]
  sample.tasks = states.map((status, i) => {
    const t = { ...sample.tasks[0], id: 'T' + i, title: names[i], status }
    if (['In Progress', 'Verified', 'Completed'].includes(status)) t.actualStart = t.start
    if (['Verified', 'Completed'].includes(status)) t.actualEnd = t.end
    if (status === 'Verified') t.evidence = ['示例检查已通过']
    if (status === 'Blocked') t.blocker = '等待接口'
    if (['Deferred', 'Cancelled'].includes(status)) t.reason = '范围调整'
    return t
  })
  sample.tasks[5].artifacts = [{ path: 'docs/接口约定.md', description: '<b>字段表</b>' }]
  sample.tasks[4].artifacts = [{ path: 'build/结果.json', consumers: ['T0'] }]
  sample.tasks[4].depends = ['T5']
  fs.writeFileSync(path.join(dir, 'plans', '状态演示.json'), JSON.stringify(sample))
  await page.click('#home')
  await page.locator('.plan').filter({ hasText: sample.title }).click()
  await page.click('[data-page="1"]')
  const statuses = ['待办', '待开始', '进行中', '已阻塞', '待验收', '已验收', '已暂缓', '已取消']
  assert.deepEqual(await page.locator('.state-label').allTextContents(), statuses)
  assert.deepEqual(await page.locator('.legend [data-state]').allTextContents(), statuses)
  const styles = await page.locator('.bar.planned').evaluateAll((bars) =>
    bars.map((b) => {
      const key = document.querySelector('.legend [data-state="' + b.closest('[data-state]').dataset.state + '"]')
      const paint = (s) => [s.backgroundColor, s.backgroundImage, s.boxShadow].join('/')
      return [paint(getComputedStyle(b)), paint(getComputedStyle(key, '::before'))]
    }),
  )
  assert.equal(new Set(styles.map(([paint]) => paint)).size, 7)
  for (const [paint, legend] of styles) assert.equal(paint, legend)
  await page.selectOption('#status', 'Completed')
  assert.deepEqual(await page.locator('.legend [data-state]').allTextContents(), ['待验收'])
  assert.match(await page.locator('.bar.planned').getAttribute('aria-label'), /待验收/)
  await page.click('.bar.planned')
  const detailText = await page.innerText('#detail article')
  assert.match(detailText, /本任务产物[\s\S]*build\/结果.json · 指定给 T0/)
  assert.match(detailText, /上游文件[\s\S]*P01-T06 · docs\/接口约定.md · <b>字段表<\/b>/)
  for (const [width, height] of [
    [1600, 1000],
    [1024, 720],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    const dialog = page.locator('#detail')
    const box = await dialog.boundingBox()
    assert.ok(Math.abs(box.width - Math.min(width * 0.92, 860)) < 1 && box.height <= height * 0.91)
    assert.ok(
      await dialog.evaluate((el) => [el, el.querySelector('article')].every((x) => x.scrollWidth <= x.clientWidth + 1)),
    )
    const y = (await page.locator('#close').boundingBox()).y
    await page.locator('#detail article').evaluate((el) => (el.scrollTop = el.scrollHeight))
    assert.equal((await page.locator('#close').boundingBox()).y, y)
  }
  await page.click('#close')
  assert.ok(await page.locator('#detail').isHidden())
  console.log('八种状态标签、计划条与图例一致，筛选通过')
  assert.deepEqual(errors, [])
  console.log('3 views, zoom, detail, search, invalidation and recovery OK')
} finally {
  await browser?.close()
  server.close()
  fs.rmSync(dir, { recursive: true, force: true })
}
