// On-device notifications (no server, no push). The app can only compute while it's open, so every
// run works out what *should* be scheduled and makes Android's alarm list match:
//   • budget / low-balance / run-out alerts → the next 09:00 (once each, like the old daily push)
//   • each recurring charge → 09:00 the day before, for the next 45 days
//   • payday → 09:00 on payday (your report is waiting), Sunday → 10:00 (weekly check-in)
// Something no longer true (an expense deleted, a recurring item paused) is cancelled before it fires.
import { LocalNotifications } from '@capacitor/local-notifications'
import { getDb } from '../lib/db.js'
import { computeAlerts } from '../lib/alerts.js'
import { dueDates } from '../lib/planning.js'
import { cycleFor } from '../lib/cycle.js'
import { toISODate } from '../lib/dates.js'
import { isNative } from './native.js'

const CHANNEL = 'flouss-alerts'
const TEST_ID = 1
const STATE = 'notify:state'
const DAY = 86400_000
const live = (rows = []) => rows.filter((r) => !r.deleted_at)
const fmt = (c) => `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(c / 100)).replace(/\s/g, ' ')} MAD`

// Stable positive 31-bit id per notification key (Android ids are Java ints).
function idOf(key) {
  let h = 0x811c9dc5
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193)
  return 1000 + ((h >>> 1) % 2_000_000_000)
}
const at = (iso, hour) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d, hour) }
const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return toISODate(new Date(y, m - 1, d + n)) }
const nextAt = (now, hour) => { const t = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour); return t > now ? t : new Date(t.getTime() + DAY) }

async function readState() {
  return (await getDb().meta.get(STATE))?.value ?? { on: false, scheduled: {} }
}
const writeState = (value) => getDb().meta.put({ key: STATE, value })

export async function isOn() {
  return (await readState()).on
}

// What should be scheduled now: key → { at: Date, title, body }.
export function plan(data, now) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const iso = toISODate(today)
  const out = new Map()
  const morning = nextAt(now, 9)
  for (const a of computeAlerts(data, today)) {
    if (a.kind !== 'recurring') out.set(`${a.kind}:${a.ref}`, { at: morning, title: a.title, body: a.body })
  }
  for (const r of live(data.recurring).filter((r) => r.active)) {
    for (const date of dueDates(r, addDays(iso, 1), addDays(iso, 45))) {
      out.set(`recurring:${r.id}:${date}`, { at: at(addDays(date, -1), 9), title: `${r.name} tomorrow`, body: `${r.type === 'income' ? '+' : '−'}${fmt(r.amount)} will be logged automatically.` })
    }
  }
  const nextPayday = addDays(cycleFor(data.settings?.payday ?? null, 0, today).end, 1)
  out.set(`payday:${nextPayday}`, { at: at(nextPayday, 9), title: 'Payday: a new cycle starts', body: 'Your payday report is ready in Flouss.' })
  const sunday = addDays(iso, (7 - today.getDay()) % 7)
  const weekly = at(sunday, 10) > now ? sunday : addDays(sunday, 7)
  out.set(`weekly:${weekly}`, { at: at(weekly, 10), title: 'Your weekly check-in', body: 'See where you stand before payday.' })
  for (const [key, n] of out) if (n.at <= now) out.delete(key)
  return out
}

let ready = false
async function ensureChannel() {
  if (ready) return
  // Private: on a locked phone Android shows "Flouss" without the text.
  await LocalNotifications.createChannel({ id: CHANNEL, name: 'Money alerts', description: 'Budgets, upcoming charges, payday and weekly check-ins', importance: 3, visibility: 0 })
  ready = true
}

// Makes the scheduled notifications match plan(). Safe to call as often as you like.
export async function reconcile(data, now = new Date()) {
  if (!isNative()) return
  const state = await readState()
  const pending = new Set((await LocalNotifications.getPending()).notifications.map((n) => n.id))
  // Already delivered (its time has passed): never again. Forgotten after 60 days.
  const delivered = Object.fromEntries(Object.entries(state.scheduled).filter(([, s]) => s.at <= now.getTime() && s.at > now.getTime() - 60 * DAY))
  const wanted = state.on && (await LocalNotifications.checkPermissions()).display === 'granted'
    ? [...plan(data, now)].filter(([key]) => !delivered[key])
    : []
  const wantedIds = new Set(wanted.map(([key]) => idOf(key)))
  const cancel = [...pending].filter((id) => id !== TEST_ID && !wantedIds.has(id))
  if (cancel.length) await LocalNotifications.cancel({ notifications: cancel.map((id) => ({ id })) })
  const fresh = wanted.filter(([key, n]) => !pending.has(idOf(key)) || state.scheduled[key]?.at !== n.at.getTime())
  if (fresh.length) {
    await ensureChannel()
    await LocalNotifications.schedule({
      notifications: fresh.map(([key, n]) => ({
        id: idOf(key), title: n.title, body: n.body, channelId: CHANNEL, smallIcon: 'ic_stat_flouss', iconColor: '#30D158', isExactNotification: false, // inexact: no alarm permission, no settings prompt
        schedule: { at: n.at, allowWhileIdle: true },
      })),
    })
  }
  await writeState({ on: state.on, scheduled: { ...delivered, ...Object.fromEntries(wanted.map(([key, n]) => [key, { at: n.at.getTime() }])) } })
}

// Must run from a tap: Android 13+ asks for permission the first time.
export async function setOn(on) {
  if (on) {
    const p = await LocalNotifications.requestPermissions()
    if (p.display !== 'granted') throw new Error('Notifications are blocked. Allow them in Android Settings → Apps → Flouss → Notifications.')
  }
  const state = await readState()
  await writeState({ ...state, on })
}

export async function sendTest() {
  if (!isNative()) throw new Error('Notifications only work in the Android app.')
  if ((await LocalNotifications.checkPermissions()).display !== 'granted') throw new Error('Turn notifications on first.')
  await ensureChannel()
  await LocalNotifications.schedule({ notifications: [{ id: TEST_ID, title: 'Flouss', body: 'Notifications work on this phone.', channelId: CHANNEL, smallIcon: 'ic_stat_flouss', iconColor: '#30D158', isExactNotification: false, schedule: { at: new Date(Date.now() + 2000), allowWhileIdle: true } }] })
}
