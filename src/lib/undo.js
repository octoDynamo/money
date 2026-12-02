// Run a change that can be undone: every row touched is snapshotted first, and Undo puts the
// snapshots back (as new local writes, so the restore syncs like any other change).
import { getDb, saveMany } from './db'
import { showToast } from './toast'

export async function undoable(message, change) {
  const db = getDb()
  const before = new Map() // "table:key" -> [table, row]
  const remember = async (table, key) => {
    const id = `${table}:${key}`
    if (before.has(id)) return
    const row = await db[table].get(key)
    if (row) before.set(id, [table, row])
  }
  await change(remember)
  showToast(message, {
    label: 'Undo',
    run: async () => {
      const byTable = new Map()
      for (const [table, row] of before.values()) {
        const { dirty, rev, sync_error, updated_at, ...rest } = row // eslint-disable-line no-unused-vars
        byTable.set(table, [...(byTable.get(table) ?? []), { ...rest, deleted_at: rest.deleted_at ?? null }])
      }
      for (const [table, rows] of byTable) await saveMany(table, rows)
      showToast('Restored')
    },
  })
}
