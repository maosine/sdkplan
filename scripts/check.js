import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { validate } from '../lib/engine.js'
for (const dir of ['lib', 'dashboard', 'scripts', 'tests', '.']) {
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js')))
    execFileSync(process.execPath, ['--check', dir + '/' + f])
}
for (const file of fs.readdirSync('examples')) validate(JSON.parse(fs.readFileSync('examples/' + file)))
for (const file of ['README.md', 'CORE.md', 'FAQ.md', 'CHANGELOG.md', 'docs/release.md']) {
  for (const m of fs.readFileSync(file, 'utf8').matchAll(/\]\(([^)]+)\)/g))
    if (!m[1].startsWith('https://') && !fs.existsSync(m[1])) throw Error('missing ' + m[1])
}
console.log('Source syntax, plans and local links OK')
