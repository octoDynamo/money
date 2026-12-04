// Daily push alerts (budgets, recurring due tomorrow, run-out projection).
// Called by pg_cron with the x-cron-secret header (all users), or by the app with the user's
// session token and { "test": true } to send a test notification to that user only.
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'
import { computeAlerts } from '../_shared/alerts.js'
import { todayIn } from '../_shared/today.js'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
// Configured once at start; a missing/invalid key is reported per request instead of crashing the function.
let vapidError: string | null = null
try {
  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') ?? '', Deno.env.get('VAPID_PUBLIC_KEY') ?? '', Deno.env.get('VAPID_PRIVATE_KEY') ?? '')
} catch (err) {
  vapidError = `Push keys missing or invalid (${(err as Error).message}). Set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT with supabase secrets set.`
}
const cronSecret = Deno.env.get('CRON_SECRET') ?? ''

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

async function send(userId: string, payload: { title: string; body: string; tag?: string }) {
  const { data: subs } = await db.from('push_subscriptions').select('*').eq('user_id', userId)
  let sent = 0
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 60 * 60 * 12 })
      sent++
    } catch (err) {
      // 404/410: the browser dropped this subscription (app deleted, permission revoked) — forget it.
      if ([404, 410].includes((err as { statusCode?: number }).statusCode ?? 0)) await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint)
    }
  }
  return sent
}

const rows = async (table: string, userId: string) => {
  const { data, error } = await db.from(table).select('*').eq('user_id', userId).is('deleted_at', null)
  if (error) throw new Error(`${table}: ${error.message}`)
  return data
}

async function alertUser(userId: string) {
  const [settings, accounts, transactions, recurring, categories] = await Promise.all([
    db.from('settings').select('*').eq('user_id', userId).maybeSingle().then((r) => r.data),
    rows('accounts', userId), rows('transactions', userId), rows('recurring', userId), rows('categories', userId),
  ])
  const today = todayIn()
  const alerts = computeAlerts({ settings, accounts, transactions, recurring, categories }, today)
  const sentOn = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  let sent = 0
  for (const a of alerts) {
    // Each alert's ref already contains its cycle or date, so any earlier log row means "already sent".
    const { count } = await db.from('notification_log').select('ref', { count: 'exact', head: true }).eq('user_id', userId).eq('kind', a.kind).eq('ref', a.ref)
    if (count) continue
    await db.from('notification_log').insert({ user_id: userId, kind: a.kind, ref: a.ref, sent_on: sentOn })
    sent += await send(userId, { title: a.title, body: a.body, tag: `${a.kind}:${a.ref}` })
  }
  return { alerts: alerts.length, sent }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (vapidError) return json({ error: vapidError }, 500)
  try {
    // An unset CRON_SECRET never matches, so the all-users path can't be opened by an empty header.
    if (cronSecret && req.headers.get('x-cron-secret') === cronSecret) {
      const { data: subs } = await db.from('push_subscriptions').select('user_id')
      const users = [...new Set((subs ?? []).map((s) => s.user_id))]
      const results = []
      for (const u of users) results.push(await alertUser(u))
      return json({ users: users.length, results })
    }
    // Otherwise: a signed-in user, pushing only to their own devices.
    const token = req.headers.get('authorization')?.replace('Bearer ', '') ?? ''
    const { data: { user } } = await db.auth.getUser(token)
    if (!user) return json({ error: 'Not signed in' }, 401)
    const body = await req.json().catch(() => ({}))
    // The laptop advisor: a report or a risky-purchase verdict.
    if (body?.advisor) {
      const title = String(body.advisor.title ?? '').trim().slice(0, 80)
      const text = String(body.advisor.body ?? '').trim().slice(0, 200)
      if (!title || !text) return json({ error: 'advisor needs a title and a body' }, 400)
      return json({ sent: await send(user.id, { title, body: text, tag: `advisor:${String(body.advisor.tag ?? title).slice(0, 60)}` }) })
    }
    const sent = await send(user.id, { title: 'Flouss notifications are on', body: 'You’ll get budget, recurring and low-balance alerts here.', tag: 'test' })
    return json({ sent })
  } catch (err) {
    return json({ error: String((err as Error).message ?? err) }, 500)
  }
})
