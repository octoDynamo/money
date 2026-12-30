// The advisor without a language model: verdicts, reports and answers written from the app's own
// numbers (facts.js), so every figure is exact. Pure: no database, no React. Used by the Android app
// (everything on the phone) and, for verdict floors, by the laptop worker.
import { buildFacts, whatIf, isNotable, dh } from './facts.js'
import { cycleFor } from './cycle.js'
import { toISODate } from './dates.js'

const dayLabel = (iso) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`))
const pct = (r) => `${Math.round(r * 100)} %`
const sundayOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay())
const bullets = (lines) => lines.filter(Boolean).map((l) => `• ${l}`).join('\n')

// ---- Purchase verdicts ------------------------------------------------------------------------

// The verdict the numbers alone justify. (On the laptop the model may be stricter, never more lenient.)
export function floorVerdict(w) {
  if (w.after.runOutOn && (!w.before.runOutOn || w.after.runOutOn < w.before.runOutOn)) return 'risky'
  const overBudget = w.after.budget && w.after.budget.ratio > 1 && (!w.before.budget || w.before.budget.ratio <= 1)
  const goalsHit = w.goalsPerMonth > 0 && w.after.endBalance < w.goalsPerMonth && w.before.endBalance >= w.goalsPerMonth
  return overBudget || goalsHit ? 'watch' : 'fine'
}

// A plain explanation from the before/after numbers.
export function numbersReason(tx, w) {
  const parts = [w.after.runOutOn
    ? `After ${dh(tx.amount)}, money would run out on ${dayLabel(w.after.runOutOn)}, before payday${w.before.runOutOn ? ` (it was ${dayLabel(w.before.runOutOn)})` : ''}.`
    : `After ${dh(tx.amount)}, about ${dh(w.after.endBalance)} would be left on payday (was ${dh(w.before.endBalance)}).`]
  if (w.after.budget && w.after.budget.ratio > 1) parts.push(`${w.after.budget.name} is now at ${dh(w.after.budget.spent)} of its ${dh(w.after.budget.budget)} budget.`)
  if (w.goalsPerMonth > 0 && w.after.endBalance < w.goalsPerMonth) parts.push(`That leaves less than the ${dh(w.goalsPerMonth)} your goals need this month.`)
  return parts.join(' ')
}

const ADVICE = {
  fine: 'Affordable: no real effect on payday or your goals.',
  watch: 'Affordable, but it eats into your plan.',
  risky: 'This puts your plan at risk.',
}
const NEXT = {
  watch: (w) => (w.after.budget && w.after.budget.ratio > 1
    ? `Keep the rest of ${w.after.budget.name} to a minimum until payday.`
    : 'Go easy on everyday spending until payday to stay on track for your goals.'),
  risky: (w) => dailyAdvice(w.after.spendable, w.facts, 'To reach payday, keep everyday spending under about {} a day.'),
}

// A verdict for one expense, or null when it isn't worth one (small, and no budget near its limit).
export function judgePurchase(data, today, tx, limits) {
  if (tx.type !== 'expense') return null
  const w = whatIf(data, today, tx)
  if (!isNotable(w.before, tx, limits)) return null
  const verdict = floorVerdict(w)
  return { verdict, body: [ADVICE[verdict], numbersReason(tx, w), NEXT[verdict]?.(w)].filter(Boolean).join(' ') }
}

// ---- Reports ----------------------------------------------------------------------------------

// Which report is due today, if any. reports: [{ body, created_at }] of kind 'report'.
export function reportDue(today, cycleStart, reports) {
  const since = (iso) => reports.filter((r) => r.created_at.slice(0, 10) >= iso)
  if (!since(cycleStart).some((r) => r.body.startsWith('Payday report'))) return 'payday'
  if (!since(toISODate(sundayOf(today))).length) return 'weekly'
  return null
}

const daysLeft = (f) => f.cycle.days - f.cycle.day + 1 // today included
const scheduled = (f) => f.projection.upcoming.reduce((s, u) => s + u.amount, 0) // income +, charges −
const goalsNeed = (f) => f.goals.reduce((s, g) => s + (g.done ? 0 : g.perMonth ?? 0), 0)

const reservedFor = (f) => f.projection.reservedTotal ?? 0 // unpaid fixed costs (rent…) set aside
const reservedText = (f) => f.projection.reserved?.length
  ? `Set aside for fixed costs not paid yet: ${f.projection.reserved.map((r) => `${r.name} ${dh(r.amount)}`).join(', ')}.` : null

// What can go to everyday spending per day until payday, after scheduled items, unpaid fixed costs and
// goal savings (planning.js dailyAllowance, for any spendable amount, e.g. after a purchase).
function safeDaily(spendable, f) {
  return Math.max(Math.floor((spendable + scheduled(f) - reservedFor(f) - goalsNeed(f)) / Math.max(daysLeft(f), 1)), 0)
}

// A sentence with the safe daily amount in place of {}, or what to do when there's nothing left.
function dailyAdvice(spendable, f, sentence) {
  const daily = safeDaily(spendable, f)
  if (daily > 0) return sentence.replace('{}', dh(daily))
  return goalsNeed(f) && spendable + scheduled(f) - reservedFor(f) > 0
    ? 'Nothing is left for everyday spending once your goals are funded: lower a goal this month or move money from savings.'
    : 'Nothing is left for everyday spending until payday: delay what you can, or move money from savings.'
}

function changeVsUsual(g) {
  if (!g.usual) return 'new this cycle'
  const r = g.spent / g.usual - 1
  return Math.abs(r) < 0.1 ? 'about usual' : `${r > 0 ? '+' : '−'}${pct(Math.abs(r))} vs usual ${dh(g.usual)}`
}

function paydayReport(data, today, f) {
  const cycle = cycleFor(data.settings?.payday ?? null, 0, today)
  const [y, m, d] = cycle.start.split('-').map(Number)
  const prev = buildFacts(data, new Date(y, m - 1, d - 1))
  const net = prev.income - prev.spent
  const over = prev.budgets.filter((b) => b.ratio > 1)
  const rising = prev.groups.filter((g) => g.usual && g.spent > g.usual * 1.15).slice(0, 2)
  const need = goalsNeed(f)
  const firstCycle = !data.transactions.some((t) => t.occurred_on < cycle.start)
  return [
    firstCycle ? 'Your first cycle with Flouss. Here’s the plan until next payday.' : `Last cycle (${dayLabel(prev.cycle.start)} – ${dayLabel(prev.cycle.end)}): ${dh(prev.income)} in, ${dh(prev.spent)} out, ${net >= 0 ? `${dh(net)} kept` : `${dh(-net)} more spent than earned`}.`,
    firstCycle ? null : prev.groups.length ? `Where it went:\n${bullets(prev.groups.slice(0, 3).map((g) => `${g.name}: ${dh(g.spent)} (${changeVsUsual(g)})`))}` : 'No expenses were logged last cycle.',
    firstCycle ? null : over.length ? `Over budget: ${over.map((b) => `${b.name} (${dh(b.spent)} of ${dh(b.budget)})`).join(', ')}.` : prev.budgets.length ? 'Every budget held. Well done.' : null,
    'For this cycle:\n' + bullets([
      ...rising.map((g) => `Bring ${g.name} back to about ${dh(g.usual)} (last cycle ${dh(g.spent)}): that keeps ${dh(g.spent - g.usual)}.`),
      ...over.filter((b) => !rising.some((g) => g.name === b.name)).slice(0, 1).map((b) => `Plan ${b.name} for its ${dh(b.budget)} budget from day one.`),
      need ? `Set aside ${dh(need)} for your goals now: ${f.goals.filter((g) => !g.done && g.perMonth).map((g) => `${g.name} ${dh(g.perMonth)}`).join(', ')}.` : null,
      reservedText(f),
      f.projection.upcoming.some((u) => u.amount < 0) ? `Scheduled before next payday: ${dh(-f.projection.upcoming.filter((u) => u.amount < 0).reduce((s, u) => s + u.amount, 0))} in recurring charges.` : null,
      dailyAdvice(f.spendable, f, 'That leaves about {} a day for everyday spending.'),
    ]),
  ].filter(Boolean).join('\n\n')
}

function weeklyReport(f) {
  const watch = f.budgets.find((b) => b.ratio >= 0.8) ?? f.groups.find((g) => g.usual && g.spent > g.usual)
  const p = f.projection
  return [
    `Day ${f.cycle.day} of ${f.cycle.days}: ${dh(f.spent)} spent so far, ${dh(f.spendable)} available.`,
    p.runOutOn
      ? `At about ${dh(p.dailyAverage)} a day of everyday spending, money runs out on ${dayLabel(p.runOutOn)}, before payday (${dayLabel(p.nextPayday)}).`
      : `At about ${dh(p.dailyAverage)} a day of everyday spending, you reach payday (${dayLabel(p.nextPayday)}) with about ${dh(p.endBalance)} left.`,
    reservedText(f),
    watch
      ? ('budget' in watch
        ? `To watch: ${watch.name}, ${dh(watch.spent)} of ${dh(watch.budget)} (${pct(watch.ratio)}) with ${daysLeft(f)} days to go.`
        : `To watch: ${watch.name}, ${dh(watch.spent)} so far against a usual ${dh(watch.usual)} for a whole cycle.`)
      : 'Nothing is running ahead of its budget or its usual level.',
    dailyAdvice(f.spendable, f, `This week: keep everyday spending under {} a day${goalsNeed(f) ? ' to stay on track for your goals too' : ''}.`),
  ].filter(Boolean).join('\n\n')
}

// { title, text } for the report that's due ('payday' | 'weekly').
export function writeReport(data, today, kind) {
  const f = buildFacts(data, today)
  if (kind === 'payday') {
    const cycle = cycleFor(data.settings?.payday ?? null, 0, today)
    return { title: `Payday report · ${dayLabel(cycle.start)} – ${dayLabel(cycle.end)}`, text: paydayReport(data, today, f) }
  }
  return { title: `Weekly check-in · ${dayLabel(f.asOf)}`, text: weeklyReport(f) }
}

// ---- Questions --------------------------------------------------------------------------------

export const QUESTIONS = [
  { id: 'where', label: 'Where does my money go this cycle?' },
  { id: 'payday', label: 'Will I make it to payday?' },
  { id: 'afford', label: 'Can I afford 2 000 MAD this week?' },
  { id: 'budgets', label: 'How are my budgets doing?' },
  { id: 'goals', label: 'How are my goals doing?' },
  { id: 'save', label: 'Where can I save?' },
  { id: 'week', label: 'Give me my weekly check-in' },
]

// "2 000", "2000,50", "1.5k", "350dh" → centimes. The largest number in the text wins.
export function amountIn(text) {
  const found = [...text.replace(/(\d)[\s\u00a0\u202f](?=\d{3}\b)/g, '$1').matchAll(/(\d+(?:[.,]\d{1,2})?)\s*(k)?/gi)]
    .map(([, n, k]) => Math.round(Number(n.replace(',', '.')) * (k ? 1000 : 1) * 100))
    .filter((c) => c > 0)
  return found.length ? Math.max(...found) : null
}

const INTENTS = [
  ['afford', /afford|can i (buy|get|spend|pay)|should i (buy|get)|acheter|achat|me permettre|puis-je|est-ce que je peux|nchri|nqd(e|a)r|n9d(e|a)r/i],
  ['budgets', /budget/i],
  ['goals', /goal|objectif|epargn|épargn|target/i],
  ['save', /save|saving|économ|econom|cut|reduce|rédui|redui|moins dépenser|nwfr|nwffer/i],
  ['payday', /payday|pay ?day|salary|salaire|paie|make it|tenir|run out|end of (the )?month|fin du mois|l'?khlas|lkhlas/i],
  ['week', /week|semaine|check.?in|simana/i],
  ['where', /where|où|ou va|go(es)?\b|spend|spent|dépens|depens|categor|catégor|fin kay|fin mchat|flous/i],
]

export function intentOf(text) {
  for (const [id, re] of INTENTS) if (re.test(text)) return id
  return amountIn(text) ? 'afford' : null
}

function answerWhere(f) {
  if (!f.spent) return `Nothing spent yet this cycle (day ${f.cycle.day} of ${f.cycle.days}).`
  const top = f.groups.filter((g) => g.spent).slice(0, 5)
  const big = f.biggest.slice(0, 3)
  return [
    `This cycle so far (day ${f.cycle.day} of ${f.cycle.days}) you spent ${dh(f.spent)}:`,
    bullets(top.map((g) => `${g.name}: ${dh(g.spent)}, ${pct(g.spent / f.spent)} of the total (${g.usual ? `usual for a whole cycle: ${dh(g.usual)}` : 'new this cycle'})`)),
    big.length ? `Biggest: ${big.map((b) => `${b.note || b.category} ${dh(b.amount)}`).join(', ')}.` : null,
  ].filter(Boolean).join('\n')
}

function answerPayday(f) {
  const p = f.projection
  const bills = p.upcoming.filter((u) => u.amount < 0)
  return [
    p.runOutOn
      ? `Not at this pace. You have ${dh(f.spendable)}, spend about ${dh(p.dailyAverage)} a day on everyday things, and money runs out on ${dayLabel(p.runOutOn)} (payday is ${dayLabel(p.nextPayday)}).`
      : `Yes. You have ${dh(f.spendable)}, spend about ${dh(p.dailyAverage)} a day on everyday things, and should have about ${dh(p.endBalance)} left on payday (${dayLabel(p.nextPayday)}).`,
    bills.length ? `Already counted: ${bills.map((u) => `${u.name} ${dh(-u.amount)} on ${dayLabel(u.date)}`).join(', ')}.` : null,
    reservedText(f),
    dailyAdvice(f.spendable, f, `Safe everyday spending: about {} a day${goalsNeed(f) ? ', after setting aside what your goals need' : ''}.`),
  ].filter(Boolean).join('\n')
}

function answerBudgets(f) {
  if (!f.budgets.length) return 'No budgets are set. Add one in Profile → Categories & Budgets, and I’ll track it here.'
  return [`Day ${f.cycle.day} of ${f.cycle.days} (${pct(f.cycle.day / f.cycle.days)} of the cycle):`,
    bullets(f.budgets.map((b) => `${b.name}: ${dh(b.spent)} of ${dh(b.budget)} (${pct(b.ratio)}), ${b.left >= 0 ? `${dh(b.left)} left` : `${dh(-b.left)} over`}${b.ratio > f.cycle.day / f.cycle.days + 0.1 && b.ratio < 1 ? ' — ahead of the calendar' : ''}`)),
  ].join('\n')
}

function answerGoals(f) {
  if (!f.goals.length) return 'No savings goals yet. Add one in Profile → Savings Goals.'
  const need = goalsNeed(f)
  return [
    bullets(f.goals.map((g) => (g.done ? `${g.name}: reached (${dh(g.saved)}).`
      : `${g.name}: ${dh(g.saved)} of ${dh(g.target)} (${pct(Math.max(g.ratio, 0))})${g.perMonth ? `, needs ${dh(g.perMonth)} a month to finish by ${dayLabel(g.targetDate)}` : `, ${dh(g.left)} to go`}.`))),
    need ? (f.projection.endBalance >= need
      ? `At this pace you’ll have about ${dh(f.projection.endBalance)} left on payday, enough for the ${dh(need)} your goals need this month.`
      : `At this pace you’ll have about ${dh(Math.max(f.projection.endBalance, 0))} left on payday, short of the ${dh(need)} your goals need this month.`) : null,
  ].filter(Boolean).join('\n')
}

function answerSave(f) {
  const above = f.groups.filter((g) => g.usual && g.spent > g.usual).map((g) => ({ ...g, extra: g.spent - g.usual })).sort((a, b) => b.extra - a.extra)
  const recurring = f.projection.upcoming.filter((u) => u.amount < 0)
  const top = f.groups.find((g) => g.spent)
  return [
    above.length ? `Already above a whole usual cycle:\n${bullets(above.slice(0, 3).map((g) => `${g.name}: ${dh(g.spent)} vs usual ${dh(g.usual)} (+${dh(g.extra)})`))}` : 'Nothing is above its usual level yet this cycle.',
    top ? `Your biggest category is ${top.name} (${dh(top.spent)}). Cutting it by 20 % keeps about ${dh(Math.round(top.spent * 0.2))} a cycle.` : null,
    recurring.length ? `Recurring charges before payday: ${recurring.map((u) => `${u.name} ${dh(-u.amount)}`).join(', ')}. Cancel any you don’t use.` : null,
  ].filter(Boolean).join('\n\n')
}

function answerAfford(data, today, amount) {
  if (!amount) return 'How much? Ask for example “Can I afford 1 500?”.'
  const tx = { id: 'what-if', type: 'expense', amount, category_id: null, occurred_on: toISODate(today) }
  const w = whatIf(data, today, tx)
  const verdict = floorVerdict(w)
  return [
    { fine: `Yes, ${dh(amount)} is affordable.`, watch: `You can, but ${dh(amount)} eats into your plan.`, risky: `Not now: ${dh(amount)} would put your plan at risk.` }[verdict],
    numbersReason(tx, w),
    verdict !== 'fine' ? dailyAdvice(w.after.spendable, w.facts, 'If you buy it, keep everyday spending under about {} a day until payday.') : null,
  ].filter(Boolean).join(' ')
}

// The reply to a question, from the numbers only.
export function answer(data, today, question) {
  const f = buildFacts(data, today)
  switch (intentOf(question)) {
    case 'where': return answerWhere(f)
    case 'payday': return answerPayday(f)
    case 'afford': return answerAfford(data, today, amountIn(question))
    case 'budgets': return answerBudgets(f)
    case 'goals': return answerGoals(f)
    case 'save': return answerSave(f)
    case 'week': return weeklyReport(f)
    default: return `I answer from your own numbers, on this phone. Try:\n${bullets(QUESTIONS.map((q) => q.label))}`
  }
}
