import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { serve } from '../lib/server.js'
import { draft } from '../lib/engine.js'
test('实时推送共用单文件读取，空闲不重复读取，原子替换后恢复', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const file = path.join(dir, 'plan.json')
  const plan = draft()
  fs.writeFileSync(file, JSON.stringify(plan))
  let reads = 0
  const server = serve(
    () => {
      reads++
      return JSON.parse(fs.readFileSync(file))
    },
    0,
    { file },
  )
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/events'
  const clients = []
  t.after(() => {
    for (const c of clients) c.abort()
    server.closeAllConnections()
    server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  async function connect() {
    const controller = new AbortController()
    clients.push(controller)
    const res = await fetch(url, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]) })
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffer = ''
    return async () => {
      while (true) {
        while (!buffer.includes('\n\n')) {
          const { done, value } = await reader.read()
          assert.ok(!done)
          buffer += value
        }
        const end = buffer.indexOf('\n\n'),
          line = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        if (line.startsWith('data: ')) return JSON.parse(line.slice(6)).plans[0]
      }
    }
  }
  const first = await connect(),
    second = await connect()
  assert.deepEqual(await first(), await second())
  await wait(1600)
  assert.equal(reads, 1)
  fs.writeFileSync(file, '{')
  assert.ok((await first()).error)
  assert.ok((await second()).error)
  plan.title = '替换后'
  fs.writeFileSync(file + '.tmp', JSON.stringify(plan))
  fs.renameSync(file + '.tmp', file)
  assert.equal((await first()).plan.title, '替换后')
  assert.equal((await second()).plan.title, '替换后')
})
