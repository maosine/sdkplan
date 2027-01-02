// CLI projections only. Delivery, visibility and file safety stay in the shared reports.
import { artifactReport } from './artifact-files.js'

function integer(value, name, min, max) {
  const n = Number(value)
  if (!/^(0|[1-9][0-9]*)$/.test(value) || !Number.isSafeInteger(n) || n < min || n > max)
    throw Error('--' + name + ' 必须为 ' + min + ' 到 ' + max + ' 的整数')
  return n
}

export function queryOptions(command, id, options) {
  const { compact, direct, issues, from, limit, offset } = options
  if (compact && !['next', 'status', 'artifacts'].includes(command))
    throw Error('--compact 仅用于 next、status 或 artifacts')
  const filtered = direct || issues || from || limit || offset
  if (filtered && command !== 'artifacts')
    throw Error('--direct、--issues、--from、--limit 和 --offset 仅用于 artifacts')
  if (direct && !id) throw Error('--direct 需要指定接收任务')
  return {
    compact: Boolean(compact || filtered),
    direct,
    issues,
    from,
    limit: integer(limit ?? '10', 'limit', 1, 100),
    offset: integer(offset ?? '0', 'offset', 0, Number.MAX_SAFE_INTEGER),
  }
}

function counts(files) {
  const result = { total: files.length, present: 0, missing: 0, unsafe: 0, unavailable: 0 }
  for (const file of files) result[file.state]++
  return result
}

export function attachFiles(next, tasks, root, compact) {
  if (!next.length || !tasks.some((t) => t.artifacts?.length)) return
  const report = artifactReport(tasks, root)
  for (const task of next) {
    const { inputs, outputs } = report.taskFiles(task.id)
    if (!inputs.length && !outputs.length) continue
    if (compact) task.artifactSummary = { inputs: counts(inputs), outputs: counts(outputs) }
    else {
      if (inputs.length) task.inputs = inputs
      if (outputs.length) task.outputs = outputs
    }
  }
}

export function compactStatus(report) {
  const { codes, quality, backlog, timing, ...summary } = report
  const { byId, ...totals } = timing
  return { ...summary, timing: totals, qualityIssues: quality.issues.length, backlogCount: backlog.length }
}

// Page one ordered stream, not each source separately. A handoff can have the
// same path from two different producers; keep both provenance records.
export function artifactPage(tasks, report, id, query, resolve) {
  const { direct, issues, offset, limit } = query
  const from = query.from && resolve(query.from)
  if (from && !tasks.some((t) => t.id === from)) throw Error('未知来源任务 ' + from)
  const files = []
  let total = 0
  for (const file of report.entries(id, from, direct)) {
    if (issues && report.inspect(file).state === 'present') continue
    if (total >= offset && files.length < limit) files.push(report.inspect(file))
    total++
  }
  const nextOffset = total > offset + files.length ? offset + files.length : null
  return { id, total, offset, limit, nextOffset, files }
}
