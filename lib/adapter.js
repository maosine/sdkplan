import { privateDir } from './storage.js'
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
export const targets = { claude: 'CLAUDE.md', codex: 'AGENTS.md', deepseek: 'SDKPLAN-DSH.md' }
const hash = (s) => createHash('sha256').update(s).digest('hex')
export function adapt(root, kit, action, name, dry = false) {
  if (!Object.hasOwn(targets, name) || !['install', 'update', 'remove', 'doctor'].includes(action))
    throw Error('adapter install|update|remove claude|codex|deepseek')
  const file = path.join(root, targets[name]),
    stat = fs.lstatSync(file, { throwIfNoEntry: false })
  if (stat && !stat.isFile()) throw Error('拒绝修改链接或特殊文件 ' + file)
  const raw = stat ? fs.readFileSync(file) : Buffer.alloc(0),
    old = raw.toString()
  if (!raw.equals(Buffer.from(old))) throw Error('需要 UTF-8')
  const prefix = path.relative(root, kit).replaceAll('\\', '/') || '.'
  const body =
    'SDKPLAN 1.0 · ' +
    name +
    '\n制定或执行开发计划前，先读取 ' +
    prefix +
    '/CORE.md。先运行 plans 只看当前摘要，仅打开匹配计划，独立需求用 plan --plan 标识创建。验收通过或全部取消自动归档。不要扫描 archive、.history 和 backups，仅在回顾或返工时用 plans --history 查摘要，history --plan 标识看指定记录，返工先 restore --plan 标识 --reason 原因。计划文件用中文命名，创建时传 --title 中文名称，按 plans 输出在 .sdkplan/ 下定位文件。改名用 rename --plan 标识 --name 中文文件名，保留计划索引.json。\n按 WBS 核对范围，复杂交付用 subtask 或 tree 拆到可独立验证的末级任务，独立归档用 split。远期保留目标，建计划、阶段切换、范围变化及验收失败时运行 quality 复核并细化近期工作。优先执行末级任务，父项只估自身集成工作，逐层凭独立证据验收。\n在项目根目录执行 node "' +
    prefix +
    '/cli.js" 的 next --compact、status --compact、update 和 validate 命令，均带 --root . 和 --plan 标识。按 AI 实际执行和测试耗时估算，先用 estimate 任务编号 auto --dry-run 参考同阶段历史或初值，按改动与验证成本逐项用 estimate 任务编号 分钟数 复核。每项实际开工前及恢复时立即 update 到 In Progress，禁止完工后批量补登记，外部等待转 Blocked，交付转 Completed，返工继续计时。无证据不能 Verified。\n普通任务默认不另写 Markdown 报告，验收证据记入任务，长期规则优先更新已有文档。开工及恢复前用 artifacts 任务编号 --direct 查看直接交接，异常用 --issues，按需查 --from 来源编号 和对应章节，交付前用 artifact 任务编号 相对路径 --description 用途 登记供后续复用的文件。无前置关系时可加 --for 使用任务编号。禁止登记敏感资料。'
  const re = /<!-- SDKPLAN:([a-f0-9]+):(new|append) -->\r?\n([\s\S]*?)\r?\n<!-- \/SDKPLAN -->/
  const m = re.exec(old)
  if (
    (old.match(/<!-- \/?SDKPLAN/g) || []).length !== (m ? 2 : 0) ||
    (m && hash(m[3].replaceAll('\r\n', '\n')) !== m[1])
  )
    throw Error(file + ' 标记损坏或用户修改，请手动合并')
  if (action === 'doctor') return !m ? 'absent' : m[3].replaceAll('\r\n', '\n') === body ? 'ok' : 'outdated'
  if (action === 'remove' && !m) return 'absent'
  const nl = old.includes('\r\n') ? '\r\n' : '\n'
  const block = (
    '<!-- SDKPLAN:' +
    hash(body) +
    ':' +
    (m?.[2] ?? (stat ? 'append' : 'new')) +
    ' -->\n' +
    body +
    '\n<!-- /SDKPLAN -->'
  ).replaceAll('\n', nl)
  const before = m ? old.slice(0, m.index) : old,
    after = m ? old.slice(m.index + m[0].length) : ''
  const next =
    action === 'remove'
      ? before.replace(/\r?\n$/, '') + after
      : m
        ? before + block + after
        : old + (old ? nl : '') + block
  if (next === old) return 'unchanged'
  if (action === 'install' && m) throw Error('已有入口，请用 update')
  if (dry) return 'dry-run ' + action + ' ' + file
  if (stat) {
    const dir = privateDir(path.join(root, '.sdkplan'), 'backups')
    fs.writeFileSync(path.join(dir, targets[name] + '.' + randomUUID()), raw, { flag: 'wx', mode: 0o600 })
  }
  if (stat && !fs.readFileSync(file).equals(raw)) throw Error('配置已被修改，请重读后重试')
  if (!stat) fs.writeFileSync(file, next, { flag: 'wx' })
  else if (!next && m?.[2] === 'new') fs.unlinkSync(file)
  else {
    const tmp = file + '.' + randomUUID() + '.tmp'
    fs.writeFileSync(tmp, next, { mode: stat.mode, flag: 'wx' })
    fs.renameSync(tmp, file)
  }
  return action + ' ' + file
}
