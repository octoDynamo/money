// Budgets, recurring due dates and the run-out projection. Pure functions: no database, no React.
import { toISODate } from './dates.js'
import { cycleFor } from './cycle.js'

const parse = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d) }
const addDays = (iso, n) => { const d = parse(iso); d.setDate(d.getDate() + n); return toISODate(d) }
const daysIn = (y, m) => new Date(y, m + 1, 0).getDate()
const isLive = (r) => !r.deleted_at
const daysBetween = (from, to) => Math.round((parse(to) - parse(from)) / 86400000)

// ---- Fixed costs ---------------------------------------------------------------------------
// Categories marked fixed (rent, loan, school fees…) and their subcategories. Their expenses, like the
// entries recurring items post, aren't everyday spending: daily averages leave them out, so one rent
// payment doesn't make every day look expensive.
export function fixedCategories(categories = []) {
  const live = categories.filter(isLive)
  const ids = new Set(live.filter((c) => c.fixed).map((c) => c.id))
  for (const c of live) if (c.parent_id && ids.has(c.parent_id)) ids.add(c.id)
  return ids
}

// An expense that counts as everyday spending (the daily averages are made of these).
export const isEveryday = (t, fixed) => t.type === 'expense' && t.source !== 'recurring' && !fixed.has(t.category_id)

// What fixed costs still need before payday. For each fixed group: its usual amount (average of the last
// 3 cycles in which it was paid) minus what's already paid this cycle and what recurring items will post
// before payday (those are counted as scheduled already). cycles: { current, past: [most recent first] }.
export function fixedReserve({ transactions, categories, recurring = [], cycles, today, nextPayday }) {
  const live = categories.filter(isLive)
  const byId = new Map(live.map((c) => [c.id, c]))
  const fixed = fixedCategories(live)
  const groupOf = (id) => { const c = byId.get(id); return c?.parent_id && fixed.has(c.parent_id) ? c.parent_id : id }
  const spentIn = (from, to) => {
    const out = new Map()
    for (const t of transactions) {
      if (!isLive(t) || t.type !== 'expense' || !fixed.has(t.category_id) || t.occurred_on < from || t.occurred_on > to) continue
      const g = groupOf(t.category_id)
      out.set(g, (out.get(g) ?? 0) + t.amount)
    }
    return out
  }
  const paid = spentIn(cycles.current.start, today)
  const past = cycles.past.map((c) => spentIn(c.start, c.end))
  const tomorrow = addDays(today, 1)
  const lastDay = addDays(nextPayday, -1)
  const scheduled = new Map()
  for (const r of recurring.filter((r) => isLive(r) && r.active && r.type === 'expense' && fixed.has(r.category_id))) {
    const n = tomorrow <= lastDay ? dueDates(r, tomorrow, lastDay).length : 0
    if (n) scheduled.set(groupOf(r.category_id), (scheduled.get(groupOf(r.category_id)) ?? 0) + n * r.amount)
  }
  return [...new Set(live.filter((c) => fixed.has(c.id)).map((c) => groupOf(c.id)))]
    .map((id) => {
      const paidCycles = past.map((m) => m.get(id) ?? 0).filter((v) => v > 0)
      const usual = paidCycles.length ? Math.round(paidCycles.reduce((a, b) => a + b, 0) / paidCycles.length) : 0
      return { id, name: byId.get(id)?.name ?? 'Fixed costs', usual, paid: paid.get(id) ?? 0, amount: Math.max(usual - (paid.get(id) ?? 0) - (scheduled.get(id) ?? 0), 0) }
    })
    .filter((r) => r.amount > 0)
    .sort((a, b) => b.amount - a.amount)
}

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
// Walks day by day to the next payday: average everyday spending (last 30 days; fixed costs and
// recurring entries left out) plus scheduled recurring items, with unpaid fixed costs (reserved) set
// aside from the start. Returns when money would run out or dip below the alert level.
export function project({ spendable, transactions, recurring, nextPayday, today, alertLevel = null, fixed = new Set(), reserved = [] }) {
  const since = addDays(today, -29)
  const variable = transactions
    .filter((t) => isLive(t) && isEveryday(t, fixed) && t.occurred_on >= since && t.occurred_on <= today)
    .reduce((s, t) => s + t.amount, 0)
  const dailyAverage = Math.round(variable / 30)
  const tomorrow = addDays(today, 1)
  const lastDay = addDays(nextPayday, -1)
  const upcoming = recurring
    .filter((r) => isLive(r) && r.active)
    .flatMap((r) => (tomorrow <= lastDay ? dueDates(r, tomorrow, lastDay) : []).map((date) => ({ date, name: r.name, amount: r.type === 'income' ? r.amount : -r.amount })))
    .sort((a, b) => a.date.localeCompare(b.date))

  const reservedTotal = reserved.reduce((s, r) => s + r.amount, 0)
  let balance = spendable - reservedTotal
  let runOutOn = null
  let belowAlertOn = null
  for (let day = tomorrow; day <= lastDay; day = addDays(day, 1)) {
    balance -= dailyAverage
    for (const e of upcoming) if (e.date === day) balance += e.amount
    if (runOutOn === null && balance < 0) runOutOn = day
    if (belowAlertOn === null && alertLevel !== null && balance < alertLevel) belowAlertOn = day
  }
  return { spendable, dailyAverage, upcoming, reserved, reservedTotal, endBalance: balance, runOutOn, belowAlertOn, nextPayday }
}

// The projection for the current cycle, fixed costs included. today: Date (local midnight).
export function planCycle({ spendable, transactions, recurring, categories = [], payday = null, today, alertLevel = null }) {
  const current = cycleFor(payday, 0, today)
  const nextPayday = addDays(current.end, 1)
  const live = transactions.filter(isLive)
  const reserved = fixedReserve({
    transactions: live, categories, recurring, today: current.today, nextPayday,
    cycles: { current, past: [1, 2, 3].map((n) => cycleFor(payday, -n, today)) },
  })
  return project({ spendable, transactions: live, recurring, nextPayday, today: current.today, alertLevel, fixed: fixedCategories(categories), reserved })
}

// What can go to everyday spending each day from today until the day before payday, once scheduled
// items, unpaid fixed costs and goal savings (goals: amount needed this month) are taken out.
export function dailyAllowance({ spendable, projection, today, goals = 0 }) {
  const daysLeft = Math.max(daysBetween(today, projection.nextPayday), 1)
  const scheduled = projection.upcoming.reduce((s, u) => s + u.amount, 0)
  const available = spendable + scheduled - (projection.reservedTotal ?? 0) - goals
  return { perDay: Math.max(Math.floor(available / daysLeft), 0), available, daysLeft }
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
