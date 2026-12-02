import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import { formatDh } from './lib/money'
import { dayLabel } from './lib/dates'
import { toneFor } from './lib/greeting'
import { IncomeIcon, TransferIcon } from './icons'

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
    return { title: 'Transfer', detail: `${t.account.name} → ${t.to_account.name}`, sign: '', icon: <TransferIcon size={18} />, tone: 'neutral' }
  }
  const where = t.note ? `${t.note} · ${t.account.name}` : t.account.name
  if (t.type === 'income') {
    return { title: t.category?.name ?? 'Income', detail: where, sign: '+', icon: <IncomeIcon size={18} />, tone: 'income' }
  }
  const title = t.category?.name ?? 'No category'
  return { title, detail: where, sign: '−', icon: title[0].toUpperCase(), tone: t.category ? toneFor(title) : 'neutral' }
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
                const { title, detail, sign, icon, tone } = describe(t)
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
