import { useLiveQuery } from 'dexie-react-hooks'
import { getDb, live } from './lib/db'
import { formatDh } from './lib/money'
import { dayLabel } from './lib/dates'
import { toneFor } from './lib/greeting'
import { IncomeIcon, TransferIcon } from './icons'
import { rootOf } from './lib/categories'

async function recent(db) {
  const [tx, accounts, categories] = await Promise.all([db.transactions.toArray(), db.accounts.toArray(), db.categories.toArray()])
  const name = new Map(accounts.map((a) => [a.id, a.name]))
  const rows = live(tx)
    .sort((a, b) => b.occurred_on.localeCompare(a.occurred_on) || b.created_at.localeCompare(a.created_at))
    .slice(0, 50)
    .map((t) => ({ ...t, account: { name: name.get(t.account_id) ?? '?' }, to_account: t.to_account_id ? { name: name.get(t.to_account_id) ?? '?' } : null }))
  return { rows, categories }
}

// Rows arrive sorted by date, so a new group starts whenever the date changes.
function groupByDay(rows) {
  const groups = []
  for (const row of rows) {
    const last = groups.at(-1)
    if (last?.day === row.occurred_on) last.items.push(row)
    else groups.push({ day: row.occurred_on, items: [row] })
  }
  return groups
}

function describe(t, categories) {
  if (t.type === 'transfer') {
    return { title: 'Transfer', detail: `${t.account.name} → ${t.to_account.name}`, sign: '', icon: <TransferIcon size={18} />, tone: 'neutral' }
  }
  const where = t.note ? `${t.note} · ${t.account.name}` : t.account.name
  if (t.type === 'income') {
    return { title: t.category?.name ?? 'Income', detail: where, sign: '+', icon: <IncomeIcon size={18} />, tone: 'income' }
  }
  const leaf = categories.find((c) => c.id === t.category_id)
  const root = rootOf(t.category_id, categories)
  const title = leaf?.name ?? 'No category'
  const detail = root && root.id !== leaf.id ? `${root.name} · ${where}` : where
  return { title, detail, sign: '−', icon: title[0].toUpperCase(), tone: root ? toneFor(root.name) : 'neutral' }
}

export default function Transactions({ onEdit }) {
  const db = getDb()
  const data = useLiveQuery(() => recent(db), [db])

  if (!data) return null
  const { rows, categories } = data

  return (
    <section className="group-section">
      <h2 className="group-title">Recent Activity</h2>
      {rows.length === 0 ? (
        <p className="group-footer">Tap + to log your first expense.</p>
      ) : (
        groupByDay(rows).map(({ day, items }) => (
          <div key={day}>
            <h3 className="group-header">{dayLabel(day)}</h3>
            <ul className="group">
              {items.map((t) => {
                const { title, detail, sign, icon, tone } = describe(t, categories)
                return (
                  <li key={t.id} className="cell">
                    <button className="cell-button" onClick={() => onEdit(t)}>
                      <span className={`squircle tone-${tone}`} aria-hidden="true">{icon}</span>
                      <span className="cell-text">{title}<small>{detail}</small></span>
                      <span className={`cell-value ${t.type}`}>{sign}{formatDh(t.amount)}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        ))
      )}
    </section>
  )
}
