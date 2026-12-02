// Which push alerts a user should get today. Pure: shared by the app's tests and the server function.
import { balances } from './ledger.js'
import { cycleFor } from './cycle.js'
import { budgetStatus, dueDates, project } from './planning.js'

const fmt = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })
const dh = (c) => `${fmt.format(Math.round(c / 100)).replace(/ /g, ' ')} MAD`
const dayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const label = (iso) => dayFmt.format(new Date(`${iso}T12:00:00Z`))
const live = (rows) => rows.filter((r) => !r.deleted_at)

// today: Date at local midnight of the user's day. Each alert has kind + ref used to send it only once.
export function computeAlerts({ settings, accounts, transactions, recurring, categories }, today) {
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)
  const tomorrowIso = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`
  const tx = live(transactions)
  const cycle = cycleFor(settings?.payday ?? null, 0, today)
  const alerts = []

  // 1. Budgets: once per cycle when a category passes 80 %, and once when it goes over.
  const expenses = tx.filter((t) => t.type === 'expense' && t.occurred_on >= cycle.start && t.occurred_on <= cycle.end)
  for (const b of budgetStatus(categories, expenses)) {
    if (b.ratio >= 1) alerts.push({ kind: 'budget-over', ref: `${b.id}:${cycle.start}`, title: `${b.name}: budget exceeded`, body: `${dh(b.spent)} spent of ${dh(b.budget)} this cycle.` })
    else if (b.ratio >= 0.8) alerts.push({ kind: 'budget-near', ref: `${b.id}:${cycle.start}`, title: `${b.name}: ${Math.round(b.ratio * 100)} % of budget used`, body: `${dh(b.left)} left until payday.` })
  }

  // 2. Recurring items due tomorrow.
  for (const r of live(recurring).filter((r) => r.active)) {
    if (dueDates(r, tomorrowIso, tomorrowIso).length) {
      alerts.push({ kind: 'recurring', ref: `${r.id}:${tomorrowIso}`, title: `${r.name} tomorrow`, body: `${r.type === 'income' ? '+' : '−'}${dh(r.amount)} will be logged automatically.` })
    }
  }

  // 3. Projection: running out before payday, or dipping below the alert level.
  const spendable = balances(accounts, tx).filter((a) => a.type !== 'savings').reduce((s, a) => s + a.balance, 0)
  const nextPaydayDate = new Date(...cycle.end.split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0)))
  nextPaydayDate.setDate(nextPaydayDate.getDate() + 1)
  const nextPayday = `${nextPaydayDate.getFullYear()}-${String(nextPaydayDate.getMonth() + 1).padStart(2, '0')}-${String(nextPaydayDate.getDate()).padStart(2, '0')}`
  const p = project({ spendable, transactions: tx, recurring: live(recurring), nextPayday, today: iso, alertLevel: settings?.low_balance_alert ?? null })
  if (p.runOutOn) {
    alerts.push({ kind: 'run-out', ref: `${cycle.start}:${p.runOutOn}`, title: 'Money is running low', body: `At this pace you’ll run out on ${label(p.runOutOn)}, before payday.` })
  } else if (p.belowAlertOn) {
    alerts.push({ kind: 'low-balance', ref: `${cycle.start}:${p.belowAlertOn}`, title: 'Heads up', body: `You’re on track to drop below ${dh(settings.low_balance_alert)} on ${label(p.belowAlertOn)}.` })
  }
  return alerts
}
