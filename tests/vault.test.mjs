// Encryption at rest: what IndexedDB stores, and that the app still reads and queries normally.
import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { randomBytes } from '@noble/ciphers/utils.js'
import { openDb, save, saveMany, remove, getDb, live } from '../src/lib/db.js'
import { encryptionMiddleware, createVault } from '../src/lib/vault.js'

let pass = 0, fail = 0
const check = (name, ok, extra = '') => { if (ok) pass++; else { fail++; console.log('FAIL', name, extra) } }
const throws = async (fn) => { try { await fn(); return false } catch { return true } }

const key = randomBytes(32)
const NAME = 'flouss-vault-test'
const mw = () => encryptionMiddleware(key, { hashKeys: ['keyword_rules'] })
openDb('local', { name: NAME, middleware: [mw()] })
const db = getDb()

// ---- writes through the app's own helpers ----
await save('accounts', { id: 'cih', name: 'CIH Bank', type: 'bank', opening_balance: 1234500 })
await saveMany('transactions', [
  { id: 't1', type: 'expense', amount: 3500, account_id: 'cih', note: 'taxi marjane', occurred_on: '2026-12-01' },
  { id: 't2', type: 'expense', amount: 24000, account_id: 'cih', note: 'courses', occurred_on: '2026-12-05' },
  { id: 't3', type: 'income', amount: 900000, account_id: 'cih', note: 'salaire', occurred_on: '2026-11-25' },
])
await save('keyword_rules', { keyword: 'marjane', category_id: 'food' })
await save('settings', { user_id: 'local', payday: 25, low_balance_alert: 50000 })
await db.meta.put({ key: 'pulled-once', value: true })

// ---- the app sees plain rows ----
const acc = await db.accounts.get('cih')
check('get decrypts', acc?.name === 'CIH Bank' && acc.opening_balance === 1234500, JSON.stringify(acc))
check('stamp fields kept', acc.user_id === 'local' && acc.rev === 1 && acc.dirty === 1)
check('toArray', (await db.transactions.toArray()).length === 3)
const range = await db.transactions.where('occurred_on').between('2026-12-01', '2026-12-31', true, true).toArray()
check('index range query', range.map((t) => t.id).sort().join() === 't1,t2', JSON.stringify(range.map((t) => t.id)))
check('where dirty', (await db.transactions.where('dirty').equals(1).count()) === 3)
check('orderBy + reverse + limit (cursor)', (await db.transactions.orderBy('occurred_on').reverse().limit(1).toArray())[0]?.id === 't2')
check('filter (cursor)', (await db.transactions.filter((t) => t.note.includes('taxi')).toArray())[0]?.id === 't1')
check('hashed key get', (await db.keyword_rules.get('marjane'))?.category_id === 'food')
check('hashed key toArray', (await db.keyword_rules.toArray())[0]?.keyword === 'marjane')
check('meta', (await db.meta.get('pulled-once'))?.value === true)
check('bulkGet', (await db.transactions.bulkGet(['t3', 'nope', 't1'])).map((t) => t?.id ?? null).join() === 't3,,t1')

// update keeps rev / created_at (save reads the existing row through the middleware)
await save('keyword_rules', { keyword: 'marjane', category_id: 'groceries' })
const kw = await db.keyword_rules.get('marjane')
check('hashed key update', kw.category_id === 'groceries' && kw.rev === 2)
check('still one keyword row', (await db.keyword_rules.count()) === 1)
await remove('transactions', 't2')
check('soft delete', live(await db.transactions.toArray()).length === 2)
await db.transactions.where('id').equals('t3').modify({ note: 'salaire décembre' })
check('modify', (await db.transactions.get('t3')).note === 'salaire décembre')
await db.keyword_rules.delete('marjane')
check('hashed delete', (await db.keyword_rules.get('marjane')) === undefined)
await save('keyword_rules', { keyword: 'inwi', category_id: 'phone' })

// liveQuery observes changes (observability sits above the vault)
const { liveQuery } = Dexie
const seen = []
const sub = liveQuery(() => db.transactions.toArray()).subscribe((rows) => seen.push(rows.length))
await new Promise((r) => setTimeout(r, 50))
await save('transactions', { id: 't4', type: 'expense', amount: 100, account_id: 'cih', note: 'café', occurred_on: '2026-12-06' })
await new Promise((r) => setTimeout(r, 50))
sub.unsubscribe()
check('liveQuery sees writes', seen.at(-1) === 4, JSON.stringify(seen))

// ---- what is actually on disk ----
db.close()
const raw = new Dexie(NAME)
raw.version(3).stores({ accounts: 'id, dirty', categories: 'id, dirty', transactions: 'id, dirty, occurred_on', keyword_rules: 'keyword, dirty', settings: 'user_id, dirty', meta: 'key', recurring: 'id, dirty', goals: 'id, dirty', advisor_messages: 'id, dirty, created_at' })
const disk = JSON.stringify({
  a: await raw.accounts.toArray(), t: await raw.transactions.toArray(), k: await raw.keyword_rules.toArray(), s: await raw.settings.toArray(), m: await raw.meta.toArray(),
}, (_k, v) => (v instanceof Uint8Array ? `<${v.length} bytes>` : v))
for (const secret of ['CIH Bank', '1234500', 'taxi', 'marjane', 'salaire', 'inwi', 'phone', '3500', '900000', 'expense', 'payday', '50000']) {
  check(`"${secret}" not on disk`, !disk.includes(secret))
}
const rawTx = await raw.transactions.get('t1')
check('only indexed fields + _c on disk', Object.keys(rawTx).sort().join() === '_c,dirty,id,occurred_on', Object.keys(rawTx).join())
const rawKw = (await raw.keyword_rules.toArray())[0]
check('keyword stored as HMAC', /^h:[0-9a-f]{64}$/.test(rawKw.keyword))

// ---- tampering is detected ----
// Swap two rows' ciphertexts: each is bound to its own id.
const rawT3 = await raw.transactions.get('t3')
await raw.transactions.put({ ...rawTx, _c: rawT3._c })
// Flip one byte in another row.
const rawAcc = await raw.accounts.get('cih')
const flipped = new Uint8Array(rawAcc._c); flipped[40] ^= 1
await raw.accounts.put({ ...rawAcc, _c: flipped })
// A plaintext row slipped in.
await raw.goals.put({ id: 'g1', name: 'injected' })
raw.close()

openDb('other', { name: NAME, middleware: [mw()] }) // reopen (different uid forces a fresh Dexie instance)
const db2 = getDb()
check('swapped ciphertext rejected', await throws(() => db2.transactions.get('t1')))
check('flipped byte rejected', await throws(() => db2.accounts.get('cih')))
check('plaintext row rejected', await throws(() => db2.goals.get('g1')))
check('untouched rows still read', (await db2.transactions.get('t4'))?.note === 'café')
db2.close()

openDb('wrong-key', { name: NAME, middleware: [encryptionMiddleware(randomBytes(32), { hashKeys: ['keyword_rules'] })] })
check('wrong key rejected', await throws(() => getDb().transactions.get('t4')))
check('wrong key cannot find hashed key', (await getDb().keyword_rules.get('inwi')) === undefined)
getDb().close()

// ---- vault primitives ----
const v = createVault(key)
const a = v.seal('t', 'x', { n: 1 }), b = v.seal('t', 'x', { n: 1 })
check('fresh nonce per write', a.join() !== b.join())
check('round trip', v.open('t', 'x', a).n === 1)
check('bound to table', await throws(() => v.open('u', 'x', a)))
check('rejects short keys', await throws(() => createVault(new Uint8Array(16))))

console.log(`vault: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
