// Manual backup: export everything on this phone to a JSON file, or import one back.
import { getDb, TABLES, saveMany, currentUser } from './db.js'
import { COLUMNS } from './columns.js'

// Everything in the local database, as one plain object.
export async function collect() {
  const db = getDb()
  const data = { app: 'flouss', version: 1, exported_at: new Date().toISOString() }
  for (const t of TABLES) data[t] = await db[t].toArray()
  return data
}

export async function exportJson() {
  const data = await collect()
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: `flouss-backup-${data.exported_at.slice(0, 10)}.json` })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const isPlain = (v) => v === null || ['string', 'number', 'boolean'].includes(typeof v)

// Validates the backup's shape, then merges its rows in (marked dirty so they sync up).
// Only the columns the app knows, with plain values, are kept: a crafted file can't add anything else.
export async function restore(data) {
  if (data?.app !== 'flouss' || !TABLES.every((t) => Array.isArray(data[t] ?? []))) throw new Error('This is not a Flouss backup file.')
  let count = 0
  for (const t of TABLES) {
    const keep = new Set([...COLUMNS[t], 'created_at'])
    const rows = (data[t] ?? [])
      .filter((r) => r && typeof r === 'object' && !Array.isArray(r))
      .map((r) => Object.fromEntries(Object.entries(r).filter(([k, v]) => keep.has(k) && isPlain(v))))
      .map((r) => ({ ...r, user_id: currentUser() }))
      .filter((r) => typeof r[t === 'keyword_rules' ? 'keyword' : t === 'settings' ? 'user_id' : 'id'] === 'string')
    if (rows.length) await saveMany(t, rows)
    count += rows.length
  }
  return count
}

export async function importJson(file) {
  return restore(JSON.parse(await file.text()))
}
