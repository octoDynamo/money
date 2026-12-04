import { formatDh } from './lib/money'
import { dayLabel } from './lib/dates'
import { describe } from './lib/describe'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDb } from './lib/db'
import { VERDICTS } from './lib/advisor'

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

export default function TxList({ rows, categories, accounts, onEdit }) {
  const names = new Map(accounts.map((a) => [a.id, a.name]))
  const db = getDb()
  // Purchases the advisor judged: transaction id -> verdict.
  const verdicts = useLiveQuery(async () => new Map((await db.advisor_messages.toArray())
    .filter((m) => m.kind === 'purchase' && !m.deleted_at).map((m) => [m.transaction_id, m.verdict])), [db]) ?? new Map()
  return groupByDay(rows).map(({ day, items }) => (
    <div key={day}>
      <h3 className="group-header">{dayLabel(day)}</h3>
      <ul className="group">
        {items.map((t) => {
          const { title, detail, sign, icon, tone } = describe(t, categories, names)
          return (
            <li key={t.id} className={`cell${t.status === 'pending' ? ' pending' : ''}`}>
              <button className="cell-button" onClick={() => onEdit(t)}>
                <span className={`squircle tone-${tone}`} aria-hidden="true">{icon}</span>
                <span className="cell-text">
                  {title}
                  <small>{verdicts.has(t.id) && <i className={`verdict-dot ${verdicts.get(t.id)}`} title={`Advisor: ${VERDICTS[verdicts.get(t.id)]}`} />}{t.status === 'pending' && <b className="review">Review · </b>}{t.source === 'recurring' && '↻ '}{detail}</small>
                </span>
                <span className={`cell-value ${t.type}`}>{sign}{formatDh(t.amount)}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  ))
}
