// What the advisor is told. Every prompt carries FACTS (numbers computed by the app's own code)
// and the rule to use only those numbers.
import { dh } from '../src/lib/facts.js'

const ROLE = `You are Flouss Advisor, a personal finance coach for one person living in Morocco (currency: MAD, salary paid monthly on a payday).
You know their accounts, spending, budgets, recurring charges and savings goals from FACTS below.
Rules:
- Use ONLY numbers that appear in FACTS (or simple sums/differences of them). If a number isn't there, say you don't know it.
- Be concrete and specific to their data: name categories, amounts and dates. No generic advice like "spend less, save more".
- Be honest and direct, like a good friend who is good with money. Never shame.
- You give budgeting and saving guidance only: no investment products, no tax or legal advice.
- Keep it short: plain sentences, at most 5 bullet points, under 180 words unless asked for detail.`

export function chatSystem(factsText) {
  return `${ROLE}\n- Reply in the language the question is written in (French, English or Darija in Latin letters).\n\nFACTS\n${factsText}`
}

export function reportSystem(factsText, previousText, kind, lang) {
  const language = lang === 'fr' ? 'French' : 'English'
  const task = kind === 'payday'
    ? `Write the PAYDAY REPORT in ${language}: (1) how the cycle that just ended went, using PREVIOUS CYCLE; (2) the 2–3 most useful changes for the new cycle, with amounts; (3) what to set aside for each goal this month.`
    : `Write the WEEKLY CHECK-IN in ${language}: where they stand mid-cycle, the one category to watch (with numbers), whether payday will be reached comfortably, and one concrete thing to do this week.`
  return `${ROLE}\n\n${task}\nStart directly with the content, no title.\n\nFACTS (now)\n${factsText}${previousText ? `\n\nPREVIOUS CYCLE (complete)\n${previousText}` : ''}`
}

export const VERDICT_FORMAT = {
  type: 'object',
  properties: { verdict: { type: 'string', enum: ['fine', 'watch', 'risky'] }, reason: { type: 'string' } },
  required: ['verdict', 'reason'],
}

export function purchaseSystem(factsText, lang) {
  return `${ROLE}

Judge ONE purchase they just made. Answer as JSON { "verdict": "fine" | "watch" | "risky", "reason": "..." }.
- fine: affordable, no effect on payday or goals worth mentioning.
- watch: affordable but it eats into a budget, the payday cushion or a goal; say what to adjust.
- risky: it makes money run out before payday, or blocks a goal this month.
"reason": 2–3 sentences in ${lang === 'fr' ? 'French' : 'English'}, citing the before → after numbers given.

FACTS (after the purchase)
${factsText}`
}

export function purchaseQuestion(tx, categoryName, w) {
  const line = (s) => `spendable ${dh(s.spendable)}, ${s.runOutOn ? `money runs out on ${s.runOutOn}` : `about ${dh(s.endBalance)} left on payday`}${s.budget ? `, ${s.budget.name} budget ${dh(s.budget.spent)} of ${dh(s.budget.budget)}` : ''}`
  return [
    `PURCHASE: "${tx.note || tx.raw_text || 'expense'}" ${dh(tx.amount)} in ${categoryName}, on ${tx.occurred_on}.`,
    `BEFORE: ${line(w.before)}.`,
    `AFTER: ${line(w.after)}.`,
    `Savings goals need ${dh(w.goalsPerMonth)} a month in total.`,
  ].join('\n')
}
