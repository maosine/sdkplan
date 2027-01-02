import { isDeepStrictEqual } from 'node:util'
import { codes } from './codes.js'
import fs from 'node:fs'
import path from 'node:path'
import { artifactIndex, checkArtifactPath } from './artifacts.js'

// Only inspect metadata. Never open files or follow symlinks from a plan.
function state(root, name) {
  checkArtifactPath(name)
  let current = root
  try {
    let stat
    for (const part of name.split('/')) {
      current = path.join(current, part)
      stat = fs.lstatSync(current)
      if (stat.isSymbolicLink()) return 'unsafe'
    }
    return stat.isFile() ? 'present' : 'unsafe'
  } catch (error) {
    return error.code === 'ENOENT' ? 'missing' : 'unavailable'
  }
}

function mutation({ root, remove, previous, file }) {
  if (remove) {
    if (!previous) throw Error('任务未登记此文件')
    return '移除登记'
  }
  if (state(root, file.path) !== 'present') throw Error('产物必须是项目内现有的普通文件，不能经过链接')
  if (!previous) return '登记产物'
  if (!isDeepStrictEqual(previous, file)) return '更新产物'
}

function metadata(plan, name, previous, options) {
  const file = { ...previous, path: name }
  if (options.description) file.description = options.description.trim()
  if (options.for === '-') delete file.consumers
  else if (options.for) {
    const { resolve } = codes(plan)
    file.consumers = options.for.split(',').map((id) => resolve(id.trim()))
  }
  return file
}

function summary(file) {
  if (!file) return ''
  return [file.description, file.consumers?.length && '指定给 ' + file.consumers.join('、')].filter(Boolean).join(' · ')
}

export function editArtifact(plan, id, name, options) {
  const { root, remove, reason } = options
  const task = plan.tasks.find((t) => t.id === id)
  if (!task || !['In Progress', 'Completed', 'Verified'].includes(task.status))
    throw Error('请指定进行中、待验收或已验收的产出任务')
  checkArtifactPath(name)
  const files = task.artifacts ?? []
  const previous = files.find((f) => f.path === name)
  const file = metadata(plan, name, previous, options)
  const action = mutation({ root, remove, previous, file })
  if (!action) return plan
  if ((remove || task.status === 'Verified' || previous) && !reason?.trim())
    throw Error('移除、修改或补录已验收任务产物需要 --reason')
  if (remove) task.artifacts = files.filter((f) => f !== previous)
  else if (previous) task.artifacts = files.map((f) => (f === previous ? file : f))
  else task.artifacts = [...files, file]
  if (!task.artifacts.length) delete task.artifacts
  plan.history.push({
    at: new Date().toISOString(),
    reason: reason || action,
    impact: [id, action, name, summary(previous), remove ? undefined : summary(file)].filter(Boolean).join(' · '),
  })
  return plan
}

export function artifactReport(tasks, root) {
  const inputs = artifactIndex(tasks)
  const index = new Map(tasks.map((t) => [t.id, t]))
  const files = new Map()
  function inspect(file) {
    if (!files.has(file.path)) files.set(file.path, state(root, file.path))
    return { ...file, state: files.get(file.path) }
  }
  function taskFiles(id) {
    const task = index.get(id)
    if (!task) throw Error('未知任务 ' + id)
    return {
      id,
      status: task.status,
      outputs: (task.artifacts ?? []).map(inspect),
      inputs: inputs(id).map(inspect),
    }
  }
  function list() {
    return tasks
      .filter((t) => t.artifacts?.length)
      .map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        outputs: t.artifacts.map(inspect),
      }))
  }
  // Select metadata before checking disk. Only issue searches need all states.
  function* entries(id, from, direct) {
    if (id) {
      for (const file of inputs(id, direct)) if (!from || file.from === from) yield { role: 'input', ...file }
    }
    for (const task of tasks) {
      if ((id && task.id !== id) || (from && task.id !== from)) continue
      for (const file of task.artifacts ?? []) yield { role: 'output', from: task.id, ...file }
    }
  }
  return { taskFiles, list, entries, inspect }
}
