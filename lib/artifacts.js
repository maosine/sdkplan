// Shared with the dashboard. The plan stores only project-relative metadata.
import { deliveryEdges } from './time.js'

export function checkArtifactPath(value) {
  const parts = value.split('/')
  const invalid = (part) =>
    !part ||
    part !== part.trim() ||
    part.endsWith('.') ||
    /^(?:\.git|\.sdkplan|\.env(?:\..*)?|\.ssh|\.npmrc|\.netrc)$/i.test(part)
  if (/[\\:\x00-\x1f\x7f]/.test(value) || value.startsWith('~/') || parts.some(invalid))
    throw Error('产物必须使用项目内相对文件路径，禁止越界、私有目录和敏感配置')
}

export function validateArtifacts(tasks, index) {
  for (const task of tasks) {
    if (!task.artifacts) continue
    checkFiles(task, index)
  }
}

function checkFiles(task, index) {
  const paths = new Set()
  for (const file of task.artifacts ?? []) {
    checkArtifactPath(file.path)
    if (paths.has(file.path)) throw Error(task.id + ' 产物路径重复')
    paths.add(file.path)
    for (const id of file.consumers ?? []) {
      if (!index.has(id) || id === task.id) throw Error(task.id + ' 产物使用任务无效 ' + id)
    }
  }
}

// Follow the same upstream edges as delivery, including children at integration.
// Stop at unverified work so rework cannot silently hand off an old result.
export function artifactIndex(tasks) {
  const index = new Map(tasks.map((t) => [t.id, t]))
  const edges = deliveryEdges(tasks)
  const shared = new Map()
  for (const task of tasks) {
    if (task.status !== 'Verified') continue
    for (const file of task.artifacts ?? []) {
      for (const consumer of file.consumers ?? []) {
        if (!shared.has(consumer)) shared.set(consumer, [])
        shared.get(consumer).push({ from: task.id, ...file })
      }
    }
  }
  return function inputs(id, direct = false) {
    if (!index.has(id)) throw Error('未知任务 ' + id)
    const seen = new Set([id])
    const pending = [...edges.get(id)]
    const result = []
    for (const from of pending) {
      if (seen.has(from)) continue
      seen.add(from)
      const source = index.get(from)
      if (source.status !== 'Verified') continue
      for (const file of source.artifacts ?? []) result.push({ from, ...file })
      if (!direct) for (const dep of edges.get(from)) pending.push(dep)
    }
    // An explicit reference shares one file, never the producer's other dependencies.
    for (const file of shared.get(id) ?? []) if (!seen.has(file.from)) result.push(file)
    return result
  }
}
