// The server functions must run the same logic as the app (today.js is server-only).
import { existsSync, readFileSync, readdirSync } from 'node:fs'
const stale = readdirSync('supabase/functions/_shared').filter((f) => f.endsWith('.js') && existsSync(`src/lib/${f}`))
  .filter((f) => readFileSync(`supabase/functions/_shared/${f}`, 'utf8') !== readFileSync(`src/lib/${f}`, 'utf8'))
if (stale.length) { console.log('STALE (run node scripts/sync-shared.mjs):', stale.join(', ')); process.exit(1) }
console.log('shared: copies up to date')
