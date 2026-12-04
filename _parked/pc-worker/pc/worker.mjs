// Flouss PC worker: while this PC is on, categorizes pending expenses with a local Ollama model.
//   node pc/worker.mjs login   → sign in once (stores only a refresh token in pc/.session.local)
//   node pc/worker.mjs         → run (checks every 30 s)
// Signs in as you, so Supabase row-level security applies; no service-role key is ever used here.
import { createClient } from '@supabase/supabase-js'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { categoryPaths, classify, decide } from './llm.mjs'

const here = (name) => new URL(name, import.meta.url)
for (const file of [here('../.env.local'), here('.env.local')]) {
  if (existsSync(file)) process.loadEnvFile(file)
}
const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key } = process.env
const OLLAMA = (process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434').replace(/\/$/, '')
const MODEL = process.env.OLLAMA_MODEL ?? 'qwen2.5:3b'
const EVERY_MS = 30_000
if (!url || !key) throw new Error('Missing VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY in .env.local')

// Session file instead of browser localStorage. *.local is gitignored.
const SESSION = here('.session.local')
const readJson = (file, fallback) => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return fallback } }
const store = (data) => writeFileSync(SESSION, JSON.stringify(data), { mode: 0o600 })
const storage = {
  getItem: (k) => readJson(SESSION, {})[k] ?? null,
  setItem: (k, v) => store({ ...readJson(SESSION, {}), [k]: v }),
  removeItem: (k) => { const s = readJson(SESSION, {}); delete s[k]; store(s) },
}
const supabase = createClient(url, key, { auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } })

const time = () => new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
const log = (...a) => console.log(time(), ...a)

async function login() {
  let muted = false
  const output = new Writable({ write(chunk, _enc, done) { if (!muted) stdout.write(chunk); done() } })
  const rl = createInterface({ input: stdin, output, terminal: true })
  const email = (await rl.question('Email: ')).trim()
  stdout.write('Password: ')
  muted = true // don't echo the password
  const password = await rl.question('')
  muted = false
  rl.close()
  stdout.write('\n')
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw new Error(`Sign-in failed: ${error.message}`)
  console.log('Signed in. Only a refresh token is stored (pc/.session.local). Now run: node pc/worker.mjs')
  process.exit(0)
}

// Ids already tried (with their text), so an "unknown" answer isn't asked again every 30 s.
const TRIED = here('.tried.local')
let tried = new Set(readJson(TRIED, []))
const tryKey = (t) => `${t.id}:${t.note ?? ''}:${t.raw_text ?? ''}`

async function rows(query) {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data
}

let warned = null
const warnOnce = (msg) => { if (warned !== msg) log(msg); warned = msg }

async function ollamaReady() {
  try {
    const res = await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(3000) })
    const { models = [] } = await res.json()
    if (!models.some((m) => m.name === MODEL || m.name === `${MODEL}:latest`)) {
      warnOnce(`Model ${MODEL} isn't downloaded. Run: ollama pull ${MODEL}`)
      return false
    }
    return true
  } catch {
    warnOnce(`Ollama isn't running at ${OLLAMA}. Start the Ollama app.`)
    return false
  }
}

let busy = false
async function tick() {
  if (busy) return
  busy = true
  try {
    const pending = await rows(supabase.from('transactions').select('id, note, raw_text, category_id')
      .eq('status', 'pending').eq('type', 'expense').is('deleted_at', null))
    const pendingKeys = new Set(pending.map(tryKey))
    tried = new Set([...tried].filter((k) => pendingKeys.has(k))) // forget entries that are no longer pending
    const todo = pending.filter((t) => !tried.has(tryKey(t)) && (t.note || t.raw_text))
    if (!todo.length || !(await ollamaReady())) return
    warned = null

    const categories = await rows(supabase.from('categories').select('id, name, parent_id').is('deleted_at', null))
    const history = await rows(supabase.from('transactions').select('note, category_id')
      .eq('status', 'confirmed').eq('type', 'expense').not('category_id', 'is', null).not('note', 'is', null)
      .is('deleted_at', null).order('created_at', { ascending: false }).limit(400))
    const pathOf = new Map([...categoryPaths(categories)].map(([p, id]) => [id, p]))

    for (const t of todo) {
      const answer = await classify({ note: t.note || t.raw_text, categories, history, model: MODEL, baseUrl: OLLAMA })
      const change = decide(t, answer)
      if (change) {
        // Only if still pending: never overwrite something you confirmed in the meantime.
        const { error } = await supabase.from('transactions').update(change).eq('id', t.id).eq('status', 'pending')
        if (error) throw new Error(error.message)
      }
      tried.add(tryKey(t))
      writeFileSync(TRIED, JSON.stringify([...tried]))
      const what = t.note || t.raw_text
      log(change ? `"${what}" → ${pathOf.get(change.category_id)}${change.status ? ' (confirmed)' : ' (to review)'}` : `"${what}" → no answer, left for you`)
    }
  } catch (err) {
    log('Error:', err.message)
  } finally {
    busy = false
  }
}

if (process.argv[2] === 'login') await login()
const { data: { session } } = await supabase.auth.getSession()
if (!session) {
  console.error('Not signed in. Run once: node pc/worker.mjs login')
  process.exit(1)
}
log(`Flouss worker running as ${session.user.email} · model ${MODEL} · checking every ${EVERY_MS / 1000} s`)
await tick()
setInterval(tick, EVERY_MS)
