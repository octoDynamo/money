import { parse } from '../src/lib/parser.js'
const accounts = [{ id: 'cih', name: 'CIH', type: 'bank' }, { id: 'cash', name: 'Cash', type: 'cash' }, { id: 'ep', name: 'Épargne', type: 'savings' }]
const categories = [{ id: 'tr', name: 'Transport' }, { id: 'cafe', name: 'Café' }, { id: 'co', name: 'Courses' }]
const rules = new Map([['hanout', 'co'], ['msemen', 'cafe']])
const today = new Date(2026, 11, 2) // Wed 2 Dec 2026
const opts = { accounts, categories, rules, today, defaultAccountId: 'cih' }
let pass = 0, fail = 0
function t(text, expected) {
  const got = parse(text, opts).map(({ amount, date, accountId, toAccountId, type, categoryId, suggestion }) =>
    ({ amount, date, accountId, ...(toAccountId ? { toAccountId } : {}), type, ...(categoryId ? { categoryId } : {}), ...(suggestion ? { suggestion: `${suggestion.parent}/${suggestion.sub}` } : {}) }))
  const ok = JSON.stringify(got) === JSON.stringify(expected)
  if (ok) pass++
  else fail++
  if (!ok) console.log('FAIL', JSON.stringify(text), '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(expected))
}
const E = (amount, extra = {}) => ({ amount, date: '2026-12-02', accountId: 'cih', type: 'expense', ...extra })
t('taxi 35', [E(3500, { categoryId: 'tr', suggestion: 'Transport/Taxi' })])
t('taxi 35 cash, café 12 et courses 240 CIH hier', [
  E(3500, { accountId: 'cash', categoryId: 'tr', suggestion: 'Transport/Taxi' }), E(1200, { accountId: 'cash', categoryId: 'cafe' }),
  E(24000, { date: '2026-12-01', categoryId: 'co' })])
t('taxi 35 café 12', [E(3500, { categoryId: 'tr', suggestion: 'Transport/Taxi' }), E(1200, { categoryId: 'cafe' })])
t('taxi 35 cash café 12', [E(3500, { accountId: 'cash', categoryId: 'tr', suggestion: 'Transport/Taxi' }), E(1200, { accountId: 'cash', categoryId: 'cafe' })])
t('café 12,50', [E(1250, { categoryId: 'cafe' })])
t('café 12.5', [E(1250, { categoryId: 'cafe' })])
t('loyer 3 500', [E(350000, { suggestion: 'Home/Rent' })])
t('loyer 3.500 dh', [E(350000, { suggestion: 'Home/Rent' })])
t('loyer 3500dh', [E(350000, { suggestion: 'Home/Rent' })])
t('1 200 dhs marjane', [E(120000, { suggestion: 'Food/Groceries' })])
t("j'ai payé le petit taxi 20 dh en liquide", [E(2000, { accountId: 'cash', categoryId: 'tr', suggestion: 'Transport/Taxi' })])
t('hanout 45', [E(4500, { categoryId: 'co' })])
t('msemen 10 et atay 5', [E(1000, { categoryId: 'cafe' }), E(500, { categoryId: 'cafe' })])
t('hier pizza 80', [E(8000, { date: '2026-12-01', suggestion: 'Food/Restaurants' })])
t('avant-hier essence 300 carte', [E(30000, { date: '2026-11-30', categoryId: 'tr', suggestion: 'Transport/Fuel' })])
t('lundi cinema 60', [E(6000, { date: '2026-11-30', suggestion: 'Fun/Cinema' })])
t('mercredi café 10', [E(1000, { categoryId: 'cafe' })])
t('28/11 pharmacie 120', [E(12000, { date: '2026-11-28', suggestion: 'Health/Pharmacy' })])
t('25/12 cadeau 200', [E(20000, { date: '2025-12-25' })])
t('salaire 8000', [{ amount: 800000, date: '2026-12-02', accountId: 'cih', type: 'income' }])
t('retrait 500', [{ amount: 50000, date: '2026-12-02', accountId: 'cih', toAccountId: 'cash', type: 'transfer' }])
t('versement 1000 cih', [{ amount: 100000, date: '2026-12-02', accountId: 'cash', toAccountId: 'cih', type: 'transfer' }])
t('coffee 15 and uber 40 yesterday', [E(1500, { categoryId: 'cafe' }), E(4000, { date: '2026-12-01', categoryId: 'tr', suggestion: 'Transport/Taxi' })])
t('chrit khobz 4 w lait 8 lbare7', [E(400, { suggestion: 'Food/Groceries' }), E(800, { date: '2026-12-01', suggestion: 'Food/Groceries' })])
t('cadeau', [{ amount: null, date: '2026-12-02', accountId: 'cih', type: 'expense' }])
t('', [])
t('  ,  et ', [])
t('épargne 200 courses', [E(20000, { accountId: 'ep', categoryId: 'co' })])
t('Café 12 CASH', [E(1200, { accountId: 'cash', categoryId: 'cafe' })])
t('taxi 35 + café 12', [E(3500, { categoryId: 'tr', suggestion: 'Transport/Taxi' }), E(1200, { categoryId: 'cafe' })])
const conf = parse('taxi 35, hanout 20, pizza 50, truc 10, cadeau', opts).map((i) => i.confidence)
console.log('confidence', conf)
const kw = parse('petit taxi 20, hanout 5', opts).map((i) => [i.keyword, i.note])
console.log('keywords', JSON.stringify(kw))
console.log(`${pass} passed, ${fail} failed`)
pass = 0; fail = 0
t('taxi 35,café 12', [E(3500, { categoryId: 'tr', suggestion: 'Transport/Taxi' }), E(1200, { categoryId: 'cafe' })])
t('1,200 marjane', [E(120000, { suggestion: 'Food/Groceries' })])
t('15 café, 20 taxi', [E(1500, { categoryId: 'cafe' }), E(2000, { categoryId: 'tr', suggestion: 'Transport/Taxi' })])
t('café 12, 35 taxi cash', [E(1200, { categoryId: 'cafe' }), E(3500, { accountId: 'cash', categoryId: 'tr', suggestion: 'Transport/Taxi' })])
// Subcategories: with Food › Breakfast present, msemen goes to the sub directly.
const subOpts = { ...opts, categories: [...categories, { id: 'food', name: 'Food' }, { id: 'bf', name: 'Breakfast', parent_id: 'food' }], rules: new Map() }
const sub = parse('msemen 10, billard 40', subOpts).map((i) => [i.categoryId, i.suggestion && `${i.suggestion.parent}/${i.suggestion.sub}`])
if (JSON.stringify(sub) === JSON.stringify([['bf', undefined], [null, 'Fun/Billiard']])) pass++
else { fail++; console.log('FAIL subs', JSON.stringify(sub)) }
console.log(`extra: ${pass} passed, ${fail} failed`)
