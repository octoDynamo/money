// Copies the pure app logic the server functions reuse (edit src/lib, never the copies).
// Run before `supabase functions deploy`; tests/shared.test.mjs fails if the copies are stale.
import { copyFileSync } from 'node:fs'

const SHARED = ['parser.js', 'dates.js', 'cycle.js', 'planning.js', 'ledger.js', 'alerts.js']
for (const f of SHARED) copyFileSync(`src/lib/${f}`, `supabase/functions/_shared/${f}`)
console.log(`copied ${SHARED.length} files to supabase/functions/_shared`)
