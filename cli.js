import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { draft, kit, report, change, validate, reviseTime } from './lib/engine.js'
import { calibrate, catalog, planFile, checkedRead, managedPlan } from './lib/workspace.js'
import { register } from './lib/names.js'
import { checkpoint } from './lib/history.js'
import { legacy, hasLegacy, ensureWorkspace } from './lib/storage.js'
import { migrate } from './lib/migrate.js'
import { adapt, targets } from './lib/adapter.js'
const args = [],
  opt = {}
try {
  const argv = process.argv.slice(2)
  while (argv.length) {
    const a = argv.shift()
    if (!a.startsWith('--')) args.push(a)
    else if (a === '--dry-run') opt.dry = true
    else if (a === '--cascade') opt.cascade = true
    else if (
      [
        '--plan',
        '--root',
        '--file',
        '--port',
        '--at',
        '--title',
        '--name',
        '--reason',
        '--evidence',
        '--example',
      ].includes(a) &&
      argv.length &&
      !argv[0].startsWith('--') &&
      argv[0].trim()
    )
      opt[a.slice(2)] = argv.shift()
    else throw Error('未知或缺值参数 ' + a)
  }
  if (opt.plan !== undefined && opt.file !== undefined) throw Error('--plan 与 --file 不可同时使用')
  const [cmd, a, b] = args,
    root = path.resolve(opt.root || path.dirname(kit)),
    workspace = path.join(root, '.sdkplan')
  if (opt.name && (!['plan', 'init', 'rename'].includes(cmd) || opt.file))
    throw Error('--name 仅用于按标识创建计划或改名')
  const edits = ['update', 'estimate', 'schedule'].includes(cmd)
  if (opt.at && cmd !== 'schedule') throw Error('--at 仅用于 schedule')
  if ((cmd === 'estimate' && args.length !== 3) || (cmd === 'schedule' && args.length !== 1))
    throw Error('请使用 estimate 任务编号 分钟数 或 schedule --at 带时区时间')
  if (cmd === 'migrate') {
    if (opt.file || opt.plan) throw Error('迁移面向整个工作区，不能指定单份计划')
    console.log(JSON.stringify(migrate(legacy, workspace, opt.dry), null, 2))
    process.exit(0)
  }
  if (!opt.file && cmd !== 'help' && cmd && root === path.dirname(kit) && hasLegacy())
    throw Error('检测到旧工作区，请停止旧面板后执行 migrate --dry-run 和 migrate')
  const file = path.resolve(opt.file || planFile(opt.plan, workspace))
  if ((edits || cmd === 'plan' || cmd === 'init') && file.startsWith(legacy + path.sep))
    throw Error('请使用业务项目 .sdkplan 目录，不要写入旧工具工作区')
  if (opt.dry && !['adapter', 'init', 'plan', 'update', 'rename', 'estimate', 'schedule'].includes(cmd))
    throw Error('该命令不支持 --dry-run')
  if (opt.cascade && (cmd !== 'update' || b !== 'In Progress')) throw Error('--cascade 仅用于任务返工')
  if (cmd === 'doctor' && a && !Object.hasOwn(targets, a)) throw Error('未知入口 ' + a)
  if (cmd === 'adapter' && (opt.file || opt.plan)) throw Error('入口面向整个工作区，请移除 --file 或 --plan')
  if (cmd === 'update' && opt.evidence && b !== 'Verified')
    throw Error('仅转入 Verified 时可提交 --evidence，其他状态请用 --reason')
  if (cmd === 'update' && args.length !== 3) throw Error('请指定任务编号和完整状态，含空格的状态需要加引号')
  const out = (x) => console.log(typeof x === 'string' ? x : JSON.stringify(x, null, 2))
  const read = () =>
    checkedRead(cmd === 'dashboard' && !opt.file ? planFile(opt.plan, workspace) : file, workspace, !opt.dry)
  function write(p, create, original) {
    const id = managedPlan(file, workspace)
    if (create && fs.existsSync(file)) throw Error('计划已存在，禁止覆盖')
    if (id) checkpoint(workspace, id, p, false)
    else validate(p)
    if (opt.dry) return out({ preview: true, file, plan: p })
    if (id) ensureWorkspace(workspace)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const data = JSON.stringify(p, null, 2) + '\n'
    if (create) fs.writeFileSync(file, data, { flag: 'wx' })
    else {
      const tmp = file + '.' + randomUUID() + '.tmp'
      try {
        fs.writeFileSync(tmp, data, { flag: 'wx', mode: fs.statSync(file).mode })
        if (original !== fs.readFileSync(file, 'utf8')) throw Error('计划已被其他操作修改，请重读后重试')
        fs.renameSync(tmp, file)
      } finally {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
      }
    }
    if (id) checkpoint(workspace, id, p)
    out(file)
  }
  switch (cmd) {
    case 'rename': {
      if (!opt.plan || !opt.name) throw Error('改名请指定 --plan 标识 --name 中文文件名')
      const target = register(workspace, opt.plan, opt.name, undefined, opt.dry)
      out({ preview: !!opt.dry, id: opt.plan, from: file, to: target })
      break
    }
    case 'plans': {
      const plans = catalog(workspace)
      out(
        plans.map(({ id, file, error, plan, metrics }) =>
          error
            ? { id, file, error }
            : {
                id,
                file,
                title: plan.title,
                total: metrics.total,
                verified: metrics.verified,
                blocked: metrics.blocked,
              },
        ),
      )
      if (plans.some((x) => x.error)) process.exitCode = 1
      break
    }
    case 'init':
    case 'plan': {
      let p = draft(opt.example || a, b, opt.title)
      if (opt.example) p = JSON.parse(fs.readFileSync(path.join(kit, 'examples', opt.example + '.json'), 'utf8'))
      let id = opt.plan || 'default',
        name = opt.name
      if (opt.file) {
        const rel = path.relative(workspace, file)
        if (rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
          write(p, true)
          break
        }
        const dir = path.dirname(file)
        if (!file.endsWith('.json') || (dir !== workspace && dir !== path.join(workspace, 'plans')))
          throw Error('请使用 .sdkplan/中文名称.json 或 .sdkplan/plans/中文名称.json')
        name = path.basename(file, '.json')
        if (dir !== workspace) id = name
      }
      if (!opt.example) calibrate(p, workspace)
      const target = register(workspace, id, name, p, opt.dry)
      out(opt.dry ? { preview: true, file: target, plan: p } : target)
      break
    }
    case 'validate':
    case 'status':
    case 'next': {
      const r = report(read())
      out(cmd === 'next' ? r.next : cmd === 'validate' ? { valid: true, warnings: r.warnings } : r)
      break
    }
    case 'estimate':
    case 'schedule':
    case 'update': {
      const edit = () => (cmd === 'update' ? change(read(), a, b, opt) : reviseTime(read(), cmd, a, b, opt))
      if (
        !opt.file &&
        !opt.plan &&
        fs.existsSync(path.join(workspace, 'plans')) &&
        fs.readdirSync(path.join(workspace, 'plans')).some((x) => x.endsWith('.json'))
      )
        throw Error('多计划工作区请指定 --plan 标识，默认计划使用 --plan default')
      if (opt.dry) {
        write(edit())
        break
      }
      const lock = file + '.lock'
      const fd = fs.openSync(lock, 'wx')
      try {
        const original = fs.readFileSync(file, 'utf8')
        write(edit(), false, original)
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
      if ((opt.file || opt.plan) && fs.existsSync(file + '.lock')) {
        out('检测到写锁')
        process.exitCode = 1
      }
      if (!opt.file && !opt.plan) {
        const plans = catalog(workspace)
        if (!plans.length) throw Error('工作区没有计划，请先创建计划')
        for (const x of plans) {
          if (!x.error && fs.existsSync(planFile(x.id, workspace) + '.lock')) {
            out(x.id + ' 检测到写锁')
            process.exitCode = 1
          }
          out({ id: x.id, error: x.error, warnings: x.metrics?.warnings })
          if (x.error) process.exitCode = 1
        }
      } else out(report(read()))
      break
    }
    case 'dashboard': {
      const { serve } = await import('./lib/server.js')
      serve(read, Number(opt.port ?? 4173), { all: !opt.file, initial: opt.plan, file, root: workspace })
      break
    }
    default:
      out(
        'node sdkplan/cli.js [--plan 标识] migrate|plans|init|plan [new|existing|feature|global|fix] [L1|L2|L3] [--title 名称] [--name 中文文件名] | rename --plan 标识 --name 中文文件名 [--dry-run] | validate | status | next | estimate ID MINUTES | schedule --at ISO_TIME | update ID STATUS [--cascade] [--reason TEXT] [--evidence TEXT] | adapter install|update|remove claude|codex|deepseek [--dry-run] | doctor | dashboard [--port N] [--root DIR] [--file FILE]',
      )
      if (cmd && cmd !== 'help') process.exitCode = 1
  }
} catch (e) {
  console.error('SDKPLAN: ' + e.message)
  process.exitCode = 1
}
