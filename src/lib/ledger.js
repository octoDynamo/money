// Calculations done on the phone from local rows (replaces the account_balances view).
import { live } from './db'

export function balances(accounts, transactions) {
  const total = new Map(live(accounts).map((a) => [a.id, a.opening_balance ?? 0]))
  for (const t of live(transactions)) {
    if (t.status && t.status !== 'confirmed') continue
    if (t.type === 'income' && total.has(t.account_id)) total.set(t.account_id, total.get(t.account_id) + t.amount)
    if (t.type === 'expense' && total.has(t.account_id)) total.set(t.account_id, total.get(t.account_id) - t.amount)
    if (t.type === 'transfer') {
      if (total.has(t.account_id)) total.set(t.account_id, total.get(t.account_id) - t.amount)
      if (total.has(t.to_account_id)) total.set(t.to_account_id, total.get(t.to_account_id) + t.amount)
    }
  }
  return live(accounts)
    .filter((a) => !a.archived)
    .map((a) => ({ ...a, balance: total.get(a.id) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export const byName = (rows) => [...live(rows)].sort((a, b) => a.name.localeCompare(b.name))
