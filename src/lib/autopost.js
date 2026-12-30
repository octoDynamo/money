// Posts recurring charges/income that are due. Safe to run any number of times, on any device:
// each occurrence has a fixed id, so it's created once, and stays deleted if you delete it.
import { getDb, live, saveMany } from './db.js'
import { dueOccurrences } from './planning.js'
import { todayISO } from './dates.js'

let busy = false
export async function postRecurring() {
  const db = getDb()
  if (!db || busy) return 0
  // Never on a device that hasn't downloaded yet: it would re-create occurrences you deleted
  // or overwrite ones you edited on another device.
  if (!(await db.meta.get('pulled-once'))) return 0
  busy = true
  try {
    const existing = new Set((await db.transactions.toArray()).map((t) => t.id))
    const rows = await dueOccurrences(live(await db.recurring.toArray()), todayISO(), existing)
    if (rows.length) await saveMany('transactions', rows)
    return rows.length
  } finally {
    busy = false
  }
}
