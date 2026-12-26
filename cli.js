import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { draft, kit, report, change, validate } from './lib/engine.js'
import { catalog, planFile, readPlan } from './lib/workspace.js'
import { adapt, targets } from './lib/adapter.js'
const args = [],
  opt = {}
try {
  const argv = process.argv.slice(2)
  while (argv.length) {
    const a = argv.shift()
    if (!a.startsWith('--')) args.push(a)
    else if (a === '--dry-run') opt.dry = true
    else if (
      ['--plan', '--root', '--file', '--port', '--title', '--reason', '--evidence', '--example'].includes(a) &&
      argv.length
    )
      opt[a.slice(2)] = argv.shift()
    else throw Error('未知或缺值参数 ' + a)
  }
  if (opt.plan !== undefined && opt.file !== undefined) throw Error('--plan 与 --file 不可同时使用')
  const [cmd, a, b] = args,
    root = path.resolve(opt.root || path.dirname(kit)),
    file = path.resolve(opt.file || planFile(opt.plan))
  const out = (x) => console.log(typeof x === 'string' ? x : JSON.stringify(x, null, 2))
  const read = () => readPlan(file)
  function write(p, create) {
    validate(p)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const data = JSON.stringify(p, null, 2) + '\n'
    if (create) fs.writeFileSync(file, data, { flag: 'wx' })
    else {
      const tmp = file + '.' + randomUUID() + '.tmp'
      fs.writeFileSync(tmp, data, { flag: 'wx' })
      fs.renameSync(tmp, file)
    }
    out(file)
  }
  switch (cmd) {
    case 'plans': {
      const plans = catalog()
      out(
        plans.map(({ id, error, plan, metrics }) =>
          error
            ? { id, error }
            : { id, title: plan.title, total: metrics.total, verified: metrics.verified, blocked: metrics.blocked },
        ),
      )
      if (plans.some((x) => x.error)) process.exitCode = 1
      break
    }
    case 'init':
    case 'plan': {
      let p = draft(opt.example || a, b, opt.title)
      if (opt.example) p = JSON.parse(fs.readFileSync(path.join(kit, 'examples', opt.example + '.json'), 'utf8'))
      write(p, true)
      break
    }
    case 'validate':
    case 'status':
    case 'next': {
      const r = report(read())
      out(cmd === 'next' ? r.next : cmd === 'validate' ? { valid: true, warnings: r.warnings } : r)
      break
    }
    case 'update': {
      const lock = file + '.lock'
      const fd = fs.openSync(lock, 'wx')
      try {
        write(change(read(), a, b, opt))
      } finally {
        fs.closeSync(fd)
        fs.unlinkSync(lock)
      }
      break
    }
    case 'adapter':
      out(adapt(root, kit, a, b, opt.dry))
      break
    case 'doctor': {
      out({ root, kit, file, node: process.version })
      for (const name of Object.keys(targets)) {
        try {
          const state = adapt(root, kit, 'doctor', name)
          out(name + ' ' + state)
          if (state === 'outdated' || (a === name && state !== 'ok')) process.exitCode = 1
        } catch (e) {
          out(e.message)
          process.exitCode = 1
        }
      }
      if (fs.existsSync(path.join(root, 'AGENTS.override.md'))) out('注意 AGENTS.override.md 可能遮蔽入口')
      if (fs.existsSync(file + '.lock')) out('检测到写锁')
      out(report(read()))
      break
    }
    case 'dashboard': {
      const { serve } = await import('./lib/server.js')
      serve(read, Number(opt.port ?? 4173), { all: !opt.file, initial: opt.plan, file })
      break
    }
    default:
      out(
        'node sdkplan/cli.js [--plan 标识] plans|init|plan [new|existing|feature|global|fix] [L1|L2|L3] | validate | status | next | update ID STATUS [--reason TEXT] [--evidence TEXT] | adapter install|update|remove claude|codex|deepseek [--dry-run] | doctor | dashboard [--port N] [--root DIR] [--file FILE]',
      )
      if (cmd && cmd !== 'help') process.exitCode = 1
  }
} catch (e) {
  console.error('SDKPLAN: ' + e.message)
  process.exitCode = 1
}
