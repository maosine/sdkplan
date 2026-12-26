import fs from 'node:fs'
import path from 'node:path'
import { workspace } from './workspace.js'
import { today } from './engine.js'

// Watch directories so atomic replacements and new plans are both visible.
function sources({ all, root = workspace, file }) {
  if (!all) return file ? [[path.dirname(file), (name) => name === path.basename(file)]] : []
  return [
    [root, (name) => name.endsWith('.json') || name === 'plans' || name === 'archive'],
    [path.join(root, 'plans'), (name) => name.endsWith('.json')],
    [path.join(root, 'archive'), (name) => name === '归档索引.json'],
  ]
}
function attributes(file) {
  try {
    const stat = fs.lstatSync(file, { bigint: true })
    return [String(stat.ino), String(stat.size), String(stat.mtimeNs), String(stat.ctimeNs)]
  } catch {
    return null
  }
}
export function liveFeed(options, load) {
  const clients = new Set(),
    watchers = new Map(),
    dirs = sources(options)
  const cache = new Map()
  let pending, timer, previous, body, day
  function changed() {
    if (!pending) pending = setTimeout(() => sync(true), 45)
  }
  function inspect() {
    const state = [today()]
    for (const [dir, accept] of dirs) {
      const info = attributes(dir)
      const old = watchers.get(dir)
      if (old && old.id !== info?.[0]) {
        old.watcher.close()
        watchers.delete(dir)
      }
      if (!info) continue
      try {
        if (fs.lstatSync(dir).isSymbolicLink()) continue
        if (!watchers.has(dir)) {
          const watcher = fs.watch(dir, { persistent: false }, (_, name) => {
            if (!name || accept(name)) {
              if (!name || name === 'plans' || name === '计划索引.json') cache.clear()
              else
                for (const [id, entry] of cache) if (path.basename(entry.result.file || '') === name) cache.delete(id)
              changed()
            }
          })
          watcher.on('error', () => {
            watcher.close()
            watchers.delete(dir)
            changed()
          })
          watchers.set(dir, { watcher, id: info[0] })
        }
      } catch {
        /* Metadata checks remain available on filesystems without notifications. */
      }
      try {
        for (const name of fs.readdirSync(dir).filter(accept).sort())
          state.push([dir, name, attributes(path.join(dir, name))])
      } catch {
        state.push([dir, 'unavailable'])
      }
    }
    return JSON.stringify(state)
  }
  function sync(force = false) {
    force = force || Boolean(pending)
    clearTimeout(pending)
    pending = null
    const stamp = inspect()
    if (!force && stamp === previous) return
    previous = stamp
    let next
    try {
      if (day !== today()) {
        day = today()
        cache.clear()
      }
      next = JSON.stringify(load(cache))
    } catch {
      next = JSON.stringify({ error: '计划读取失败，请检查工作区' })
      previous = null
    }
    if (next === body) return
    body = next
    for (const res of clients) res.write('data: ' + body + '\n\n')
  }
  function tick() {
    sync()
    for (const res of clients) res.write(': heartbeat\n\n')
  }
  function stop() {
    clearTimeout(pending)
    clearInterval(timer)
    pending = timer = previous = body = null
    for (const { watcher } of watchers.values()) watcher.close()
    watchers.clear()
    cache.clear()
  }
  return (res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    })
    res.write('retry: 1000\n\n')
    sync()
    clients.add(res)
    res.write('data: ' + body + '\n\n')
    if (!timer) timer = setInterval(tick, 15000)
    res.on('close', () => {
      clients.delete(res)
      if (!clients.size) stop()
    })
  }
}
