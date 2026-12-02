// Supabase side of the sync: pull rows changed since a timestamp, push (upsert) rows.
import { supabase } from './supabase'

const CONFLICT = { keyword_rules: 'user_id,keyword', settings: 'user_id' }

const PAGE = 1000
const TIMEOUT_MS = 15000 // a request on a dead mobile connection can hang forever without this

export const remote = {
  async pull(table, since) {
    const all = []
    for (let from = 0; ; from += PAGE) {
      let q = supabase.from(table).select('*').order('updated_at').range(from, from + PAGE - 1).abortSignal(AbortSignal.timeout(TIMEOUT_MS))
      if (since) q = q.gt('updated_at', since)
      const { data, error } = await q
      if (error) throw new Error(error.message)
      all.push(...data)
      if (data.length < PAGE) return all
    }
  },
  async push(table, rows) {
    const { data, error } = await supabase.from(table).upsert(rows, { onConflict: CONFLICT[table] ?? 'id' }).select().abortSignal(AbortSignal.timeout(TIMEOUT_MS))
    if (error) throw new Error(error.message)
    return data
  },
}
