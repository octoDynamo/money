// Title, detail line, sign and icon for one transaction row.
import { toneFor } from './greeting'
import { rootOf } from './categories'
import { IncomeIcon, TransferIcon } from '../icons'

export function describe(t, categories, names) {
  const account = names.get(t.account_id) ?? '?'
  if (t.type === 'transfer') {
    return { title: t.goal_id ? 'Savings' : 'Transfer', detail: `${account} → ${names.get(t.to_account_id) ?? '?'}`, sign: '', icon: <TransferIcon size={18} />, tone: 'neutral' }
  }
  const where = t.note ? `${t.note} · ${account}` : account
  if (t.type === 'income') {
    return { title: categories.find((c) => c.id === t.category_id)?.name ?? 'Income', detail: where, sign: '+', icon: <IncomeIcon size={18} />, tone: 'income' }
  }
  const leaf = categories.find((c) => c.id === t.category_id)
  const root = rootOf(t.category_id, categories)
  const title = leaf?.name ?? 'No category'
  const detail = root && root.id !== leaf.id ? `${root.name} · ${where}` : where
  return { title, detail, sign: '−', icon: title[0].toUpperCase(), tone: root ? toneFor(root.name) : 'neutral' }
}
