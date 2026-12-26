import http from 'node:http'
import fs from 'node:fs'
import { report, today, transitions } from './engine.js'
export function serve(read, port) {
  const assets = {
    '/': ['index.html', 'text/html'],
    '/app.js': ['app.js', 'text/javascript'],
    '/style.css': ['style.css', 'text/css'],
  }
  const server = http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    )
    if (req.headers.host !== '127.0.0.1:' + server.address().port || req.method !== 'GET') {
      res.writeHead(403).end()
      return
    }
    try {
      if (req.url === '/plan') {
        const plan = read(),
          metrics = report(plan)
        res
          .writeHead(200, { 'Content-Type': 'application/json' })
          .end(JSON.stringify({ plan, metrics, day: today(), statuses: Object.keys(transitions) }))
      } else if (Object.hasOwn(assets, req.url)) {
        const [file, type] = assets[req.url]
        const data = fs.readFileSync(new URL('../dashboard/' + file, import.meta.url))
        res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(data)
      } else res.writeHead(404).end()
    } catch (e) {
      res.writeHead(422, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: e.message }))
    }
  })
  server.listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port))
  return server
}
