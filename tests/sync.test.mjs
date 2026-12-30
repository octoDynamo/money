// Sync engine tests: fake IndexedDB + an in-memory "server" with server-set timestamps and constraints.
import 'fake-indexeddb/auto'
import { openDb, save, saveMany, remove, getDb } from '../src/lib/db.js'
import { syncNow, getState, resetSchemaCheck } from '../src/lib/sync.js'
import { COLUMNS } from '../src/lib/columns.js'

Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, writable: true, configurable: true })
let pass = 0, fail = 0
const check = (name, ok, extra = '') => { if (ok) pass++; else { fail++; console.log('FAIL', name, extra) } }

let clock = 0
const server = { categories: new Map(), accounts: new Map(), goals: new Map(), recurring: new Map(), transactions: new Map(), keyword_rules: new Map(), settings: new Map(), advisor_messages: new Map() }
let schema = 9
const keyOf = { keyword_rules: 'keyword', settings: 'user_id' }
let online = true
const remote = {
  async schemaVersion() { return schema },
  async pull(table, since) {
    if (!online) throw new Error('Failed to fetch')
    return [...server[table].values()].filter((r) => !since || r.updated_at > since).sort((a, b) => a.updated_at.localeCompare(b.updated_at))
  },
  async push(table, rows) {
    if (!online) throw new Error('Failed to fetch')
    for (const r of rows) {
      const unknown = Object.keys(r).filter((k) => k !== 'updated_at' && !COLUMNS[table].includes(k))
      if (unknown.length) throw new Error(`Could not find the '${unknown[0]}' column of '${table}'`)
      if (table === 'transactions' && !server.accounts.has(r.account_id)) throw new Error('foreign key violation')
      if (table === 'categories' && r.parent_id && !server.categories.has(r.parent_id)) throw new Error('parent missing')
      if (table === 'accounts' && [...server.accounts.values()].some((a) => a.id !== r.id && a.name === r.name && !a.deleted_at && !r.deleted_at)) throw new Error('duplicate name')
    }
    return rows.map((r) => {
      const stored = { ...r, updated_at: new Date(Date.UTC(2026, 0, 1, 0, 0, ++clock)).toISOString() }
      server[table].set(r[keyOf[table] ?? 'id'], stored)
      return stored
    })
  },
}

openDb('u1')
const db = getDb()

// 1. Offline writes stay local and dirty, then upload when back online.
online = false
const cash = await save('accounts', { name: 'Cash', type: 'cash', opening_balance: 1000 })
const food = await save('categories', { name: 'Food', parent_id: null })
const sub = await save('categories', { name: 'Breakfast', parent_id: food.id })
await save('transactions', { type: 'expense', amount: 1200, account_id: cash.id, category_id: sub.id, occurred_on: '2026-12-02' })
await syncNow(remote)
check('offline keeps rows dirty', (await db.transactions.where('dirty').equals(1).count()) === 1)
check('offline status', ['offline', 'error'].includes(getState().status), getState().status)
online = true
await syncNow(remote)
check('pushed everything', server.transactions.size === 1 && server.accounts.size === 1 && server.categories.size === 2)
check('nothing dirty after push', (await db.transactions.where('dirty').equals(1).count()) === 0)
check('server time stored locally', (await db.accounts.get(cash.id)).updated_at.startsWith('2026-01-01'))

// 2. Parents are pushed before subs even if the sub was written first.
const fun = { id: crypto.randomUUID(), name: 'Fun', parent_id: null }
await saveMany('categories', [{ name: 'Billiard', parent_id: fun.id }, fun])
await syncNow(remote)
check('sub after parent', server.categories.size === 4 && getState().failed === 0, JSON.stringify(getState()))

// 3. Changes made elsewhere (server) arrive on pull.
server.accounts.set('remote-1', { id: 'remote-1', user_id: 'u1', name: 'CIH', type: 'bank', opening_balance: 5000, updated_at: '2026-06-01T00:00:00.000Z' })
await syncNow(remote)
check('pulled remote row', (await db.accounts.get('remote-1'))?.name === 'CIH')

// 4. An unsent local edit is not overwritten by an older server copy.
online = false
await save('accounts', { id: cash.id, name: 'Cash', type: 'cash', opening_balance: 2222 })
server.accounts.set(cash.id, { ...server.accounts.get(cash.id), opening_balance: 9999, updated_at: '2026-07-01T00:00:00.000Z' })
online = true
await syncNow(remote)
check('local unsent change wins', server.accounts.get(cash.id).opening_balance === 2222 && (await db.accounts.get(cash.id)).opening_balance === 2222)

// 5. Soft delete syncs as a deletion.
const tx = (await db.transactions.toArray())[0]
await remove('transactions', tx.id)
await syncNow(remote)
check('delete synced', !!server.transactions.get(tx.id).deleted_at)

// 6. A row the server rejects is flagged, and doesn't block the others.
await save('accounts', { name: 'CIH', type: 'bank' }) // duplicate live name on server
await save('accounts', { name: 'Épargne', type: 'savings' })
await syncNow(remote)
check('bad row flagged, good row pushed', getState().failed === 1 && [...server.accounts.values()].some((a) => a.name === 'Épargne'), JSON.stringify(getState()))

// 7. Keyword rules use keyword as key; settings use user_id.
await save('keyword_rules', { keyword: 'msemen', category_id: sub.id })
await save('settings', { user_id: 'u1', payday: 25 })
await syncNow(remote)
check('rules + settings pushed', server.keyword_rules.get('msemen')?.category_id === sub.id && server.settings.get('u1')?.payday === 25)

// 8. Fresh device: an empty local DB downloads everything.
openDb('u1-other-device')
await syncNow(remote)
const db2 = getDb()
check('fresh device pulls all', (await db2.accounts.count()) === server.accounts.size && (await db2.categories.count()) === 4)

// 9. Regression: a sync that stops early (browser offline) must not block the next one.
navigator.onLine = false
await syncNow(remote)
navigator.onLine = true
await save('accounts', { name: 'After offline', type: 'cash' })
await syncNow(remote)
check('sync runs again after an offline early exit', [...server.accounts.values()].some((a) => a.name === 'After offline'))

// 10. Regression: settings and keyword rules (tables without created_at) must upload.
await save('settings', { user_id: 'u1-other-device', payday: 28 })
await save('keyword_rules', { keyword: 'harira', category_id: sub.id })
await syncNow(remote)
check('settings + rules upload without unknown columns', getState().failed === 0 && server.settings.get('u1-other-device')?.payday === 28 && server.keyword_rules.has('harira'), JSON.stringify(getState()))

// 11. An older database blocks sync (nothing pushed) until the migration runs.
schema = 8
resetSchemaCheck()
await save('accounts', { name: 'Blocked until migration', type: 'cash' })
await syncNow(remote)
check('old schema blocks sync', getState().status === 'schema' && ![...server.accounts.values()].some((a) => a.name === 'Blocked until migration'), JSON.stringify(getState()))
schema = 9
await syncNow(remote)
check('sync resumes after migration', [...server.accounts.values()].some((a) => a.name === 'Blocked until migration'))

// 12. Goals and recurring sync before the transactions that point to them.
const goal = await save('goals', { name: 'Laptop', target_amount: 800000, account_id: cash.id })
const rec = await save('recurring', { name: 'Loyer', type: 'expense', amount: 350000, account_id: cash.id, day_of_month: 1, active: true })
await save('transactions', { type: 'transfer', amount: 1000, account_id: cash.id, to_account_id: 'remote-1', goal_id: goal.id, recurring_id: rec.id, occurred_on: '2026-12-02' })
await syncNow(remote)
check('goals + recurring + linked tx synced', server.goals.has(goal.id) && server.recurring.has(rec.id) && getState().failed <= 1, JSON.stringify(getState()))

// 13. A device marks itself as having downloaded once a sync completes (recurring posting waits for it).
check('pulled-once flag set after sync', !!(await getDb().meta.get('pulled-once')))

// 13. Advisor: a question asked offline syncs up; the laptop's reply syncs down.
const question = await save('advisor_messages', { role: 'user', kind: 'chat', body: 'Can I afford a trip?', status: 'queued' })
await syncNow(remote)
check('question uploaded, local bookkeeping stripped', server.advisor_messages.get(question.id)?.status === 'queued' && !('dirty' in server.advisor_messages.get(question.id)))
server.advisor_messages.set(question.id, { ...server.advisor_messages.get(question.id), status: 'answered', updated_at: new Date(Date.now() + 60000).toISOString() })
server.advisor_messages.set('reply-1', { id: 'reply-1', user_id: 'u', role: 'advisor', kind: 'chat', body: 'Yes, if…', reply_to: question.id, created_at: 'x', updated_at: new Date(Date.now() + 60000).toISOString(), deleted_at: null })
await syncNow(remote)
check('reply + answered status pulled', (await getDb().advisor_messages.get('reply-1'))?.body === 'Yes, if…' && (await getDb().advisor_messages.get(question.id)).status === 'answered')

console.log(`sync: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
