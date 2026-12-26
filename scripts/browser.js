import { chromium } from 'playwright-core'
import { serve } from '../lib/server.js'
import { draft } from '../lib/engine.js'
import { once } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk-browser-')),
  file = path.join(dir, 'plan.json')
const p = draft()
Object.assign(p.tasks[0], { start: '2026-01-01', end: '2026-01-10' })
fs.writeFileSync(file, JSON.stringify(p))
const server = serve(() => JSON.parse(fs.readFileSync(file)), 0)
await once(server, 'listening')
let browser
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('http://127.0.0.1:' + server.address().port)
  await page.waitForSelector('.stat')
  for (const i of [1, 2, 3, 4]) {
    await page.click('[data-page="' + i + '"]')
    if (i === 1) {
      const width = async () => (await page.locator('.bar').first().boundingBox()).width
      const before = await width()
      await page.click('[data-z="2"]')
      assert.ok((await width()) > before)
    }
    await page
      .locator(i === 1 ? '.bar' : '#view [data-id]')
      .first()
      .click()
    await page.waitForSelector('dialog[open]')
    await page.click('#close')
  }
  await page.fill('input', 'T1')
  assert.equal(await page.locator('.row[data-id]').count(), 1)
  fs.writeFileSync(file, '{')
  await page.waitForSelector('#sync.red')
  assert.equal(await page.innerText('#view'), '')
  p.title = '恢复同步'
  fs.writeFileSync(file, JSON.stringify(p))
  await page.getByText('恢复同步').waitFor()
  assert.deepEqual(errors, [])
  console.log('5 views, zoom, detail, search, invalidation and recovery OK')
} finally {
  await browser?.close()
  server.close()
  fs.rmSync(dir, { recursive: true, force: true })
}
