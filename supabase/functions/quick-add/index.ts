// Siri / iOS Shortcut entry point: POST { "text": "taxi 35 cash, café 12" } with header x-flouss-key.
// The key is checked against its SHA-256 hash; entries the parser isn't sure about arrive as "pending"
// so the app asks you to review them. Replies with a short sentence Siri can read out.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { parse } from '../_shared/parser.js'
import { toISODate } from '../_shared/dates.js'
import { todayIn } from '../_shared/today.js'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const say = (text: string, status = 200) => new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
const fmt = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })

type Account = { id: string; name: string; type: string; archived: boolean }
type Category = { id: string; name: string; parent_id: string | null }
type Rule = { keyword: string; category_id: string }
type Item = { type: string; amount: number | null; accountId: string; toAccountId: string | null; categoryId: string | null; date: string | null; note: string | null; confidence?: number }
// parser.js is plain JS whose defaults (accounts = [], defaultAccountId = null) type as never[]/null: state the real signature.
type ParseContext = { accounts: Account[]; categories: Category[]; rules: Map<string, string>; today: Date; defaultAccountId: string }
const parseText = parse as unknown as (text: string, ctx: ParseContext) => Item[]

async function sha256(text: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return say('Use POST.', 405)
  const key = req.headers.get('x-flouss-key') ?? ''
  if (!key.startsWith('flk_')) return say('Missing or invalid key.', 401)
  const { data: owner } = await db.from('shortcut_keys').select('user_id').eq('key_hash', await sha256(key)).maybeSingle()
  if (!owner) return say('This key is not valid any more. Create a new one in Flouss.', 401)
  const userId = owner.user_id

  let text = ''
  try { text = String((await req.json()).text ?? '').trim() } catch { /* handled below */ }
  if (!text) return say('I didn’t get any text.', 400)
  if (text.length > 500) return say('That’s too long — say up to a few expenses at a time.', 400)

  // Simple abuse limit: at most 60 Shortcut entries per hour.
  const hourAgo = new Date(Date.now() - 3600_000).toISOString()
  const { count } = await db.from('transactions').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('source', 'shortcut').gte('created_at', hourAgo)
  if ((count ?? 0) >= 60) return say('Too many entries this hour. Try again later.', 429)

  // The table name is a variable, so supabase-js can't infer the row type: the caller states it.
  const live = async <T,>(table: string, cols: string) =>
    ((await db.from(table).select(cols).eq('user_id', userId).is('deleted_at', null)).data ?? []) as unknown as T[]
  const [accounts, categories, rulesRows] = await Promise.all([
    live<Account>('accounts', 'id, name, type, archived'), live<Category>('categories', 'id, name, parent_id'), live<Rule>('keyword_rules', 'keyword, category_id'),
  ])
  const usable = accounts.filter((a) => !a.archived)
  if (!usable.length) return say('Add an account in Flouss first.', 400)
  const rules = new Map(rulesRows.map((r) => [r.keyword, r.category_id]))
  const today = todayIn()
  const defaultAccount = (usable.find((a) => a.type === 'cash') ?? usable[0]).id
  const items = parseText(text, { accounts: usable, categories, rules, today, defaultAccountId: defaultAccount })

  const rows = []
  const spoken: string[] = []
  const skipped: string[] = []
  for (const it of items) {
    if (!it.amount) { skipped.push(`${it.note ?? 'an item'} (no amount)`); continue }
    if (it.type === 'transfer' && (!it.toAccountId || it.toAccountId === it.accountId)) { skipped.push(`${it.note ?? 'a transfer'} (no destination account)`); continue }
    const sure = it.type !== 'expense' || (!!it.categoryId && (it.confidence ?? 0) >= 0.85)
    rows.push({
      user_id: userId, type: it.type, amount: it.amount, account_id: it.accountId, to_account_id: it.type === 'transfer' ? it.toAccountId : null,
      category_id: it.type === 'expense' ? it.categoryId ?? null : null, occurred_on: it.date ?? toISODate(today), note: it.note,
      raw_text: text, source: 'shortcut', confidence: it.confidence, status: sure ? 'confirmed' : 'pending',
    })
    const cat = categories.find((c) => c.id === it.categoryId)?.name
    spoken.push(`${it.note ?? (it.type === 'income' ? 'income' : 'expense')} ${fmt.format(it.amount / 100)} dirhams${cat ? ` in ${cat}` : ''}${sure ? '' : ' (to review)'}`)
  }
  if (!rows.length) return say(`I couldn’t find an amount in “${text}”.`, 422)
  const { error } = await db.from('transactions').insert(rows)
  if (error) return say(`Couldn’t save: ${error.message}`, 500)
  await db.from('shortcut_keys').update({ last_used_at: new Date().toISOString() }).eq('user_id', userId)
  return say(`Added ${spoken.join(', ')}.${skipped.length ? ` Skipped ${skipped.join(', ')}.` : ''}`)
})
