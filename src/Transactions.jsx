import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import { formatDh } from './lib/money'
import { dayLabel } from './lib/dates'

function fetchTransactions() {
  return supabase
    .from('transactions')
    .select(`id, type, amount, occurred_on, note, account_id, to_account_id, category_id,
      account:accounts!transactions_account_id_user_id_fkey(name),
      to_account:accounts!transactions_to_account_id_user_id_fkey(name),
      category:categories(name)`)
    .order('occurred_on', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(50)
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

function describe(t) {
  if (t.type === 'transfer') {
    return { title: 'Transfer', detail: `${t.account.name} → ${t.to_account.name}`, sign: '' }
  }
  const where = t.note ? `${t.note} · ${t.account.name}` : t.account.name
  if (t.type === 'income') return { title: t.category?.name ?? 'Income', detail: where, sign: '+' }
  return { title: t.category?.name ?? 'No category', detail: where, sign: '−' }
}

export default function Transactions({ refreshKey, onEdit }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let active = true
    fetchTransactions().then(({ data, error }) => {
      if (!active) return
      if (error) setError(error.message)
      else setRows(data)
    })
    return () => {
      active = false
    }
  }, [refreshKey])

  if (error) return <p className="error" role="alert">{error}</p>
  if (rows === null) return null

  return (
    <section className="transactions">
      <h2>Recent</h2>
      {rows.length === 0 ? (
        <p className="empty">Log your first expense with the + button.</p>
      ) : (
        groupByDay(rows).map(({ day, items }) => (
          <div key={day} className="day">
            <h3>{dayLabel(day)}</h3>
            <ul className="tx-list">
              {items.map((t) => {
                const { title, detail, sign } = describe(t)
                return (
                  <li key={t.id}>
                    <button className="tx-row" onClick={() => onEdit(t)}>
                      <span className="tx-main">{title}<small>{detail}</small></span>
                      <span className={`tx-amount ${t.type}`}>{sign}{formatDh(t.amount)}</span>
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