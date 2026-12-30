// What the laptop and the server used to do, done on the phone whenever the app is open:
// post due recurring items, answer advisor questions, judge new purchases, write the payday report
// and the weekly check-in, and keep the scheduled notifications up to date.
import { getDb, live, save, onLocalWrite } from '../lib/db.js'
import { postRecurring } from '../lib/autopost.js'
import { answer, judgePurchase, reportDue, writeReport } from '../lib/advice.js'
import { cycleFor } from '../lib/cycle.js'
import { toISODate } from '../lib/dates.js'
import { ANDROID } from '../lib/platform.js'

const SINCE = 'advisor:since'
const MAX_VERDICTS = 5 // per run; the rest wait for the next one
const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate())

export async function loadData(db = getDb(), userId = 'local') {
  const [settings, accounts, transactions, recurring, categories, goals] = await Promise.all([
    db.settings.get(userId), db.accounts.toArray(), db.transactions.toArray(), db.recurring.toArray(), db.categories.toArray(), db.goals.toArray(),
  ])
  return { settings: settings?.deleted_at ? null : settings ?? null, accounts: live(accounts), transactions: live(transactions), recurring: live(recurring), categories: live(categories), goals: live(goals) }
}

async function answerQuestions(db, data, today) {
  const messages = live(await db.advisor_messages.toArray())
  const answered = new Set(messages.filter((m) => m.reply_to).map((m) => m.reply_to))
  for (const q of messages.filter((m) => m.role === 'user' && m.status === 'queued').sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if (!answered.has(q.id)) await save('advisor_messages', { role: 'advisor', kind: 'chat', reply_to: q.id, body: answer(data, today, q.body) })
    await save('advisor_messages', { id: q.id, status: 'answered' })
  }
}

async function judgePurchases(db, data, today) {
  const since = (await db.meta.get(SINCE))?.value
  if (!since) return db.meta.put({ key: SINCE, value: new Date().toISOString() }) // first run: start from now, not from imported history
  const judged = new Set(live(await db.advisor_messages.toArray()).filter((m) => m.kind === 'purchase').map((m) => m.transaction_id))
  const fresh = data.transactions
    .filter((t) => t.type === 'expense' && t.source !== 'recurring' && t.created_at > since && !judged.has(t.id))
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .slice(0, MAX_VERDICTS)
  let newest = since
  for (const tx of fresh) {
    const v = judgePurchase(data, today, tx)
    if (v) await save('advisor_messages', { role: 'advisor', kind: 'purchase', transaction_id: tx.id, verdict: v.verdict, body: v.body })
    newest = tx.created_at
  }
  if (newest !== since) await db.meta.put({ key: SINCE, value: newest })
}

async function writeDueReport(db, data, today) {
  if (!data.accounts.length) return // nothing to report on yet
  const cycle = cycleFor(data.settings?.payday ?? null, 0, today)
  const sunday = toISODate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay()))
  const from = sunday < cycle.start ? sunday : cycle.start
  const reports = live(await db.advisor_messages.toArray()).filter((m) => m.kind === 'report' && m.created_at.slice(0, 10) >= from)
  const due = reportDue(today, cycle.start, reports)
  if (!due) return
  const { title, text } = writeReport(data, today, due)
  await save('advisor_messages', { role: 'advisor', kind: 'report', body: `${title}\n\n${text}` })
}

let running = null
let again = false
export function runNow() {
  if (running) { again = true; return running }
  running = (async () => {
    do {
      again = false
      try {
        const db = getDb()
        if (!(await db.meta.get('pulled-once'))) await db.meta.put({ key: 'pulled-once', value: true }) // no server: this phone is the source of truth
        await postRecurring()
        const now = new Date()
        const today = midnight(now)
        let data = await loadData(db)
        await answerQuestions(db, data, today)
        await judgePurchases(db, data, today)
        await writeDueReport(db, data, today)
        data = await loadData(db)
        if (ANDROID && import.meta.env.MODE === 'android') { // inline MODE: no notify chunk in other builds
          // Only the Android app can schedule notifications (iPhone web apps need a server to push).
          // A native call that never answers must not freeze the advisor: give up after 15 s.
          const notify = await import('./notify.js')
          await Promise.race([notify.reconcile(data, now), new Promise((_, reject) => setTimeout(() => reject(new Error('notification scheduling timed out')), 15_000))])
        }
      } catch (err) {
        console.error('[flouss] background work failed:', err)
      }
    } while (again)
  })().finally(() => { running = null })
  return running
}

// Runs now, after every change (debounced), when the app comes back, and each minute while it's open
// (so a new day is noticed). Returns a cleanup function.
export function startEngine() {
  let timer = null
  const soon = () => { clearTimeout(timer); timer = setTimeout(runNow, 400) }
  const offWrite = onLocalWrite(soon)
  const onVisible = () => document.visibilityState === 'visible' && runNow()
  document.addEventListener('visibilitychange', onVisible)
  const tick = setInterval(() => document.visibilityState === 'visible' && runNow(), 60_000)
  runNow()
  return () => { offWrite(); clearTimeout(timer); clearInterval(tick); document.removeEventListener('visibilitychange', onVisible) }
}
