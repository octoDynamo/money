import { computeAlerts } from '../src/lib/alerts.js'
let pass = 0, fail = 0
const check = (name, ok, extra = '') => { if (ok) pass++; else { fail++; console.log('FAIL', name, extra) } }
const today = new Date(2026, 11, 2)
const base = {
  settings: { payday: 25, low_balance_alert: 50000 },
  accounts: [{ id: 'cih', name: 'CIH', type: 'bank', opening_balance: 300000 }, { id: 'ep', name: 'Ép', type: 'savings', opening_balance: 9000000 }],
  categories: [{ id: 'food', name: 'Food', parent_id: null, monthly_budget: 100000 }, { id: 'fun', name: 'Fun', parent_id: null, monthly_budget: 10000 }],
  recurring: [{ id: 'net', name: 'Internet', type: 'expense', amount: 30000, account_id: 'cih', day_of_month: 3, starts_on: '2026-01-01', active: true }],
  transactions: [
    { id: 't1', type: 'expense', amount: 85000, account_id: 'cih', category_id: 'food', occurred_on: '2026-11-28', status: 'confirmed' },
    { id: 't2', type: 'expense', amount: 12000, account_id: 'cih', category_id: 'fun', occurred_on: '2026-12-01', status: 'confirmed' },
    { id: 't3', type: 'expense', amount: 3000, account_id: 'cih', category_id: 'fun', occurred_on: '2026-12-01', status: 'pending' },
  ],
}
const a = computeAlerts(base, today)
const kinds = a.map((x) => x.kind)
check('budget near (85%)', a.some((x) => x.kind === 'budget-near' && x.ref === 'food:2026-11-25'), JSON.stringify(a))
check('budget over (150%) counts pending', a.some((x) => x.kind === 'budget-over' && x.ref === 'fun:2026-11-25' && x.body.startsWith('150 MAD')), JSON.stringify(a.find((x) => x.kind === 'budget-over')))
check('recurring tomorrow', a.some((x) => x.kind === 'recurring' && x.title === 'Internet tomorrow' && x.ref === 'net:2026-12-03'))
// spendable 200000, avg 100000/30 = 3333/day: 200000 - 22×3333 - 30000 (internet) = 96674 > 50000 alert → no alert
check('no projection alert when fine', !kinds.includes('run-out') && !kinds.includes('low-balance'), JSON.stringify(kinds))
const poor = computeAlerts({ ...base, accounts: [{ id: 'cih', name: 'CIH', type: 'bank', opening_balance: 150000 }] }, today)
check('run-out alert', poor.some((x) => x.kind === 'run-out' && /run out on/.test(x.body)), JSON.stringify(poor.map((x) => x.kind)))
const tight = computeAlerts({ ...base, accounts: [{ id: 'cih', name: 'CIH', type: 'bank', opening_balance: 230000 }] }, today) // ends ≈ 26674: above 0, below the 50000 alert
check('low-balance alert', tight.some((x) => x.kind === 'low-balance'), JSON.stringify(tight.map((x) => [x.kind, x.body])))
check('no settings works', Array.isArray(computeAlerts({ ...base, settings: null }, today)))
console.log(`alerts: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
