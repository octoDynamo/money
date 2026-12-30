// The model-free advisor: verdicts, reports and answers come from exact numbers.
import { judgePurchase, writeReport, answer, intentOf, amountIn, reportDue } from '../src/lib/advice.js'
let pass = 0, fail = 0
const check = (name, ok, extra = '') => { if (ok) pass++; else { fail++; console.log('FAIL', name, extra) } }

const today = new Date(2026, 11, 4) // 4 Dec 2026, payday 25 → cycle 25 Nov – 24 Dec
const data = {
  settings: { payday: 25, low_balance_alert: null },
  accounts: [{ id: 'cih', name: 'CIH', type: 'bank', opening_balance: 400000 }, { id: 'ep', name: 'Épargne', type: 'savings', opening_balance: 100000 }],
  categories: [{ id: 'food', name: 'Food', parent_id: null, monthly_budget: 150000 }, { id: 'bf', name: 'Breakfast', parent_id: 'food' },
    { id: 'fun', name: 'Fun', parent_id: null, monthly_budget: 30000 }],
  recurring: [{ id: 'net', name: 'Internet', type: 'expense', amount: 30000, account_id: 'cih', day_of_month: 15, starts_on: '2026-01-01', active: true }],
  goals: [{ id: 'g', name: 'Laptop', target_amount: 800000, account_id: 'ep', target_date: '2027-06-01' }],
  transactions: [
    { id: 't1', type: 'expense', amount: 1500, account_id: 'cih', category_id: 'bf', occurred_on: '2026-12-01', note: 'msemen', status: 'confirmed' },
    { id: 't2', type: 'expense', amount: 60000, account_id: 'cih', category_id: 'food', occurred_on: '2026-11-28', note: 'courses', status: 'confirmed' },
    { id: 't3', type: 'expense', amount: 25000, account_id: 'cih', category_id: 'fun', occurred_on: '2026-12-02', note: 'billard', status: 'confirmed' },
    { id: 'p1', type: 'expense', amount: 90000, account_id: 'cih', category_id: 'food', occurred_on: '2026-11-10', note: 'courses', status: 'confirmed' },
    { id: 'i1', type: 'income', amount: 900000, account_id: 'cih', occurred_on: '2026-10-25', note: 'salaire', status: 'confirmed' },
    { id: 's1', type: 'transfer', amount: 50000, account_id: 'cih', to_account_id: 'ep', goal_id: 'g', occurred_on: '2026-11-30', status: 'confirmed' },
  ],
}

// Verdicts
const coffee = { id: 'c', type: 'expense', amount: 1200, account_id: 'cih', category_id: 'bf', occurred_on: '2026-12-04' }
check('small purchase: no verdict', judgePurchase(data, today, coffee) === null)
const tv = { id: 'tv', type: 'expense', amount: 1500000, account_id: 'cih', category_id: 'fun', occurred_on: '2026-12-04', note: 'tv' }
const risky = judgePurchase({ ...data, transactions: [...data.transactions, tv] }, today, tv)
check('huge purchase is risky', risky?.verdict === 'risky', JSON.stringify(risky))
check('risky reason has numbers and a plan', /run out on 5 Dec/.test(risky.body) && /Nothing is left for everyday spending/.test(risky.body), risky.body)
const game = { id: 'gm', type: 'expense', amount: 10000, account_id: 'cih', category_id: 'fun', occurred_on: '2026-12-04', note: 'jeu' }
const watch = judgePurchase({ ...data, transactions: [...data.transactions, game] }, today, game)
check('budget overrun is watch', watch?.verdict === 'watch' && /Fun is now at 350 MAD of its 300 MAD budget/.test(watch.body), JSON.stringify(watch))
check('income is never judged', judgePurchase(data, today, { ...tv, type: 'income' }) === null)

// Reports
const payday = writeReport(data, today, 'payday')
check('payday title', payday.title === 'Payday report · 25 Nov – 24 Dec', payday.title)
check('payday covers last cycle', payday.text.includes('Last cycle (25 Oct – 24 Nov): 9 000 MAD in, 900 MAD out, 8 100 MAD kept'), payday.text)
check('payday sets goal money aside', /Set aside 1 250 MAD for your goals now: Laptop 1 250 MAD/.test(payday.text), payday.text)
check('payday counts recurring charges', /300 MAD in recurring charges/.test(payday.text), payday.text)
const weekly = writeReport(data, today, 'weekly')
check('weekly title', weekly.title === 'Weekly check-in · 4 Dec', weekly.title)
check('weekly flags Fun at 83 %', /To watch: Fun, 250 MAD of 300 MAD \(83 %\)/.test(weekly.text), weekly.text)
check('report text has no raw centimes', !/\b(86500|1500000|25000)\b/.test(payday.text + weekly.text))
check('reportDue: payday first', reportDue(today, '2026-11-25', []) === 'payday')
check('reportDue: weekly after payday report', reportDue(today, '2026-11-25', [{ body: 'Payday report · x', created_at: '2026-11-26T08:00:00Z' }]) === 'weekly')

// Questions
check('intent where (fr)', intentOf('Où part mon argent ?') === 'where')
check('intent afford (number only)', intentOf('tv 3000?') === 'afford')
check('intent payday', intentOf('Will I make it to payday?') === 'payday')
check('intent budgets', intentOf('How are my budgets doing?') === 'budgets')
check('intent goals', intentOf('mes objectifs') === 'goals')
check('unknown → help', intentOf('hello') === null && answer(data, today, 'hello').includes('Where does my money go'))
check('amounts', amountIn('Can I afford 2 000 MAD?') === 200000 && amountIn('1,5k') === 150000 && amountIn('350dh') === 35000 && amountIn('rien') === null)
const where = answer(data, today, 'Where does my money go this cycle?')
check('where lists Food first', /^• Food: 615 MAD/m.test(where), where)
check('afford small: yes', /^Yes, 200 MAD is affordable/.test(answer(data, today, 'Can I afford 200?')))
check('afford huge: not now', /^Not now: 20 000 MAD/.test(answer(data, today, 'Can I afford 20000?')))
check('payday answer', /^Yes\. You have/.test(answer(data, today, 'Will I make it to payday?')))
check('goals answer', /Laptop: 500 MAD of 8 000 MAD/.test(answer(data, today, 'How are my goals doing?')))
check('budgets answer', /Fun: 250 MAD of 300 MAD \(83 %\)/.test(answer(data, today, 'budgets?')))
check('save answer names the top category', /biggest category is Food/.test(answer(data, today, 'Where can I save?')))

// Fixed costs: rent (fixed category, paid on the 1st) is set aside until paid and kept out of the pace.
const withRent = {
  ...data,
  categories: [...data.categories, { id: 'home', name: 'Logement', parent_id: null, fixed: true }],
  transactions: [...data.transactions,
    { id: 'r9', type: 'expense', amount: 250000, account_id: 'cih', category_id: 'home', occurred_on: '2026-09-26', status: 'confirmed' },
    { id: 'r10', type: 'expense', amount: 250000, account_id: 'cih', category_id: 'home', occurred_on: '2026-10-26', status: 'confirmed' },
    { id: 'r11', type: 'expense', amount: 250000, account_id: 'cih', category_id: 'home', occurred_on: '2026-11-26', status: 'confirmed' }],
}
const before = answer(data, today, 'Will I make it to payday?')
const paid = answer(withRent, today, 'Will I make it to payday?')
check('rent paid this cycle: nothing set aside', !/Set aside for fixed costs/.test(paid), paid)
check('rent never raises the everyday pace', before.match(/spend about ([\d  ]+) MAD a day/)?.[1] === paid.match(/spend about ([\d  ]+) MAD a day/)?.[1], before + '\n' + paid)
const unpaid = answer({ ...withRent, transactions: withRent.transactions.filter((t) => t.id !== 'r11') }, today, 'Will I make it to payday?')
check('unpaid rent is set aside', /Set aside for fixed costs not paid yet: Logement 2 500 MAD/.test(unpaid), unpaid)

console.log(`advice: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
