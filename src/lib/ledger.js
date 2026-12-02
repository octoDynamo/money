// Balance calculations from plain rows (used on the phone and by the alert server function).
const live = (rows) => rows.filter((r) => !r.deleted_at)

export function balances(accounts, transactions, { includeArchived = false } = {}) {
  const total = new Map(live(accounts).map((a) => [a.id, a.opening_balance ?? 0]))
  for (const t of live(transactions)) {
    if (t.type === 'income' && total.has(t.account_id)) total.set(t.account_id, total.get(t.account_id) + t.amount)
    if (t.type === 'expense' && total.has(t.account_id)) total.set(t.account_id, total.get(t.account_id) - t.amount)
    if (t.type === 'transfer') {
      if (total.has(t.account_id)) total.set(t.account_id, total.get(t.account_id) - t.amount)
      if (total.has(t.to_account_id)) total.set(t.to_account_id, total.get(t.to_account_id) + t.amount)
    }
  }
  return live(accounts)
    .filter((a) => includeArchived || !a.archived)
    .map((a) => ({ ...a, balance: total.get(a.id) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export const byName = (rows) => [...live(rows)].sort((a, b) => a.name.localeCompare(b.name))
