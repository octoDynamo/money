// Budgets, recurring due dates and the run-out projection. Pure functions: no database, no React.
import { toISODate } from './dates.js'

const parse = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d) }
const addDays = (iso, n) => { const d = parse(iso); d.setDate(d.getDate() + n); return toISODate(d) }
const daysIn = (y, m) => new Date(y, m + 1, 0).getDate()
const isLive = (r) => !r.deleted_at

// ---- Budgets -------------------------------------------------------------------------------
// Spending per budgeted category in a set of expense rows. A group's budget covers its subs.
export function budgetStatus(categories, expenses) {
  const live = categories.filter(isLive)
  const parentOf = new Map(live.map((c) => [c.id, c.parent_id]))
  const spent = new Map()
  for (const t of expenses) {
    if (!t.category_id) continue
    spent.set(t.category_id, (spent.get(t.category_id) ?? 0) + t.amount)
    const parent = parentOf.get(t.category_id)
    if (parent) spent.set(parent, (spent.get(parent) ?? 0) + t.amount)
  }
  return live
    .filter((c) => c.monthly_budget > 0)
    .map((c) => {
      const used = spent.get(c.id) ?? 0
      return { id: c.id, name: c.name, parent_id: c.parent_id, budget: c.monthly_budget, spent: used, left: c.monthly_budget - used, ratio: used / c.monthly_budget }
    })
    .sort((a, b) => b.ratio - a.ratio)
}

// ---- Recurring -----------------------------------------------------------------------------
// Dates a recurring item falls on between from and to (inclusive), never before it starts.
export function dueDates(rec, from, to) {
  const out = []
  const start = parse(from)
  for (let d = new Date(start.getFullYear(), start.getMonth(), 1); toISODate(d) <= to; d.setMonth(d.getMonth() + 1)) {
    const day = Math.min(rec.day_of_month, daysIn(d.getFullYear(), d.getMonth()))
    const iso = toISODate(new Date(d.getFullYear(), d.getMonth(), day))
    if (iso >= from && iso <= to && iso >= rec.starts_on) out.push(iso)
  }
  return out
}

// Same recurring item + same date always gives the same id, so two devices can never post it twice.
export async function occurrenceId(recurringId, date) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${recurringId}:${date}`))).slice(0, 16)
  bytes[6] = (bytes[6] & 0x0f) | 0x80 // version 8 (custom)
  bytes[8] = (bytes[8] & 0x3f) | 0x80 // RFC 4122 variant
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

// Transactions that should exist for recurring items up to today (backfills at most a year).
export async function dueOccurrences(recurring, today, existingIds) {
  const from = addDays(today, -366)
  const rows = []
  for (const rec of recurring.filter((r) => isLive(r) && r.active)) {
    for (const date of dueDates(rec, from, today)) {
      const id = await occurrenceId(rec.id, date)
      if (existingIds.has(id)) continue // already posted — or posted then deleted on purpose
      rows.push({
        id, type: rec.type, amount: rec.amount, account_id: rec.account_id, to_account_id: null,
        category_id: rec.type === 'expense' ? rec.category_id ?? null : null,
        occurred_on: date, note: rec.name, source: 'recurring', recurring_id: rec.id, status: 'confirmed',
      })
    }
  }
  return rows
}

// ---- Projection ----------------------------------------------------------------------------
// Walks day by day to the next payday: average daily spending (last 30 days, recurring excluded)
// plus scheduled recurring items. Returns when money would run out or dip below the alert level.
export function project({ spendable, transactions, recurring, nextPayday, today, alertLevel = null }) {
  const since = addDays(today, -29)
  const variable = transactions
    .filter((t) => isLive(t) && t.type === 'expense' && t.source !== 'recurring' && t.occurred_on >= since && t.occurred_on <= today)
    .reduce((s, t) => s + t.amount, 0)
  const dailyAverage = Math.round(variable / 30)
  const tomorrow = addDays(today, 1)
  const lastDay = addDays(nextPayday, -1)
  const upcoming = recurring
    .filter((r) => isLive(r) && r.active)
    .flatMap((r) => (tomorrow <= lastDay ? dueDates(r, tomorrow, lastDay) : []).map((date) => ({ date, name: r.name, amount: r.type === 'income' ? r.amount : -r.amount })))
    .sort((a, b) => a.date.localeCompare(b.date))

  let balance = spendable
  let runOutOn = null
  let belowAlertOn = null
  for (let day = tomorrow; day <= lastDay; day = addDays(day, 1)) {
    balance -= dailyAverage
    for (const e of upcoming) if (e.date === day) balance += e.amount
    if (runOutOn === null && balance < 0) runOutOn = day
    if (belowAlertOn === null && alertLevel !== null && balance < alertLevel) belowAlertOn = day
  }
  return { spendable, dailyAverage, upcoming, endBalance: balance, runOutOn, belowAlertOn, nextPayday }
}

// ---- Goals ---------------------------------------------------------------------------------
// Saved = transfers tagged with the goal into its account, minus those taken back out.
export function goalProgress(goal, transactions, today) {
  let saved = 0
  for (const t of transactions) {
    if (!isLive(t) || t.goal_id !== goal.id || t.type !== 'transfer') continue
    if (t.to_account_id === goal.account_id) saved += t.amount
    else if (t.account_id === goal.account_id) saved -= t.amount
  }
  const left = Math.max(goal.target_amount - saved, 0)
  let perMonth = null
  if (goal.target_date && left > 0 && goal.target_date > today) {
    const [y1, m1] = today.split('-').map(Number)
    const [y2, m2] = goal.target_date.split('-').map(Number)
    perMonth = Math.ceil(left / Math.max((y2 - y1) * 12 + (m2 - m1), 1))
  }
  return { saved, left, ratio: saved / goal.target_amount, perMonth, done: saved >= goal.target_amount }
}
