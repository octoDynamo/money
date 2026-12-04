// Supabase client for the laptop, signed in as you. Only a refresh token is stored (pc/.session.local,
// gitignored); row-level security applies to everything the worker reads and writes.
import { createClient } from '@supabase/supabase-js'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'

export const here = (name) => new URL(name, import.meta.url)
for (const file of [here('../.env.local'), here('.env.local')]) {
  if (existsSync(file)) process.loadEnvFile(file)
}

export const readJson = (file, fallback) => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return fallback } }
export const writeJson = (file, data) => writeFileSync(file, JSON.stringify(data), { mode: 0o600 })

export function createSession() {
  const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key } = process.env
  if (!url || !key) throw new Error('Missing VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY in .env.local')
  const file = here('.session.local')
  const storage = {
    getItem: (k) => readJson(file, {})[k] ?? null,
    setItem: (k, v) => writeJson(file, { ...readJson(file, {}), [k]: v }),
    removeItem: (k) => { const s = readJson(file, {}); delete s[k]; writeJson(file, s) },
  }
  return createClient(url, key, { auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } })
}

// Interactive sign-in; the password is not echoed.
export async function login(supabase) {
  let muted = false
  const output = new Writable({ write(chunk, _enc, done) { if (!muted) stdout.write(chunk); done() } })
  const rl = createInterface({ input: stdin, output, terminal: true })
  const email = (await rl.question('Email: ')).trim()
  stdout.write('Password: ')
  muted = true
  const password = await rl.question('')
  muted = false
  rl.close()
  stdout.write('\n')
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw new Error(`Sign-in failed: ${error.message}`)
}
