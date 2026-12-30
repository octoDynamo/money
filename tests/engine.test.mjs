// The phone-side engine on an encrypted database: answers, purchase verdicts, reports, notification plan.
import 'fake-indexeddb/auto'
import { randomBytes } from '@noble/ciphers/utils.js'
import { openDb, getDb, save, live } from '../src/lib/db.js'
import { encryptionMiddleware } from '../src/lib/vault.js'
import { runNow, loadData } from '../src/local/engine.js'
import { plan } from '../src/local/notify.js'

let pass = 0, fail = 0
const check = (name, ok, extra = '') => { if (ok) pass++; else { fail++; console.log('FAIL', name, extra) } }
const msgs = async () => live(await getDb().advisor_messages.toArray())

openDb('local', { name: 'flouss-engine-test', middleware: [encryptionMiddleware(randomBytes(32), { hashKeys: ['keyword_rules'] })] })
const db = getDb()
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const today = iso(new Date())

await save('settings', { user_id: 'local', payday: 25 })
await save('accounts', { id: 'cih', name: 'CIH', type: 'bank', opening_balance: 500000 })
await save('categories', { id: 'fun', name: 'Fun', parent_id: null, monthly_budget: 30000 })
await save('recurring', { id: 'net', name: 'Internet', type: 'expense', amount: 30000, account_id: 'cih', day_of_month: 15, starts_on: '2026-01-01', active: true })

// First run: marks this phone as the source of truth, starts purchase checks from now, writes the payday report.
await runNow()
check('pulled-once set', (await db.meta.get('pulled-once'))?.value === true)
check('purchase checks start now', !!(await db.meta.get('advisor:since'))?.value)
let m = await msgs()
check('payday report written', m.some((x) => x.kind === 'report' && x.body.startsWith('Payday report')), JSON.stringify(m.map((x) => x.body.slice(0, 40))))
check('recurring posted on its day(s)', live(await db.transactions.toArray()).some((t) => t.recurring_id === 'net'))

// A question and a big purchase.
await new Promise((r) => setTimeout(r, 5))
await save('advisor_messages', { role: 'user', kind: 'chat', body: 'Can I afford 1 000?', status: 'queued' })
await save('transactions', { id: 'big', type: 'expense', amount: 450000, account_id: 'cih', category_id: 'fun', occurred_on: today, note: 'tv' })
await runNow()
m = await msgs()
const q = m.find((x) => x.role === 'user')
const reply = m.find((x) => x.reply_to === q.id)
check('question answered', q.status === 'answered' && /1 000 MAD/.test(reply?.body ?? ''), JSON.stringify(reply))
const verdict = m.find((x) => x.kind === 'purchase' && x.transaction_id === 'big')
check('big purchase judged', verdict && ['watch', 'risky'].includes(verdict.verdict), JSON.stringify(verdict))
await runNow()
check('nothing is answered or judged twice', (await msgs()).length === m.length)

// Notification plan.
const data = await loadData(db)
const now = new Date()
const p = plan(data, now)
check('payday reminder planned', [...p.keys()].some((k) => k.startsWith('payday:')))
check('weekly reminder planned', [...p.keys()].some((k) => k.startsWith('weekly:')))
check('recurring reminder planned', [...p.keys()].some((k) => k.startsWith('recurring:net:')))
check('budget-over alert planned at 09:00', [...p].some(([k, n]) => k.startsWith('budget-over:fun') && n.at.getHours() === 9))
check('everything is in the future', [...p.values()].every((n) => n.at > now))

console.log(`engine: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
