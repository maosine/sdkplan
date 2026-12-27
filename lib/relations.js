import fs from 'node:fs'
import path from 'node:path'
import { checkId, locked, saveIndex } from './names.js'
import { ordinary, workspace } from './storage.js'

const file = (root) => path.join(root, '.relations.json')
function check(rows) {
  const byId = new Map()
  for (const row of rows) {
    const { id, parent, depends } = row
    checkId(id)
    if (parent !== '') checkId(parent)
    if (!Array.isArray(depends) || new Set(depends).size !== depends.length || byId.has(id))
      throw Error('关系记录重复或无效')
    depends.forEach(checkId)
    byId.set(id, row)
  }
  // A parent aggregates its children. A dependent waits for its prerequisites.
  const edges = new Map(rows.map(({ id, depends }) => [id, [...depends]]))
  for (const { id, parent } of rows) {
    if (!parent) continue
    if (!edges.has(parent)) edges.set(parent, [])
    edges.get(parent).push(id)
  }
  const seen = new Set(),
    visiting = new Set()
  function visit(id) {
    if (visiting.has(id)) throw Error('父子层级或前置依赖形成循环')
    if (seen.has(id)) return
    visiting.add(id)
    for (const next of edges.get(id) || []) visit(next)
    visiting.delete(id)
    seen.add(id)
  }
  for (const id of edges.keys()) visit(id)
}

export function relations(root = workspace) {
  if (!ordinary(file(root))) return { revision: 0, rows: [] }
  try {
    const { revision, rows } = JSON.parse(fs.readFileSync(file(root), 'utf8'))
    if (!Number.isSafeInteger(revision) || !Array.isArray(rows)) throw Error()
    check(rows)
    return { revision, rows }
  } catch {
    return { error: '工作台关系文件异常，请检查 .sdkplan/.relations.json' }
  }
}

export function updateRelations(root = workspace, input, ids) {
  return locked(file(root), false, () => {
    const state = relations(root)
    if (state.error) throw Error(state.error)
    const { revision, id, parent, depends } = input
    if (state.revision !== revision) throw Error('关系已更新，请重新打开编辑窗口')
    const rows = state.rows.filter((row) => row.id !== id)
    rows.push({ id, parent, depends })
    check(rows)
    if (![id, ...(parent ? [parent] : []), ...depends].every((key) => ids.has(key)))
      throw Error('请仅选择有效的当前计划')
    if (!parent && !depends.length) rows.pop()
    const result = { revision: revision + 1, rows }
    saveIndex(file(root), Object.entries(result))
    return result
  })
}
