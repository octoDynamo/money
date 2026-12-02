// Supabase side of the sync: pull rows changed since a timestamp, push (upsert) rows.
import { supabase } from './supabase'

const CONFLICT = { keyword_rules: 'user_id,keyword', settings: 'user_id' }

const PAGE = 1000
const TIMEOUT_MS = 15000 // a request on a dead mobile connection can hang forever without this

export const remote = {
  // Version of the database schema (schema_meta), 0 if the table doesn't exist yet.
  async schemaVersion() {
    const { data, error } = await supabase.from('schema_meta').select('version').maybeSingle().abortSignal(AbortSignal.timeout(TIMEOUT_MS))
    if (error) {
      if (['42P01', 'PGRST205'].includes(error.code)) return 0 // table missing = migration not run
      throw new Error(error.message)
    }
    return data?.version ?? 0
  },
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
