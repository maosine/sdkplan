import { historyItem, historyList, restorePlan } from './archive.js'
import { liveFeed } from './live.js'
import http from 'node:http'
import fs from 'node:fs'
import { report, today, transitions } from './engine.js'
import { catalog, createPlan, snapshot } from './workspace.js'
import { relations, updateRelations, splitTask, addSubtask, editPhaseCode } from './relations.js'
const assets = {
  '/': ['index.html', 'text/html'],
  '/artifacts.js': ['../lib/artifacts.js', 'text/javascript'],
  '/time.js': ['../lib/time.js', 'text/javascript'],
  '/clock.js': ['clock.js', 'text/javascript'],
  '/app.js': ['app.js', 'text/javascript'],
  '/project.js': ['project.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
}
function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(body))
}
async function create(req, res, root) {
  if (req.headers.origin !== 'http://' + req.headers.host || req.headers['content-type'] !== 'application/json')
    return res.writeHead(403).end()
  const chunks = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    if (length > 8192) return res.writeHead(413).end()
    chunks.push(chunk)
  }
  try {
    const input = JSON.parse(Buffer.concat(chunks).toString())
    if (req.url === '/phase-code') return json(res, 200, editPhaseCode(root, input))
    if (req.url === '/subtask') return json(res, 201, addSubtask(root, input))
    if (req.url === '/split') return json(res, 201, splitTask(root, input))
    if (req.url === '/relations') {
      const ids = new Set(
        catalog(root)
          .filter((x) => x.plan)
          .map((x) => x.id),
      )
      return json(res, 200, updateRelations(root, input, ids))
    }
    if (req.url === '/restore') {
      restorePlan(root, input.id, input.reason)
      return json(res, 200, { id: input.id })
    }
    createPlan(input, root)
    json(res, 201, { id: input.id })
  } catch (e) {
    json(res, 400, {
      error:
        req.url === '/restore' ||
        req.url === '/relations' ||
        req.url === '/split' ||
        req.url === '/subtask' ||
        req.url === '/phase-code'
          ? e.code
            ? '无法保存，请检查名称、标识、目录和写锁'
            : e.message
          : e.code === 'EEXIST'
            ? '计划标识已使用，请换一个'
            : e.code === 'ENAME'
              ? e.message
              : e.code
                ? '无法写入计划目录'
                : '请检查计划名称、标识和模板选项',
    })
  }
}
export function serve(read, port, options = {}) {
  const { root, initial, all = false } = options
  const load = (cache) => ({
    plans: all ? catalog(root, cache, true, { auto: true }) : [snapshot('default', read)],
    history: all ? historyList(root) : [],
    relations: all ? relations(root) : undefined,
    hierarchy: all,
    taskTree: all,
    numbering: all,
    initial,
    all,
    day: today(),
    statuses: Object.keys(transitions),
  })
  const subscribe = liveFeed(options, load)
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    )
    if (req.headers.host !== '127.0.0.1:' + server.address().port) return res.writeHead(403).end()
    try {
      if (
        all &&
        req.method === 'POST' &&
        ['/plans', '/restore', '/relations', '/split', '/subtask', '/phase-code'].includes(req.url)
      )
        return await create(req, res, root)
      if (req.method !== 'GET') return res.writeHead(403).end()
      if (all && req.url.startsWith('/history/'))
        return json(res, 200, historyItem(root, decodeURIComponent(req.url.slice(9))))
      if (req.url === '/events') return subscribe(res)
      const meta = { day: today(), statuses: Object.keys(transitions) }
      if (req.url === '/plans') {
        json(res, 200, load())
      } else if (req.url === '/plan') {
        const plan = read()
        json(res, 200, { plan, metrics: report(plan), ...meta })
      } else if (Object.hasOwn(assets, req.url)) {
        const [file, type] = assets[req.url]
        const data = fs.readFileSync(new URL('../dashboard/' + file, import.meta.url))
        res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(data)
      } else res.writeHead(404).end()
    } catch (e) {
      json(res, 422, { error: '计划读取失败，请检查工作区' })
    }
  })
  server.listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port))
  return server
}
