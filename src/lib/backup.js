// Manual backup: export everything on this phone to a JSON file, or import one back.
import { getDb, TABLES, saveMany, currentUser } from './db'

export async function exportJson() {
  const db = getDb()
  const data = { app: 'flouss', version: 1, exported_at: new Date().toISOString() }
  for (const t of TABLES) data[t] = await db[t].toArray()
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: `flouss-backup-${data.exported_at.slice(0, 10)}.json` })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const LOCAL_ONLY = ['dirty', 'rev', 'sync_error']

// Validates the file's shape, then merges its rows in (marked dirty so they sync up).
export async function importJson(file) {
  const data = JSON.parse(await file.text())
  if (data?.app !== 'flouss' || !TABLES.every((t) => Array.isArray(data[t] ?? []))) throw new Error('This is not a Flouss backup file.')
  let count = 0
  for (const t of TABLES) {
    const rows = (data[t] ?? [])
      .filter((r) => r && typeof r === 'object')
      .map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !LOCAL_ONLY.includes(k))))
      .map((r) => ({ ...r, user_id: currentUser() }))
    if (rows.length) await saveMany(t, rows)
    count += rows.length
  }
  return count
}
