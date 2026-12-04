// Flouss Advisor worker: while the laptop is on, answers your questions, judges notable purchases and
// writes payday/weekly reports, using a local Ollama model. Talks to your phone only through Supabase.
//   node pc/advisor.mjs login   → sign in once
//   node pc/advisor.mjs         → run (checks every 30 s)
import { pathToFileURL } from 'node:url'
import { buildFacts, factsText, isNotable, whatIf, dh } from '../src/lib/facts.js'
import { cycleFor } from '../src/lib/cycle.js'
import { chat, chatJson, OllamaDown } from './llm.mjs'
import { chatSystem, purchaseQuestion, purchaseSystem, reportSystem, VERDICT_FORMAT } from './prompts.mjs'

const RANK = { fine: 0, watch: 1, risky: 2 }
const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const dayLabel = (iso) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`))

// The verdict the numbers alone justify. The model may be stricter, never more lenient.
export function floorVerdict(w) {
  if (w.after.runOutOn && (!w.before.runOutOn || w.after.runOutOn < w.before.runOutOn)) return 'risky'
  const overBudget = w.after.budget && w.after.budget.ratio > 1 && (!w.before.budget || w.before.budget.ratio <= 1)
  const goalsHit = w.goalsPerMonth > 0 && w.after.endBalance < w.goalsPerMonth && w.before.endBalance >= w.goalsPerMonth
  return overBudget || goalsHit ? 'watch' : 'fine'
}

// A plain explanation from the before/after numbers (used when the model's answer is unusable or too lenient).
export function numbersReason(tx, w) {
  const parts = [w.after.runOutOn
    ? `After ${dh(tx.amount)}, money would run out on ${dayLabel(w.after.runOutOn)}, before payday${w.before.runOutOn ? ` (it was ${dayLabel(w.before.runOutOn)})` : ''}.`
    : `After ${dh(tx.amount)}, about ${dh(w.after.endBalance)} would be left on payday (was ${dh(w.before.endBalance)}).`]
  if (w.after.budget && w.after.budget.ratio > 1) parts.push(`${w.after.budget.name} is now at ${dh(w.after.budget.spent)} of its ${dh(w.after.budget.budget)} budget.`)
  if (w.goalsPerMonth > 0 && w.after.endBalance < w.goalsPerMonth) parts.push(`That leaves less than the ${dh(w.goalsPerMonth)} your goals need this month.`)
  return parts.join(' ')
}

// Which report is due today, if any. reports: [{ body, created_at }] of kind 'report'.
export function reportDue(today, cycleStart, reports) {
  const sunday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay())
  const since = (iso) => reports.filter((r) => r.created_at.slice(0, 10) >= iso)
  if (!since(cycleStart).some((r) => r.body.startsWith('Payday report'))) return 'payday'
  if (!since(isoDay(sunday)).length) return 'weekly'
  return null
}

export function makeAdvisor({ supabase, model, baseUrl, lang = 'en', fetchImpl = fetch, now = () => new Date(), state = {}, saveState = () => {}, log = console.log, limits = {} }) {
  const llm = { model, baseUrl, fetchImpl }
  const attempts = new Map()
  const fail = (id) => { const n = (attempts.get(id) ?? 0) + 1; attempts.set(id, n); return n >= 2 }

  async function rows(query) {
    const { data, error } = await query
    if (error) throw new Error(error.message)
    return data
  }
  async function all(table) {
    const out = []
    for (let from = 0; ; from += 1000) {
      const page = await rows(supabase.from(table).select('*').is('deleted_at', null).order('id').range(from, from + 999))
      out.push(...page)
      if (page.length < 1000) return out
    }
  }
  async function load() {
    const [settings, accounts, transactions, recurring, categories, goals] = await Promise.all([
      rows(supabase.from('settings').select('*').maybeSingle()), all('accounts'), all('transactions'), all('recurring'), all('categories'), all('goals'),
    ])
    return { settings, accounts, transactions, recurring, categories, goals }
  }
  async function push(title, body, tag) {
    const { error } = await supabase.functions.invoke('notify', { body: { advisor: { title, body: body.slice(0, 200), tag } } })
    if (error) log(`Push failed: ${error.message}`)
  }
  async function insert(row) {
    const { error } = await supabase.from('advisor_messages').insert({ ...row, body: row.body.slice(0, 4000) })
    if (error && error.code !== '23505') throw new Error(error.message) // 23505: already answered (another run got there first)
  }

  // 1. Questions, oldest first.
  async function answerQuestions(data, today) {
    const queued = await rows(supabase.from('advisor_messages').select('*').eq('role', 'user').eq('status', 'queued').is('deleted_at', null).order('created_at'))
    for (const q of queued) {
      const done = await rows(supabase.from('advisor_messages').select('id').eq('reply_to', q.id).limit(1))
      if (!done.length) {
        const facts = buildFacts(data, today)
        const history = (await rows(supabase.from('advisor_messages').select('role, body').eq('kind', 'chat').is('deleted_at', null)
          .lt('created_at', q.created_at).order('created_at', { ascending: false }).limit(10))).reverse()
        const reply = await chat({ ...llm, system: chatSystem(factsText(facts)), messages: [...history.map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.body })), { role: 'user', content: q.body }] })
        if (!reply) {
          if (fail(q.id)) await rows(supabase.from('advisor_messages').update({ status: 'failed' }).eq('id', q.id).eq('status', 'queued'))
          continue
        }
        const waited = now() - new Date(q.created_at) > 6 * 3600_000
        await insert({ role: 'advisor', kind: 'chat', reply_to: q.id, body: waited ? `As of ${dayLabel(facts.asOf)}: ${reply}` : reply })
        log(`Answered: "${q.body.slice(0, 50)}"`)
      }
      await rows(supabase.from('advisor_messages').update({ status: 'answered' }).eq('id', q.id).eq('status', 'queued'))
    }
    return queued.length
  }

  // 2. Notable purchases since the last check (first run: last 7 days). At most 3 per tick.
  async function checkPurchases(data, today) {
    const since = state.purchasesSince ?? new Date(now() - 7 * 86400_000).toISOString()
    const fresh = await rows(supabase.from('transactions').select('*').eq('type', 'expense').is('deleted_at', null).gt('created_at', since).order('created_at').limit(20))
    const byId = new Map(data.categories.map((c) => [c.id, c]))
    let judged = 0
    for (const tx of fresh) {
      if (judged === 3) break
      const w = whatIf(data, today, tx)
      const already = (await rows(supabase.from('advisor_messages').select('id').eq('kind', 'purchase').eq('transaction_id', tx.id).limit(1))).length
      if (!already && isNotable(w.before, tx, limits)) {
        const cat = byId.get(tx.category_id)
        const catName = cat ? (cat.parent_id && byId.get(cat.parent_id) ? `${byId.get(cat.parent_id).name} › ${cat.name}` : cat.name) : 'Uncategorized'
        const answer = await chatJson({ ...llm, format: VERDICT_FORMAT, system: purchaseSystem(factsText(w.facts), lang), messages: [{ role: 'user', content: purchaseQuestion(tx, catName, w) }] })
        const valid = answer && RANK[answer.verdict] !== undefined && typeof answer.reason === 'string' && answer.reason.trim()
        if (!valid && !fail(tx.id)) return judged // retry this one next tick
        const floor = floorVerdict(w)
        const modelWins = valid && RANK[answer.verdict] >= RANK[floor]
        const verdict = modelWins ? answer.verdict : floor
        // When the numbers overrule the model, the explanation must come from the numbers too.
        const reason = modelWins ? answer.reason.trim().slice(0, 600) : numbersReason(tx, w)
        await insert({ role: 'advisor', kind: 'purchase', transaction_id: tx.id, verdict, body: reason })
        if (verdict === 'risky') await push(`Risky purchase: ${tx.note || dh(tx.amount)}`, reason, `purchase:${tx.id}`)
        log(`Purchase "${tx.note ?? tx.id}" ${dh(tx.amount)} → ${verdict}`)
        judged++
      }
      state.purchasesSince = tx.created_at
      saveState(state)
    }
    return judged
  }

  // 3. At most one report per tick.
  async function writeReport(data, today) {
    const cycle = cycleFor(data.settings?.payday ?? null, 0, today)
    const sunday = isoDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay()))
    const from = sunday < cycle.start ? sunday : cycle.start
    const reports = await rows(supabase.from('advisor_messages').select('body, created_at').eq('kind', 'report').is('deleted_at', null).gte('created_at', `${from}T00:00:00Z`))
    const due = reportDue(today, cycle.start, reports)
    if (!due) return null
    const facts = buildFacts(data, today)
    const prevEnd = new Date(...cycle.start.split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0)))
    prevEnd.setDate(prevEnd.getDate() - 1)
    const previous = due === 'payday' ? factsText(buildFacts(data, prevEnd)) : null
    const text = await chat({ ...llm, system: reportSystem(factsText(facts), previous, due, lang), messages: [{ role: 'user', content: due === 'payday' ? 'Write my payday report.' : 'Write my weekly check-in.' }] })
    if (!text) return null
    const title = due === 'payday' ? `Payday report · ${dayLabel(cycle.start)} – ${dayLabel(cycle.end)}` : `Weekly check-in · ${dayLabel(facts.asOf)}`
    await insert({ role: 'advisor', kind: 'report', body: `${title}\n\n${text}` })
    await push(title, text, `report:${due}:${facts.asOf}`)
    log(`Wrote ${title}`)
    return due
  }

  let busy = false
  let warned = null
  async function tick() {
    if (busy) return null
    busy = true
    try {
      const today = midnight(now())
      const data = await load()
      const asked = await answerQuestions(data, today)
      const judged = await checkPurchases(data, today)
      const report = asked || judged ? null : await writeReport(data, today)
      warned = null
      return { asked, judged, report }
    } catch (err) {
      const msg = err instanceof OllamaDown ? `${err.message} (will retry)` : `Error: ${err.message}`
      if (msg !== warned) log(msg)
      warned = msg
      return { error: msg }
    } finally {
      busy = false
    }
  }
  return { tick }
}

// ---- Run ------------------------------------------------------------------------------------
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { createSession, login, here, readJson, writeJson } = await import('./session.mjs')
  const supabase = createSession()
  if (process.argv[2] === 'login') {
    await login(supabase)
    console.log('Signed in. Only a refresh token is stored (pc/.session.local). Now run: npm run advisor')
    process.exit(0)
  }
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) { console.error('Not signed in. Run once: node pc/advisor.mjs login'); process.exit(1) }
  const STATE = here('.advisor.local')
  const model = process.env.OLLAMA_MODEL ?? 'qwen3.5:9b'
  const advisor = makeAdvisor({
    supabase, model,
    baseUrl: (process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434').replace(/\/$/, ''),
    lang: process.env.ADVISOR_LANG ?? 'en',
    state: readJson(STATE, {}), saveState: (s) => writeJson(STATE, s),
    log: (...a) => console.log(new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }), ...a),
  })
  console.log(`Flouss Advisor running as ${session.user.email} · model ${model} · checking every 30 s`)
  await advisor.tick()
  setInterval(() => advisor.tick(), 30_000)
}
