// Two-way sync between the phone (Dexie) and Supabase.
// Push: upload rows marked dirty. Pull: download rows the server changed since the last sync.
// Conflicts: last write wins, but a local change that isn't uploaded yet is never overwritten.
import { getDb, KEYS, TABLES, onLocalWrite } from './db.js'
import { toServerRow } from './columns.js'

const keyOf = (table) => KEYS[table] ?? 'id'
const OVERLAP_MS = 5000
// The database must be at least this version. Bump it with every migration the app depends on.
export const REQUIRED_SCHEMA = 8
// Safari says "Load failed", Chrome "Failed to fetch": the network is down, not the row's fault.
const isNetworkError = (err) => /load failed|failed to fetch|networkerror|network request failed|timeout|timed out|abort/i.test(err?.message ?? '') // re-read a few seconds back, in case a row committed out of order

let state = { status: 'idle', pending: 0, failed: 0, lastSync: null, error: null }
const listeners = new Set()
const set = (patch) => { state = { ...state, ...patch }; listeners.forEach((l) => l()) }
export const subscribe = (l) => (listeners.add(l), () => listeners.delete(l))
export const getState = () => state

async function countPending() {
  const db = getDb()
  let pending = 0
  let failed = 0
  for (const t of TABLES) {
    const rows = await db[t].where('dirty').equals(1).toArray()
    pending += rows.filter((r) => !r.sync_error).length
    failed += rows.filter((r) => r.sync_error).length
  }
  set({ pending, failed })
}

async function push(remote) {
  const db = getDb()
  for (const table of TABLES) {
    let rows = (await db[table].where('dirty').equals(1).toArray()).filter((r) => !r.sync_error)
    if (!rows.length) continue
    if (table === 'categories') rows.sort((a, b) => (a.parent_id ? 1 : 0) - (b.parent_id ? 1 : 0)) // parents first
    const revs = new Map(rows.map((r) => [r[keyOf(table)], r.rev]))
    let results
    try {
      results = [{ ok: await remote.push(table, rows.map((r) => toServerRow(table, r))), rows }]
    } catch (batchErr) {
      if (isNetworkError(batchErr)) throw batchErr // offline: stop, everything stays dirty
      // One bad row shouldn't block the rest: retry one by one and flag the real failures.
      results = []
      for (const row of rows) {
        try {
          results.push({ ok: await remote.push(table, [toServerRow(table, row)]), rows: [row] })
        } catch (err) {
          if (isNetworkError(err)) throw err
          results.push({ err, rows: [row] })
        }
      }
    }
    await db.transaction('rw', db[table], async () => {
      for (const { ok, err, rows: batch } of results) {
        for (const row of batch) {
          const key = row[keyOf(table)]
          const current = await db[table].get(key)
          if (!current || current.rev !== revs.get(key)) continue // edited again meanwhile: keep it dirty
          if (err) { await db[table].put({ ...current, sync_error: err.message }); continue }
          const server = ok.find((s) => s[keyOf(table)] === key)
          await db[table].put({ ...current, ...(server ?? {}), dirty: 0, sync_error: null })
        }
      }
    })
  }
}

async function pull(remote) {
  const db = getDb()
  for (const table of TABLES) {
    const cursor = (await db.meta.get(`cursor:${table}`))?.value ?? null
    const since = cursor ? new Date(new Date(cursor).getTime() - OVERLAP_MS).toISOString() : null
    const rows = await remote.pull(table, since)
    if (!rows.length) continue
    await db.transaction('rw', db[table], db.meta, async () => {
      for (const row of rows) {
        const local = await db[table].get(row[keyOf(table)])
        if (local?.dirty) continue // unsent local change wins; it will be pushed
        await db[table].put({ ...row, dirty: 0, rev: local?.rev ?? 0, sync_error: null })
      }
      const newest = rows.reduce((m, r) => (r.updated_at > m ? r.updated_at : m), cursor ?? '')
      await db.meta.put({ key: `cursor:${table}`, value: newest })
    })
  }
}

let running = null
let again = false
let schemaOk = false

// Runs push then pull. Calls made while a sync is running are merged into one follow-up run.
export function syncNow(remote) {
  if (running) { again = true; return running }
  running = (async () => {
    do {
      again = false
      if (typeof navigator !== 'undefined' && navigator.onLine === false) { set({ status: 'offline' }); break }
      set({ status: 'syncing', error: null })
      try {
        if (!schemaOk) {
          const version = await remote.schemaVersion()
          if (version < REQUIRED_SCHEMA) {
            // Never push or pull against an older database: it would fail or lose fields.
            set({ status: 'schema', error: `Your database is at version ${version}, this app needs ${REQUIRED_SCHEMA}. Run the latest migration in Supabase.` })
            break
          }
          schemaOk = true
        }
        await push(remote)
        await pull(remote)
        await getDb().meta.put({ key: 'pulled-once', value: true }) // this device has seen the server's data
        set({ status: 'idle', lastSync: new Date().toISOString() })
      } catch (err) {
        set({ status: isNetworkError(err) || navigator?.onLine === false ? 'offline' : 'error', error: err.message })
        if (!isNetworkError(err)) schemaOk = false // re-check the schema next time in case that was the cause
      }
      await countPending()
    } while (again)
  })().finally(() => {
    // Cleared here, not inside the async function: when offline it finishes synchronously,
    // which would run before `running` is even assigned and leave it stuck forever.
    running = null
  })
  return running
}

// Rows rejected in an earlier session get one fresh attempt (the cause may have been fixed by an update).
async function retryFailed() {
  const db = getDb()
  for (const t of TABLES) {
    const failed = (await db[t].where('dirty').equals(1).toArray()).filter((r) => r.sync_error)
    if (failed.length) await db[t].bulkPut(failed.map((r) => ({ ...r, sync_error: null })))
  }
}

// For tests: forget the schema check result.
export const resetSchemaCheck = () => { schemaOk = false }

// Wires up the automatic triggers. Returns a cleanup function.
export function startSync(remote, { interval = 60000 } = {}) {
  let timer = null
  const soon = () => { clearTimeout(timer); timer = setTimeout(() => syncNow(remote), 800) }
  const offLocal = onLocalWrite(() => { countPending(); soon() })
  const onOnline = () => syncNow(remote)
  const onOffline = () => set({ status: 'offline' })
  const onVisible = () => document.visibilityState === 'visible' && syncNow(remote)
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  document.addEventListener('visibilitychange', onVisible)
  const tick = setInterval(() => document.visibilityState === 'visible' && syncNow(remote), interval)
  retryFailed().then(() => syncNow(remote))
  return () => {
    offLocal()
    clearTimeout(timer)
    clearInterval(tick)
    window.removeEventListener('online', onOnline)
    window.removeEventListener('offline', onOffline)
    document.removeEventListener('visibilitychange', onVisible)
  }
}
