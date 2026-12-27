import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { draft, kit, report, change, validate, reviseTime } from './lib/engine.js'
import {
  autoEstimate,
  creationTime,
  calibrate,
  catalog,
  listActive,
  planFile,
  checkedRead,
  managedPlan,
} from './lib/workspace.js'
import { archivePlan, restorePlan, historyList, historyItem, lifecycle, terminal } from './lib/archive.js'
import { register, readArchive } from './lib/names.js'
import { checkpoint } from './lib/history.js'
import { legacy, hasLegacy, ensureWorkspace } from './lib/storage.js'
import { migrate } from './lib/migrate.js'
import { adapt, targets } from './lib/adapter.js'
import { splitTask, guard, linkStatus, syncParent, relations, updateRelations } from './lib/relations.js'
const args = [],
  opt = {}
try {
  const argv = process.argv.slice(2)
  while (argv.length) {
    const a = argv.shift()
    if (!a.startsWith('--')) args.push(a)
    else if (a === '--history') opt.history = true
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
        '--child',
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
  if (opt.child && cmd !== 'split') throw Error('--child 仅用于 split')
  if (opt.name && (!['plan', 'init', 'rename'].includes(cmd) || opt.file))
    throw Error('--name 仅用于按标识创建计划或改名')
  if (opt.history && cmd !== 'plans') throw Error('--history 仅用于 plans')
  if (['restore', 'archive', 'history'].includes(cmd) && opt.file) throw Error('归档操作仅支持工作区计划标识')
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
  if (
    opt.dry &&
    ![
      'adapter',
      'init',
      'plan',
      'update',
      'rename',
      'estimate',
      'schedule',
      'archive',
      'restore',
      'split',
      'sync',
    ].includes(cmd)
  )
    throw Error('该命令不支持 --dry-run')
  if (opt.cascade && (cmd !== 'update' || b !== 'In Progress')) throw Error('--cascade 仅用于任务返工')
  if (cmd === 'doctor' && a && !Object.hasOwn(targets, a)) throw Error('未知入口 ' + a)
  if (cmd === 'adapter' && (opt.file || opt.plan)) throw Error('入口面向整个工作区，请移除 --file 或 --plan')
  if (cmd === 'update' && opt.evidence && b !== 'Verified')
    throw Error('仅转入 Verified 时可提交 --evidence，其他状态请用 --reason')
  if (cmd === 'update' && args.length !== 3) throw Error('请指定任务编号和完整状态，含空格的状态需要加引号')
  const out = (x) => console.log(typeof x === 'string' ? x : JSON.stringify(x, null, 2))
  const archived = readArchive(workspace)
  const chosen = opt.plan ?? 'default'
  const inArchive = archived.has(chosen) && !opt.file
  const relArchive = path.relative(path.join(workspace, 'archive'), file)
  if (edits && ((!relArchive.startsWith('..' + path.sep) && !path.isAbsolute(relArchive)) || inArchive))
    throw Error('历史计划只读，请先 restore --plan 标识 --reason 原因')
  if (inArchive && !opt.plan && ['status', 'next', 'validate'].includes(cmd))
    throw Error('默认计划已归档，请运行 plans 选择当前计划')
  const read = () =>
    inArchive && opt.plan
      ? historyItem(workspace, chosen).plan
      : checkedRead(cmd === 'dashboard' && !opt.file ? planFile(opt.plan, workspace) : file, workspace, !opt.dry)
  function write(p, create, original) {
    const id = managedPlan(file, workspace)
    if (create) p.createdAt ??= new Date().toISOString()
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
    return { file, id, p }
  }
  switch (cmd) {
    case 'horizon': {
      if (!opt.plan || inArchive || !['roadmap', 'execution', 'unset'].includes(a) || b)
        throw Error('请指定 horizon roadmap|execution|unset --plan 当前计划')
      read()
      const state = relations(workspace)
      const old = state.rows?.find((r) => r.id === chosen)
      out(
        updateRelations(
          workspace,
          {
            id: chosen,
            revision: state.revision,
            parent: old?.parent || '',
            depends: old?.depends || [],
            horizon: a === 'unset' ? '' : a,
          },
          new Set([chosen]),
        ),
      )
      break
    }
    case 'split':
      if (!opt.plan || !opt.child || !a || b || inArchive)
        throw Error('请指定 split 任务编号 --plan 当前计划 --child 子计划标识 --title 中文名称')
      out(splitTask(workspace, { parent: chosen, task: a, id: opt.child, title: opt.title }, !!opt.dry))
      break
    case 'sync':
      if (!opt.plan) throw Error('请指定子计划 --plan 标识')
      out(syncParent(workspace, chosen, opt.dry) || '无需同步')
      break
    case 'rename': {
      if (!opt.plan || !opt.name) throw Error('改名请指定 --plan 标识 --name 中文文件名')
      const target = register(workspace, opt.plan, opt.name, undefined, opt.dry)
      out({ preview: !!opt.dry, id: opt.plan, from: file, to: target })
      break
    }
    case 'history':
      out(opt.plan ? historyItem(workspace, opt.plan) : historyList(workspace))
      break
    case 'restore':
      if (!opt.plan) throw Error('请指定 --plan 标识')
      out(restorePlan(workspace, opt.plan, opt.reason, opt.dry))
      break
    case 'archive': {
      if (opt.plan) {
        out(archivePlan(workspace, chosen, opt.dry, true))
        break
      }
      const rows = catalog(workspace, undefined, false)
      const changes = []
      for (const row of rows) {
        if (row.error) {
          changes.push({ id: row.id, error: row.error })
          process.exitCode = 1
          continue
        }
        if (terminal(row.state)) changes.push(archivePlan(workspace, row.id, opt.dry))
      }
      out(changes)
      break
    }
    case 'plans': {
      if (opt.history) {
        out(historyList(workspace))
        break
      }
      const rows = listActive(workspace)
      out(rows.map(({ samples, ...entry }) => entry))
      if (rows.some((x) => x.error)) process.exitCode = 1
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
          if (write(p, true)) out(file)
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
      const p = read(),
        r = report(p)
      const managed = !inArchive && managedPlan(file, workspace)
      if (managed && cmd !== 'validate') {
        const links = linkStatus(workspace, managed)
        if (links.source || links.waiting.length || links.children.length || links.horizon) r.links = links
        if (links.waiting.length) r.next = []
        else r.next = r.next.filter((t) => !links.children.some((c) => c.task === t.id && !c.passed))
      }
      if (cmd === 'validate' && !inArchive && terminal(lifecycle(p, r))) {
        const id = managedPlan(file, workspace)
        if (id) archivePlan(workspace, id)
      }
      out(cmd === 'next' ? r.next : cmd === 'validate' ? { valid: true, warnings: r.warnings } : r)
      break
    }
    case 'estimate':
    case 'schedule':
    case 'update': {
      const edit = () => {
        const plan = read()
        const managed = managedPlan(file, workspace)
        if (cmd === 'update' && managed) guard(workspace, managed, a, b)
        plan.createdAt ??= creationTime(plan, file)
        if (cmd === 'estimate' && b === 'auto') {
          if (!managedPlan(file, workspace)) throw Error('自动校准仅支持工作区内的计划')
          return autoEstimate(plan, a, workspace, opt)
        }
        return cmd === 'update' ? change(plan, a, b, opt) : reviseTime(plan, cmd, a, b, opt)
      }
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
      let saved
      try {
        const original = fs.readFileSync(file, 'utf8')
        saved = write(edit(), false, original)
      } finally {
        fs.closeSync(fd)
        fs.unlinkSync(lock)
      }
      if (saved.id && terminal(lifecycle(saved.p, report(saved.p)))) {
        try {
          out(archivePlan(workspace, saved.id))
        } catch (e) {
          if (readArchive(workspace).has(saved.id)) out('已归档 ' + saved.id)
          else throw Error('状态已保存，自动归档失败，请运行 archive 重试。' + e.message)
        }
      } else {
        if (saved.id && cmd === 'update' && b === 'In Progress') {
          try {
            syncParent(workspace, saved.id)
          } catch (e) {
            throw Error('任务已保存，父任务同步失败，请运行 sync --plan ' + saved.id + '。' + e.message)
          }
        }
        out(file)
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
        if (!plans.length && !archived.size) throw Error('工作区没有计划，请先创建计划')
        out('历史计划 ' + archived.size + ' 份')
        for (const [id, entry] of archived)
          if (!fs.existsSync(path.join(workspace, entry.file))) {
            out(id + ' 归档文件缺失')
            process.exitCode = 1
          }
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
        'node sdkplan/cli.js [--plan 标识] migrate|plans [--history]|history [--plan 标识]|archive [--plan 标识] [--dry-run]|restore --plan 标识 --reason 原因 [--dry-run]|init|plan [new|software-site|existing|feature|global|fix] [L1|L2|L3] [--title 名称] [--name 中文文件名] | split TASK --child ID --title 中文名称 | sync | horizon roadmap|execution|unset | rename --plan 标识 --name 中文文件名 [--dry-run] | validate | status | next | estimate ID MINUTES|auto | schedule --at ISO_TIME | update ID STATUS [--cascade] [--reason TEXT] [--evidence TEXT] | adapter install|update|remove claude|codex|deepseek [--dry-run] | doctor | dashboard [--port N] [--root DIR] [--file FILE]',
      )
      if (cmd && cmd !== 'help') process.exitCode = 1
  }
} catch (e) {
  console.error('SDKPLAN: ' + e.message)
  process.exitCode = 1
}
