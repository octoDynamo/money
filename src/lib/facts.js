// The advisor's view of your finances: a numbers-only snapshot built from the same functions the app
// uses, so every figure the model quotes matches what you see. Pure: shared by the app and the laptop worker.
import { balances } from './ledger.js'
import { cycleFor } from './cycle.js'
import { budgetStatus, dailyAllowance, goalProgress, planCycle } from './planning.js'

const live = (rows = []) => rows.filter((r) => !r.deleted_at)
const fmt = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })
export const dh = (c) => `${fmt.format(Math.round(c / 100)).replace(/\s/g, ' ')} MAD`

// Expense totals per top-level category (a sub's spending counts for its group) between two dates.
function byGroup(categories, expenses) {
  const parentOf = new Map(categories.map((c) => [c.id, c.parent_id]))
  const out = new Map()
  for (const t of expenses) {
    const group = t.category_id ? (parentOf.get(t.category_id) ?? t.category_id) : null
    out.set(group, (out.get(group) ?? 0) + t.amount)
  }
  return out
}

// data: { settings, accounts, transactions, recurring, categories, goals }; today: Date (local midnight).
export function buildFacts(data, today) {
  const tx = live(data.transactions)
  const categories = live(data.categories)
  const names = new Map(categories.map((c) => [c.id, c.name]))
  const cycle = cycleFor(data.settings?.payday ?? null, 0, today)
  const iso = cycle.today
  const inRange = (from, to) => tx.filter((t) => t.occurred_on >= from && t.occurred_on <= to)
  const now = inRange(cycle.start, iso)
  const expenses = now.filter((t) => t.type === 'expense')

  const accounts = balances(data.accounts, tx)
  const spendable = accounts.filter((a) => a.type !== 'savings').reduce((s, a) => s + a.balance, 0)
  const savings = accounts.filter((a) => a.type === 'savings').reduce((s, a) => s + a.balance, 0)
  const p = planCycle({ spendable, transactions: tx, recurring: live(data.recurring), categories, payday: data.settings?.payday ?? null, today, alertLevel: data.settings?.low_balance_alert ?? null })
  const goals = live(data.goals).map((g) => ({ name: g.name, target: g.target_amount, targetDate: g.target_date ?? null, ...goalProgress(g, tx, iso) }))
  const goalsNeed = goals.reduce((s, g) => s + (g.done ? 0 : g.perMonth ?? 0), 0)

  // This cycle vs the average of the 3 previous cycles, per group.
  const current = byGroup(categories, expenses)
  const past = [1, 2, 3].map((n) => { const c = cycleFor(data.settings?.payday ?? null, -n, today); return byGroup(categories, inRange(c.start, c.end).filter((t) => t.type === 'expense')) })
  const groups = [...new Set([...current.keys(), ...past.flatMap((m) => [...m.keys()])])]
    .map((id) => ({ name: id ? names.get(id) ?? 'Deleted category' : 'Uncategorized', spent: current.get(id) ?? 0, usual: Math.round(past.reduce((s, m) => s + (m.get(id) ?? 0), 0) / 3) }))
    .filter((g) => g.spent || g.usual)
    .sort((a, b) => b.spent - a.spent)

  return {
    asOf: iso,
    cycle: { start: cycle.start, end: cycle.end, day: cycle.days.indexOf(iso) + 1, days: cycle.days.length },
    spendable,
    savings,
    accounts: accounts.filter((a) => !a.archived).map((a) => ({ name: a.name, type: a.type, balance: a.balance })),
    income: now.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0),
    spent: expenses.reduce((s, t) => s + t.amount, 0),
    groups,
    budgets: budgetStatus(categories, expenses).map((b) => ({ id: b.id, name: b.name, budget: b.budget, spent: b.spent, left: b.left, ratio: b.ratio })),
    projection: { dailyAverage: p.dailyAverage, endBalance: p.endBalance, runOutOn: p.runOutOn, belowAlertOn: p.belowAlertOn, nextPayday: p.nextPayday, upcoming: p.upcoming, reserved: p.reserved, reservedTotal: p.reservedTotal },
    // Everyday money per day until payday, after scheduled items, unpaid fixed costs and goal savings.
    allowance: { ...dailyAllowance({ spendable, projection: p, today: iso, goals: goalsNeed }), goals: goalsNeed },
    goals,
    biggest: [...expenses].sort((a, b) => b.amount - a.amount).slice(0, 5)
      .map((t) => ({ note: t.note ?? '', amount: t.amount, category: names.get(t.category_id) ?? 'Uncategorized', date: t.occurred_on })),
    toReview: tx.filter((t) => t.status === 'pending').length,
  }
}

// The snapshot as plain lines for the model's prompt.
export function factsText(f) {
  const pct = (r) => `${Math.round(r * 100)} %`
  const lines = [
    `As of ${f.asOf}. Budget cycle ${f.cycle.start} → ${f.cycle.end} (day ${f.cycle.day} of ${f.cycle.days}). Next payday ${f.projection.nextPayday}.`,
    `Spendable money: ${dh(f.spendable)}. Savings accounts: ${dh(f.savings)}.`,
    `Accounts: ${f.accounts.map((a) => `${a.name} (${a.type}) ${dh(a.balance)}`).join('; ') || 'none'}.`,
    `This cycle so far: income ${dh(f.income)}, spent ${dh(f.spent)}.`,
    'Spending by category this cycle (usual = average of the last 3 cycles):',
    ...f.groups.slice(0, 10).map((g) => `- ${g.name}: ${dh(g.spent)} (usual ${dh(g.usual)})`),
    'Budgets:',
    ...(f.budgets.length ? f.budgets.map((b) => `- ${b.name}: ${dh(b.spent)} of ${dh(b.budget)} (${pct(b.ratio)}), ${b.left >= 0 ? `${dh(b.left)} left` : `${dh(-b.left)} over`}`) : ['- none set']),
    `Everyday spending (fixed costs and recurring entries left out): about ${dh(f.projection.dailyAverage)} a day lately; ${dh(f.allowance.perDay)} a day is what can be spent until payday. ${f.projection.runOutOn ? `Money runs out on ${f.projection.runOutOn}, before payday.` : `About ${dh(f.projection.endBalance)} left on payday.`}${f.projection.belowAlertOn && !f.projection.runOutOn ? ` Drops below the alert level on ${f.projection.belowAlertOn}.` : ''}`,
    `Set aside for fixed costs not paid yet this cycle: ${f.projection.reserved.map((r) => `${r.name} ${dh(r.amount)}`).join('; ') || 'nothing'}.`,
    `Scheduled before payday: ${f.projection.upcoming.map((u) => `${u.name} ${u.amount < 0 ? '−' : '+'}${dh(Math.abs(u.amount))} on ${u.date}`).join('; ') || 'nothing'}.`,
    'Savings goals:',
    ...(f.goals.length ? f.goals.map((g) => `- ${g.name}: ${dh(g.saved)} of ${dh(g.target)} (${pct(Math.max(g.ratio, 0))})${g.done ? ', reached' : g.perMonth ? `, needs ${dh(g.perMonth)} a month to reach it by ${g.targetDate}` : `, ${dh(g.left)} to go, no date`}`) : ['- none']),
    `Biggest expenses this cycle: ${f.biggest.map((b) => `${b.note || b.category} ${dh(b.amount)} (${b.category}, ${b.date})`).join('; ') || 'none'}.`,
    `Entries waiting for review: ${f.toReview}.`,
  ]
  return lines.join('\n')
}

// Before/after numbers for one purchase (already recorded or hypothetical). The purchase is treated as a
// one-off: it leaves your balance once, but doesn't raise the daily average the projection extrapolates.
export function whatIf(data, today, purchase) {
  const without = { ...data, transactions: live(data.transactions).filter((t) => t.id !== purchase.id) }
  const withIt = { ...without, transactions: [...without.transactions, purchase] }
  const budgetOf = (f) => f.budgets.find((b) => b.id === purchase.category_id)
    ?? f.budgets.find((b) => b.id === live(data.categories).find((c) => c.id === purchase.category_id)?.parent_id) ?? null
  const before = buildFacts(without, today)
  const after = buildFacts(withIt, today)
  const spendableAfter = before.spendable - (purchase.type === 'expense' ? purchase.amount : 0)
  const p = planCycle({ spendable: spendableAfter, transactions: without.transactions, recurring: live(data.recurring), categories: live(data.categories),
    payday: data.settings?.payday ?? null, today, alertLevel: data.settings?.low_balance_alert ?? null })
  const goalsPerMonth = before.goals.reduce((s, g) => s + (g.done ? 0 : g.perMonth ?? 0), 0)
  return {
    before: { spendable: before.spendable, endBalance: before.projection.endBalance, runOutOn: before.projection.runOutOn, budget: budgetOf(before) },
    after: { spendable: spendableAfter, endBalance: p.endBalance, runOutOn: p.runOutOn, budget: budgetOf(after) },
    goalsPerMonth,
    facts: after,
  }
}

// Worth a verdict: a big amount, a big share of what's left, or a category already near its budget.
export function isNotable(before, purchase, { minAmount = 30000, share = 0.1, budgetRatio = 0.8 } = {}) {
  if (purchase.type !== 'expense') return false
  if (purchase.amount >= minAmount) return true
  if (before.spendable <= 0 || purchase.amount >= before.spendable * share) return true
  return !!before.budget && before.budget.ratio >= budgetRatio
}
