// Advisor worker against a mock Supabase (real supabase-js over HTTP) and a fake Ollama.
import http from 'node:http'
import { createClient } from '@supabase/supabase-js'
import { floorVerdict, makeAdvisor, reportDue } from '../pc/advisor.mjs'
let pass = 0, fail = 0
const check = (name, ok, extra = '') => { if (ok) pass++; else { fail++; console.log('FAIL', name, extra) } }

// ---- mock Supabase ----
const T = {
  settings: [{ user_id: 'u', payday: 25, low_balance_alert: null, deleted_at: null }],
  accounts: [{ id: 'cih', name: 'CIH', type: 'bank', opening_balance: 330000, deleted_at: null }],
  categories: [{ id: 'fun', name: 'Fun', parent_id: null, monthly_budget: 30000, deleted_at: null }, { id: 'food', name: 'Food', parent_id: null, monthly_budget: 150000, deleted_at: null }],
  recurring: [], goals: [],
  transactions: [
    { id: 'old', type: 'expense', amount: 90000, account_id: 'cih', category_id: 'fun', occurred_on: '2026-11-20', created_at: '2026-11-20T10:00:00Z', deleted_at: null, note: 'old tv' },
    { id: 'big', type: 'expense', amount: 200000, account_id: 'cih', category_id: 'fun', occurred_on: '2026-12-03', created_at: '2026-12-03T10:00:00Z', deleted_at: null, note: 'console' },
    { id: 'coffee', type: 'expense', amount: 1500, account_id: 'cih', category_id: 'food', occurred_on: '2026-12-03', created_at: '2026-12-03T11:00:00Z', deleted_at: null, note: 'café' },
  ],
  advisor_messages: [
    { id: 'q1', role: 'user', kind: 'chat', body: 'Can I afford a trip?', status: 'queued', created_at: '2026-12-02T09:00:00Z', deleted_at: null },
    { id: 'q2', role: 'user', kind: 'chat', body: 'Où part mon argent ?', status: 'queued', created_at: '2026-12-04T09:59:00Z', deleted_at: null },
    { id: 'q3', role: 'user', kind: 'chat', body: 'deleted question', status: 'queued', created_at: '2026-12-04T09:00:00Z', deleted_at: '2026-12-04T09:01:00Z' },
  ],
}
const pushes = []
let seq = 0
const cmp = (op, a, b) => ({ eq: String(a) === b, gt: a > b, lt: a < b, gte: a >= b }[op])
function filter(rows, params) {
  for (const [col, v] of params) {
    if (['select', 'order', 'limit', 'offset'].includes(col)) continue
    if (v === 'is.null') rows = rows.filter((r) => r[col] == null)
    else { const [op, ...rest] = v.split('.'); rows = rows.filter((r) => cmp(op, r[col], rest.join('.'))) }
  }
  const order = params.get('order')
  if (order) { const [c, dir] = order.split('.'); rows = [...rows].sort((a, b) => (String(a[c]) < String(b[c]) ? -1 : 1) * (dir === 'desc' ? -1 : 1)) }
  const off = Number(params.get('offset') ?? 0); const lim = params.get('limit') ? Number(params.get('limit')) : Infinity
  return rows.slice(off, off + lim)
}
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); let b = ''
  req.on('data', (c) => (b += c)); req.on('end', () => {
    if (u.pathname === '/functions/v1/notify') { pushes.push(JSON.parse(b).advisor); res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"sent":1}') }
    const table = u.pathname.replace('/rest/v1/', '')
    const rows = filter(T[table] ?? [], u.searchParams)
    if (req.method === 'POST') {
      for (const row of [].concat(JSON.parse(b))) {
        const clash = table === 'advisor_messages' && T.advisor_messages.some((m) => (row.reply_to && m.reply_to === row.reply_to) || (row.kind === 'purchase' && m.kind === 'purchase' && m.transaction_id === row.transaction_id))
        if (clash) { res.writeHead(409, { 'content-type': 'application/json' }); return res.end('{"code":"23505","message":"duplicate key"}') }
        T[table].push({ id: `m${++seq}`, created_at: new Date(Date.UTC(2026, 11, 4, 10, 0, seq)).toISOString(), deleted_at: null, status: null, ...row })
      }
      res.writeHead(201); return res.end()
    }
    if (req.method === 'PATCH') { rows.forEach((r) => Object.assign(r, JSON.parse(b))); res.writeHead(204); return res.end() }
    const one = (req.headers.accept ?? '').includes('vnd.pgrst.object')
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(one ? rows[0] ?? null : rows))
  })
})
await new Promise((r) => server.listen(54329, r))
const supabase = createClient('http://localhost:54329', 'sb_publishable_test', { auth: { persistSession: false } })

// ---- fake Ollama ----
let mode = 'ok'; let calls = []
const fetchImpl = async (_u, init) => {
  const body = JSON.parse(init.body); calls.push(body)
  if (mode === 'down') throw new TypeError('fetch failed')
  const content = mode === 'empty' ? '' : body.format ? (mode === 'badjson' ? 'nope' : JSON.stringify({ verdict: 'fine', reason: 'Looks affordable.' })) : `Answer to: ${body.messages.at(-1).content}`
  return new Response(JSON.stringify({ message: { content } }), { status: 200 })
}
const logs = []; let state = {}
const advisor = makeAdvisor({ supabase, model: 'qwen3.5:9b', baseUrl: 'http://ollama', fetchImpl, now: () => new Date(2026, 11, 4, 11, 0), state, saveState: (s) => { state = s }, log: (m) => logs.push(m) })
const msgs = () => T.advisor_messages

// 1. Ollama down: nothing changes, logged once over two ticks.
mode = 'down'
await advisor.tick(); await advisor.tick()
check('ollama down: nothing answered', msgs().every((m) => m.role === 'user' && m.status === 'queued'))
check('ollama down: one log line for two ticks', logs.filter((l) => /unreachable/.test(l)).length === 1, JSON.stringify(logs))

// 2. Questions answered once, oldest first; the old one says "As of"; deleted one ignored.
mode = 'ok'; calls = []
let r = await advisor.tick()
const replies = msgs().filter((m) => m.role === 'advisor' && m.kind === 'chat')
check('two replies, in order', replies.length === 2 && replies[0].reply_to === 'q1' && replies[1].reply_to === 'q2', JSON.stringify(replies))
check('waited question gets "As of"', replies[0].body.startsWith('As of 4 Dec: ') && !replies[1].body.startsWith('As of'), replies.map((x) => x.body).join(' | '))
check('questions marked answered; deleted untouched', msgs().find((m) => m.id === 'q1').status === 'answered' && msgs().find((m) => m.id === 'q3').status === 'queued')
check('prompt carries FACTS and the grounding rule', calls[0].messages[0].content.includes('FACTS') && calls[0].messages[0].content.includes('Use ONLY numbers'))
check('qwen3.5: thinking off', calls[0].think === false)
check('same tick: chat first, then purchases; no report while there was work', r.asked === 2 && r.judged === 1 && r.report === null, JSON.stringify(r))

// 3. Purchases: big one is risky even though the model says "fine"; coffee not notable; old one outside 7 days.
const verdicts = msgs().filter((m) => m.kind === 'purchase')
check('one verdict, for the big purchase', verdicts.length === 1 && verdicts[0].transaction_id === 'big', JSON.stringify(verdicts))
check('floor overrides a lenient model: risky', verdicts[0]?.verdict === 'risky')
check('overridden verdict explains itself from the numbers', /run out on/.test(verdicts[0]?.body ?? '') && !/affordable/.test(verdicts[0]?.body ?? ''), verdicts[0]?.body)
check('risky pushes a notification', pushes.length === 1 && /Risky purchase: console/.test(pushes[0].title), JSON.stringify(pushes))
check('cursor saved to the last checked purchase', state.purchasesSince === '2026-12-03T11:00:00Z', JSON.stringify(state))

// 4. Nothing else to do → payday report (first run catches up), then nothing more the same day.
r = await advisor.tick()
const reports = msgs().filter((m) => m.kind === 'report')
check('payday report written + pushed', reports.length === 1 && reports[0].body.startsWith('Payday report · 25 Nov – 24 Dec') && pushes.some((p) => p.title.startsWith('Payday report')), JSON.stringify(reports))
check('payday prompt includes the previous cycle', calls.at(-1).messages[0].content.includes('PREVIOUS CYCLE'))
r = await advisor.tick()
check('no second report the same day', msgs().filter((m) => m.kind === 'report').length === 1 && r.report === null, JSON.stringify(r))

// 5. Empty model replies twice → question marked failed, no empty advisor row.
T.advisor_messages.push({ id: 'q4', role: 'user', kind: 'chat', body: 'Hello?', status: 'queued', created_at: '2026-12-04T10:30:00Z', deleted_at: null })
mode = 'empty'
await advisor.tick(); await advisor.tick()
check('empty twice → failed', msgs().find((m) => m.id === 'q4').status === 'failed' && !msgs().some((m) => m.reply_to === 'q4'))

// 6. Restart after the reply was written but before the status update: no second reply, no model call.
T.advisor_messages.push({ id: 'q5', role: 'user', kind: 'chat', body: 'Again', status: 'queued', created_at: '2026-12-04T10:40:00Z', deleted_at: null },
  { id: 'r5', role: 'advisor', kind: 'chat', body: 'Earlier reply', reply_to: 'q5', created_at: '2026-12-04T10:41:00Z', deleted_at: null })
mode = 'ok'; calls = []
await advisor.tick()
check('restart: marked answered without asking the model again', msgs().find((m) => m.id === 'q5').status === 'answered' && msgs().filter((m) => m.reply_to === 'q5').length === 1 && !calls.some((c) => c.messages.at(-1).content === 'Again'))

// 7. Model ignores the JSON schema twice → verdict from the numbers alone.
T.transactions.push({ id: 'tv', type: 'expense', amount: 40000, account_id: 'cih', category_id: 'food', occurred_on: '2026-12-04', created_at: '2026-12-04T10:50:00Z', deleted_at: null, note: 'tv' })
mode = 'badjson'
await advisor.tick()
check('bad JSON once → retried later, nothing written', !msgs().some((m) => m.transaction_id === 'tv'))
await advisor.tick()
const tv = msgs().find((m) => m.transaction_id === 'tv')
check('bad JSON twice → numbers-only verdict', !!tv && ['fine', 'watch', 'risky'].includes(tv.verdict) && /400 MAD/.test(tv.body), JSON.stringify(tv))

// Pure helpers.
const w = (before, after, goals = 0) => ({ before: { endBalance: 0, runOutOn: null, budget: null, ...before }, after: { endBalance: 0, runOutOn: null, budget: null, ...after }, goalsPerMonth: goals })
check('floor: new run-out → risky', floorVerdict(w({}, { runOutOn: '2026-12-20' })) === 'risky')
check('floor: earlier run-out → risky', floorVerdict(w({ runOutOn: '2026-12-22' }, { runOutOn: '2026-12-18' })) === 'risky')
check('floor: pushes a budget over 100 % → watch', floorVerdict(w({ endBalance: 9e6, budget: { ratio: 0.9 } }, { endBalance: 8e6, budget: { ratio: 1.2 } })) === 'watch')
check('floor: drops below what goals need → watch', floorVerdict(w({ endBalance: 200000 }, { endBalance: 100000 }, 150000)) === 'watch')
check('floor: harmless → fine', floorVerdict(w({ endBalance: 900000 }, { endBalance: 899000 }, 150000)) === 'fine')
const d = new Date(2026, 11, 6) // a Sunday
check('reportDue: none this cycle → payday', reportDue(d, '2026-11-25', []) === 'payday')
check('reportDue: payday done, Sunday, none since → weekly', reportDue(d, '2026-11-25', [{ body: 'Payday report · x', created_at: '2026-11-26T08:00:00Z' }]) === 'weekly')
check('reportDue: weekly done → nothing', reportDue(d, '2026-11-25', [{ body: 'Payday report · x', created_at: '2026-11-26T08:00:00Z' }, { body: 'Weekly check-in · 6 Dec', created_at: '2026-12-06T08:00:00Z' }]) === null)

server.close()
console.log(`advisor: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
