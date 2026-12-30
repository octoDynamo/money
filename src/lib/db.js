// The phone's own database (IndexedDB via Dexie). The UI only ever reads and writes here.
import Dexie from 'dexie'

export const TABLES = ['categories', 'accounts', 'goals', 'recurring', 'transactions', 'keyword_rules', 'settings', 'advisor_messages'] // push order: parents before rows that point to them
export const KEYS = { keyword_rules: 'keyword', settings: 'user_id' } // primary key if not "id"

let db = null
let userId = null
const listeners = new Set()

// One database per user, so signing out and in as someone else never mixes data.
// middleware: extra Dexie middlewares (the Android app adds encryption at rest, see vault.js).
export function openDb(uid, { name = `flouss-${uid}`, middleware = [] } = {}) {
  if (db && userId === uid) return db
  db?.close()
  userId = uid
  db = new Dexie(name)
  middleware.forEach((m) => db.use(m))
  db.version(1).stores({
    accounts: 'id, dirty',
    categories: 'id, dirty',
    transactions: 'id, dirty, occurred_on',
    keyword_rules: 'keyword, dirty',
    settings: 'user_id, dirty',
    meta: 'key',
  })
  // v2 (schema 7): recurring charges and savings goals. Existing data is kept; Dexie upgrades in place.
  db.version(2).stores({ recurring: 'id, dirty', goals: 'id, dirty' })
  // v3 (schema 8): advisor questions, answers, reports and purchase verdicts.
  db.version(3).stores({ advisor_messages: 'id, dirty, created_at' })
  return db
}

export const getDb = () => db
export const currentUser = () => userId
export const onLocalWrite = (fn) => (listeners.add(fn), () => listeners.delete(fn))

// Every local change: stamp it, mark it dirty (not yet uploaded) and bump its revision.
function stamp(row, existing) {
  const now = new Date().toISOString()
  return {
    ...existing,
    ...row,
    user_id: userId,
    created_at: existing?.created_at ?? row.created_at ?? now,
    updated_at: now,
    dirty: 1,
    rev: (existing?.rev ?? 0) + 1,
    sync_error: null,
  }
}

export async function save(table, row) {
  const key = row[KEYS[table] ?? 'id'] ?? (row.id = crypto.randomUUID())
  const saved = await db.transaction('rw', db[table], async () => {
    const next = stamp(row, await db[table].get(key))
    await db[table].put(next)
    return next
  })
  listeners.forEach((l) => l())
  return saved
}

export async function saveMany(table, rows) {
  const out = []
  await db.transaction('rw', db[table], async () => {
    for (const row of rows) {
      const key = row[KEYS[table] ?? 'id'] ?? (row.id = crypto.randomUUID())
      const next = stamp(row, await db[table].get(key))
      await db[table].put(next)
      out.push(next)
    }
  })
  listeners.forEach((l) => l())
  return out
}

// Soft delete: the row stays (with deleted_at) so the deletion itself can be synced.
export const remove = (table, key) => save(table, { [KEYS[table] ?? 'id']: key, deleted_at: new Date().toISOString() })

export const live = (rows) => rows.filter((r) => !r.deleted_at)
