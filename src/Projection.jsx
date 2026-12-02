import { useLiveQuery } from 'dexie-react-hooks'
import { getDb, live } from './lib/db'
import { balances } from './lib/ledger'
import { cycleFor } from './lib/cycle'
import { project } from './lib/planning'
import { formatDhShort } from './lib/money'
import { todayISO } from './lib/dates'

const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
const label = (iso) => { const [y, m, d] = iso.split('-').map(Number); return day.format(new Date(y, m - 1, d)) }

// "At this pace you'll run out on …" — spendable money = bank + cash (savings excluded).
export default function Projection({ payday, alertLevel }) {
  const db = getDb()
  const p = useLiveQuery(async () => {
    const tx = await db.transactions.toArray()
    const spendable = balances(await db.accounts.toArray(), tx).filter((a) => a.type !== 'savings').reduce((s, a) => s + a.balance, 0)
    const cycle = cycleFor(payday, 0)
    const [y, m, d] = cycle.end.split('-').map(Number)
    const next = new Date(y, m - 1, d + 1)
    const nextPayday = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`
    return project({ spendable, transactions: live(tx), recurring: live(await db.recurring.toArray()), nextPayday, today: todayISO(), alertLevel })
  }, [db, payday, alertLevel])
  if (!p || (p.dailyAverage === 0 && p.upcoming.length === 0)) return null

  const tone = p.runOutOn ? 'over' : p.belowAlertOn ? 'near' : 'ok'
  return (
    <section className={`projection ${tone}`} aria-live="polite">
      <p className="projection-head">
        {p.runOutOn
          ? <>At this pace you’ll run out on <strong>{label(p.runOutOn)}</strong>.</>
          : <>You’ll have about <strong>{formatDhShort(p.endBalance)}</strong> left on payday.</>}
      </p>
      <p className="projection-detail">
        {formatDhShort(p.dailyAverage)} a day on average
        {p.upcoming.length > 0 && ` · ${p.upcoming.length} scheduled before payday (${p.upcoming.map((e) => e.name).join(', ')})`}
        {!p.runOutOn && p.belowAlertOn && ` · below your alert level from ${label(p.belowAlertOn)}`}
      </p>
    </section>
  )
}
