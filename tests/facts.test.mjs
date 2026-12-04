import { buildFacts, factsText, isNotable, whatIf } from '../src/lib/facts.js'
let pass = 0, fail = 0
const check = (name, ok, extra = '') => { if (ok) pass++; else { fail++; console.log('FAIL', name, extra) } }

const today = new Date(2026, 11, 4) // 4 Dec 2026, payday 25 → cycle 25 Nov – 24 Dec
const data = {
  settings: { payday: 25, low_balance_alert: null },
  accounts: [{ id: 'cih', name: 'CIH', type: 'bank', opening_balance: 400000 }, { id: 'ep', name: 'Épargne', type: 'savings', opening_balance: 100000 }],
  categories: [{ id: 'food', name: 'Food', parent_id: null, monthly_budget: 150000 }, { id: 'bf', name: 'Breakfast', parent_id: 'food' },
    { id: 'fun', name: 'Fun', parent_id: null, monthly_budget: 30000 }, { id: 'old', name: 'Old', parent_id: null, deleted_at: 'x' }],
  recurring: [{ id: 'net', name: 'Internet', type: 'expense', amount: 30000, account_id: 'cih', day_of_month: 15, starts_on: '2026-01-01', active: true }],
  goals: [{ id: 'g', name: 'Laptop', target_amount: 800000, account_id: 'ep', target_date: '2027-06-01' }],
  transactions: [
    { id: 't1', type: 'expense', amount: 1500, account_id: 'cih', category_id: 'bf', occurred_on: '2026-12-01', note: 'msemen', status: 'confirmed' },
    { id: 't2', type: 'expense', amount: 60000, account_id: 'cih', category_id: 'food', occurred_on: '2026-11-28', note: 'courses', status: 'confirmed' },
    { id: 't3', type: 'expense', amount: 25000, account_id: 'cih', category_id: 'fun', occurred_on: '2026-12-02', note: 'billard', status: 'pending' },
    { id: 'p1', type: 'expense', amount: 90000, account_id: 'cih', category_id: 'food', occurred_on: '2026-11-10', note: 'courses', status: 'confirmed' }, // previous cycle
    { id: 's1', type: 'transfer', amount: 50000, account_id: 'cih', to_account_id: 'ep', goal_id: 'g', occurred_on: '2026-11-30', status: 'confirmed' },
    { id: 'x', type: 'expense', amount: 99999, account_id: 'cih', category_id: 'fun', occurred_on: '2026-12-01', deleted_at: 'y' },
  ],
}
const f = buildFacts(data, today)
check('cycle day 10 of 30', f.cycle.start === '2026-11-25' && f.cycle.day === 10 && f.cycle.days === 30, JSON.stringify(f.cycle))
check('spendable excludes savings, counts pending, ignores deleted', f.spendable === 400000 - 1500 - 60000 - 25000 - 90000 - 50000, f.spendable)
check('savings', f.savings === 150000)
check('spent this cycle', f.spent === 86500)
check('group totals include subs; usual = 3-cycle average', f.groups.find((g) => g.name === 'Food')?.spent === 61500 && f.groups.find((g) => g.name === 'Food').usual === 30000, JSON.stringify(f.groups))
check('budgets: Fun at 83 %', Math.round(f.budgets.find((b) => b.name === 'Fun').ratio * 100) === 83)
check('goal progress', f.goals[0].saved === 50000 && f.goals[0].perMonth === Math.ceil(750000 / 6))
check('biggest first', f.biggest[0].amount === 60000 && f.biggest[0].category === 'Food')
check('review count', f.toReview === 1)
const text = factsText(f)
check('text has the key lines', text.includes('day 10 of 30') && text.includes('Fun: 250 MAD of 300 MAD (83 %)') && text.includes('Laptop: 500 MAD of 8 000 MAD'), text)
check('text never prints raw centimes', !/\b86500\b/.test(text))

const big = { id: 'new', type: 'expense', amount: 150000, account_id: 'cih', category_id: 'fun', occurred_on: '2026-12-04', status: 'confirmed' }
const w = whatIf(data, today, big)
check('what-if: one-off — end balance drops by exactly the purchase', w.before.endBalance - w.after.endBalance === 150000, JSON.stringify([w.before, w.after]))
check('what-if: run-out appears', w.before.runOutOn === null && w.after.runOutOn !== null, JSON.stringify([w.before.runOutOn, w.after.runOutOn]))
check('what-if: budget before/after for its category', w.before.budget.spent === 25000 && w.after.budget.spent === 175000)
check('what-if: recorded purchase is not double-counted', whatIf({ ...data, transactions: [...data.transactions, big] }, today, big).after.endBalance === w.after.endBalance)
check('goals need per month', w.goalsPerMonth === 125000)

const small = (amount, category_id = 'bf') => ({ id: 'n', type: 'expense', amount, account_id: 'cih', category_id, occurred_on: '2026-12-04' })
check('299 MAD in a calm category with plenty left: not notable', !isNotable({ spendable: 1000000, budget: { ratio: 0.2 } }, small(29900)))
check('299 MAD when only 1 735 MAD is spendable (17 %): notable', isNotable(whatIf(data, today, small(29900)).before, small(29900)))
check('300 MAD: notable', isNotable(whatIf(data, today, small(30000)).before, small(30000)))
check('small expense in a category at 80 %+: notable', isNotable(whatIf(data, today, small(1000, 'fun')).before, small(1000, 'fun')))
check('≥ 10 % of spendable: notable', isNotable({ spendable: 100000, budget: null }, small(10000)))
check('nothing left to spend: any expense notable', isNotable({ spendable: -500, budget: null }, small(100)))
check('income never notable', !isNotable({ spendable: 1, budget: null }, { ...small(999999), type: 'income' }))
check('empty data works', buildFacts({ settings: null, accounts: [], transactions: [], recurring: [], categories: [], goals: [] }, today).spent === 0)

console.log(`facts: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
