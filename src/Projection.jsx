import { useLiveQuery } from 'dexie-react-hooks'
import { getDb, live } from './lib/db'
import { buildFacts } from './lib/facts'
import { formatDhShort } from './lib/money'

const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
const label = (iso) => { const [y, m, d] = iso.split('-').map(Number); return day.format(new Date(y, m - 1, d)) }

// "You can spend X a day until payday": spendable money (bank + cash, savings excluded) plus scheduled
// items, minus fixed costs not paid yet (rent…) and goal savings, over the days left. Same numbers as
// the Advisor (lib/facts.js). Fixed costs and recurring entries aren't part of the usual daily pace.
export default function Projection({ payday, alertLevel }) {
  const db = getDb()
  const f = useLiveQuery(async () => {
    const [accounts, transactions, recurring, categories, goals] = await Promise.all([
      db.accounts.toArray(), db.transactions.toArray(), db.recurring.toArray(), db.categories.toArray(), db.goals.toArray(),
    ])
    if (!live(accounts).length) return null
    const now = new Date()
    return buildFacts({ settings: { payday, low_balance_alert: alertLevel }, accounts, transactions, recurring, categories, goals },
      new Date(now.getFullYear(), now.getMonth(), now.getDate()))
  }, [db, payday, alertLevel])
  if (!f) return null

  const a = f.allowance
  const p = f.projection
  const tone = a.perDay === 0 || p.runOutOn ? 'over' : p.dailyAverage > a.perDay || p.belowAlertOn ? 'near' : 'ok'
  const bills = p.upcoming.filter((u) => u.amount < 0)
  const details = [
    `${a.daysLeft} ${a.daysLeft === 1 ? 'day' : 'days'} left, today included`,
    p.reservedTotal > 0 && `${formatDhShort(p.reservedTotal)} set aside for ${p.reserved.map((r) => r.name).join(', ')}`,
    bills.length > 0 && `${bills.length} scheduled (${bills.map((e) => e.name).join(', ')})`,
    a.goals > 0 && `${formatDhShort(a.goals)} kept for goals`,
  ].filter(Boolean)
  const pace = p.dailyAverage > 0 && (p.runOutOn
    ? <>At your usual {formatDhShort(p.dailyAverage)} a day, you’d run out on {label(p.runOutOn)}.</>
    : <>At your usual {formatDhShort(p.dailyAverage)} a day, about {formatDhShort(p.endBalance)} would be left on payday{p.belowAlertOn ? `, below your alert level from ${label(p.belowAlertOn)}` : ''}.</>)

  return (
    <section className={`projection ${tone}`} aria-live="polite">
      <p className="projection-head">
        {a.perDay > 0
          ? <>You can spend <strong>{formatDhShort(a.perDay)} a day</strong> until payday.</>
          : <>Nothing is left for everyday spending until payday.</>}
      </p>
      <p className="projection-detail">{details.join(' · ')}</p>
      {pace && <p className="projection-detail">{pace}</p>}
    </section>
  )
}
