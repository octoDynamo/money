import { useRef } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Page from './Page'
import RecurringSheet from './RecurringSheet'
import { getDb, live } from './lib/db'
import { dueDates } from './lib/planning'
import { formatDh } from './lib/money'
import { dayLabel, todayISO, toISODate } from './lib/dates'
import { ChevronRight } from './icons'

const nextDate = (r) => {
  const from = todayISO()
  const d = new Date(); d.setFullYear(d.getFullYear() + 1)
  return dueDates(r, from > r.starts_on ? from : r.starts_on, toISODate(d))[0]
}

export default function ManageRecurring({ onBack }) {
  const db = getDb()
  const sheet = useRef(null)
  const data = useLiveQuery(async () => ({ list: live(await db.recurring.toArray()).sort((a, b) => a.day_of_month - b.day_of_month), accounts: await db.accounts.toArray() }), [db])
  const name = (id) => data?.accounts.find((a) => a.id === id)?.name ?? '?'
  const monthly = (data?.list ?? []).filter((r) => r.active).reduce((s, r) => s + (r.type === 'expense' ? -r.amount : r.amount), 0)

  return (
    <Page title="Recurring" onBack={onBack} action={<button className="nav-btn strong" onClick={() => sheet.current.open()}>Add</button>}>
      {data?.list.length > 0 && <p className="result-summary">Each month: {formatDh(monthly)}</p>}
      <ul className="group">
        {(data?.list ?? []).map((r) => {
          const next = r.active ? nextDate(r) : null
          return (
            <li key={r.id} className="cell">
              <button className="cell-button" onClick={() => sheet.current.open(r)}>
                <span className="cell-text">{r.name}<small>Day {r.day_of_month} · {name(r.account_id)}{next ? ` · next ${dayLabel(next)}` : ' · paused'}</small></span>
                <span />
                <span className={`cell-value ${r.type}`}>{r.type === 'income' ? '+' : '−'}{formatDh(r.amount)}<ChevronRight size={16} className="disclosure" /></span>
              </button>
            </li>
          )
        })}
      </ul>
      {data?.list.length === 0 && <p className="group-footer">Add rent, internet, phone, subscriptions or your salary — they’ll be logged automatically every month.</p>}
      <RecurringSheet ref={sheet} />
    </Page>
  )
}
