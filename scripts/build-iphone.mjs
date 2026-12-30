// Builds the iPhone Home Screen app (a local-only web app) into dist-iphone/:
//   node scripts/build-iphone.mjs                    → hosted at the site root
//   FLOUSS_BASE=/flouss/ node scripts/build-iphone.mjs → hosted in a sub-folder
// Steps: verify the model → stage public/ + the model split into ≤ 20 MB pieces (hosts cap file
// sizes) with a SHA-256 manifest → vite build (iphone mode) → refuse any server code in the bundle.
// Upload dist-iphone/ to any static HTTPS host; see docs/IPHONE.md.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, dirname, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const STAGE = join(ROOT, '.iphone-public')
const OUT = join(ROOT, 'dist-iphone')
const PART = 20 * 1000 * 1000
const run = (cmd, args) => {
  console.log(`\n▶ ${[cmd, ...args].join(' ')}`)
  execFileSync(cmd, args, { stdio: 'inherit', cwd: ROOT })
}
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])

run(process.execPath, ['scripts/fetch-model.mjs'])

rmSync(STAGE, { recursive: true, force: true })
cpSync(join(ROOT, 'public'), STAGE, { recursive: true })

// models/<rev>/... pieces + models/manifest.json. The revision is in the path so a new model never
// mixes with pieces of an old one, and pieces can be cached forever.
const modelRoot = join(ROOT, 'models')
const rev = sha256(Buffer.from(walk(modelRoot).map((f) => `${relative(modelRoot, f)}:${statSync(f).size}`).sort().join('\n'))).slice(0, 12)
const files = []
for (const file of walk(modelRoot)) {
  const path = relative(modelRoot, file).split(sep).join('/')
  const bytes = readFileSync(file)
  const parts = []
  for (let i = 0, n = 0; i < bytes.length || n === 0; i += PART, n++) {
    const chunk = bytes.subarray(i, i + PART)
    const name = `${rev}/${path}.part${String(n).padStart(2, '0')}`
    mkdirSync(dirname(join(STAGE, 'models', name)), { recursive: true })
    writeFileSync(join(STAGE, 'models', name), chunk)
    parts.push({ name, size: chunk.length, sha256: sha256(chunk) })
  }
  files.push({ path, size: bytes.length, sha256: sha256(bytes), parts })
}
writeFileSync(join(STAGE, 'models', 'manifest.json'), JSON.stringify({ rev, files }, null, 1))

run(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--mode', 'iphone'])
rmSync(STAGE, { recursive: true, force: true })

// No network code may reach the app: refuse the build if the server client or its keys slipped in.
for (const file of walk(OUT).filter((f) => f.endsWith('.js'))) {
  const text = readFileSync(file, 'utf8').toLowerCase()
  for (const banned of ['supabase', 'vapid', 'functions/v1', 'localnotifications', 'local-notifications']) {
    if (text.includes(banned)) throw new Error(`"${banned}" found in ${relative(OUT, file)}: the iPhone app must not contain server or Android code.`)
  }
}
const all = walk(OUT)
const biggest = Math.max(...all.map((f) => statSync(f).size))
const total = all.reduce((n, f) => n + statSync(f).size, 0)
console.log(`\n✓ ${OUT}: ${all.length} files, ${(total / 1e6).toFixed(1)} MB (largest file ${(biggest / 1e6).toFixed(1)} MB)`)
console.log(`  Base path: ${process.env.FLOUSS_BASE || '/'}   Model revision: ${rev}`)
console.log('  Test locally: npm run iphone:preview   Upload dist-iphone/ to an HTTPS static host (docs/IPHONE.md).')
