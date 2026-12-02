import { budgetStatus, dueDates, occurrenceId, dueOccurrences, project, goalProgress } from '../src/lib/planning.js'
let pass = 0, fail = 0
const check = (name, ok, extra = '') => { if (ok) pass++; else { fail++; console.log('FAIL', name, extra) } }

// Budgets: a group's budget includes its subs; deleted categories ignored.
const cats = [{ id: 'food', name: 'Food', parent_id: null, monthly_budget: 100000 }, { id: 'bf', name: 'Breakfast', parent_id: 'food', monthly_budget: 20000 },
  { id: 'fun', name: 'Fun', parent_id: null }, { id: 'old', name: 'Old', parent_id: null, monthly_budget: 5000, deleted_at: 'x' }]
const b = budgetStatus(cats, [{ category_id: 'bf', amount: 25000 }, { category_id: 'food', amount: 10000 }, { category_id: 'fun', amount: 999 }])
check('budget sub over', b[0].id === 'bf' && b[0].spent === 25000 && b[0].left === -5000, JSON.stringify(b))
check('budget group includes subs', b.find((x) => x.id === 'food').spent === 35000 && b.length === 2)

// Due dates: clamps day 31 to short months, respects starts_on.
const rent = { id: 'r1', day_of_month: 31, starts_on: '2026-01-15' }
check('due dates clamp + start', JSON.stringify(dueDates(rent, '2026-01-01', '2026-04-30')) === JSON.stringify(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']))
check('due dates none before start', dueDates({ day_of_month: 1, starts_on: '2026-12-02' }, '2026-12-01', '2026-12-31').length === 0)

// Occurrence ids: deterministic, valid UUID shape, different per date.
const a1 = await occurrenceId('r1', '2026-12-01'), a2 = await occurrenceId('r1', '2026-12-01'), a3 = await occurrenceId('r1', '2027-01-01')
check('occurrence id stable', a1 === a2 && a1 !== a3 && /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(a1), a1)

// Due occurrences: posts missing ones, skips existing/deleted ids, inactive and deleted items.
const recs = [{ id: 'loyer', name: 'Loyer', type: 'expense', amount: 350000, account_id: 'cih', category_id: 'home', day_of_month: 1, starts_on: '2026-10-01', active: true },
  { id: 'sal', name: 'Salaire', type: 'income', amount: 800000, account_id: 'cih', category_id: 'x', day_of_month: 25, starts_on: '2026-11-20', active: true },
  { id: 'off', name: 'Off', type: 'expense', amount: 1, account_id: 'cih', day_of_month: 1, starts_on: '2026-01-01', active: false }]
const existing = new Set([await occurrenceId('loyer', '2026-11-01')])
const due = await dueOccurrences(recs, '2026-12-02', existing)
check('due occurrences', JSON.stringify(due.map((d) => [d.recurring_id, d.occurred_on])) === JSON.stringify([['loyer', '2026-10-01'], ['loyer', '2026-12-01'], ['sal', '2026-11-25']]), JSON.stringify(due.map((d) => [d.recurring_id, d.occurred_on])))
check('income has no category', due.find((d) => d.recurring_id === 'sal').category_id === null)

// Projection: 30-day average excludes recurring; scheduled items applied on their date.
const tx = [{ type: 'expense', amount: 300000, occurred_on: '2026-11-20', source: 'manual' }, { type: 'expense', amount: 350000, occurred_on: '2026-12-01', source: 'recurring' },
  { type: 'expense', amount: 99999, occurred_on: '2026-10-01', source: 'manual' }, { type: 'income', amount: 800000, occurred_on: '2026-11-25' }]
const p = project({ spendable: 200000, transactions: tx, recurring: [{ ...recs[0], day_of_month: 15, starts_on: '2026-01-01' }], nextPayday: '2026-12-25', today: '2026-12-02', alertLevel: 100000 })
check('daily average', p.dailyAverage === 10000, p.dailyAverage)
// 200000 - 10000/day: exactly 100000 on Dec 12 (not below), 90000 on Dec 13; Dec 15 rent → negative.
check('run out on recurring day', p.runOutOn === '2026-12-15' && p.belowAlertOn === '2026-12-13', `${p.runOutOn} ${p.belowAlertOn}`)
const safe = project({ spendable: 1000000, transactions: tx, recurring: [], nextPayday: '2026-12-25', today: '2026-12-02' })
check('no run out', safe.runOutOn === null && safe.endBalance === 1000000 - 22 * 10000, safe.endBalance)
const paydayTomorrow = project({ spendable: 5, transactions: [], recurring: recs, nextPayday: '2026-12-03', today: '2026-12-02' })
check('payday tomorrow', paydayTomorrow.runOutOn === null && paydayTomorrow.upcoming.length === 0)

// Goals: in minus out; per-month need until the target date.
const goal = { id: 'g', account_id: 'ep', target_amount: 800000, target_date: '2027-06-01' }
const gt = [{ type: 'transfer', amount: 300000, account_id: 'cih', to_account_id: 'ep', goal_id: 'g' },
  { type: 'transfer', amount: 50000, account_id: 'ep', to_account_id: 'cash', goal_id: 'g' },
  { type: 'transfer', amount: 999, account_id: 'cih', to_account_id: 'ep', goal_id: 'g', deleted_at: 'x' },
  { type: 'transfer', amount: 777, account_id: 'cih', to_account_id: 'ep', goal_id: 'other' }]
const gp = goalProgress(goal, gt, '2026-12-02')
check('goal progress', gp.saved === 250000 && gp.left === 550000 && gp.perMonth === 91667 && !gp.done, JSON.stringify(gp))

console.log(`planning: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
