// Builds the Android app end to end:
//   node scripts/build-android.mjs            → signed release APK in release/
//   node scripts/build-android.mjs --debug    → debug APK (installable for testing)
// Steps: verify the model → vite build (android mode) → add the model → cap sync → gradle → copy APK.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, copyFileSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const debug = process.argv.includes('--debug')
const win = process.platform === 'win32'
const run = (cmd, args, opts = {}) => {
  console.log(`\n▶ ${[cmd, ...args].join(' ')}`)
  execFileSync(cmd, args, { stdio: 'inherit', cwd: ROOT, shell: win && /\.(bat|cmd)$/.test(cmd), ...opts })
}

// Capacitor's CLI needs Node 24+. Use this Node if it's new enough, else a portable one.
const major = Number(process.versions.node.split('.')[0])
const node24 = major >= 24 ? process.execPath
  : process.env.FLOUSS_NODE24 ?? join(process.env.LOCALAPPDATA ?? '', 'flouss-tools', 'node24', win ? 'node.exe' : 'bin/node')
if (!existsSync(node24)) throw new Error(`Capacitor needs Node 24+. Install it, or set FLOUSS_NODE24 to its node executable.`)

run(process.execPath, ['scripts/fetch-model.mjs'])
run(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--mode', 'android'])

// The model is served from the app's own files: /models/Xenova/multilingual-e5-small/...
cpSync(join(ROOT, 'models'), join(ROOT, 'dist-android', 'models'), { recursive: true })
// The PWA's icons and service worker aren't used by the app.
for (const f of ['apple-touch-icon-180x180.png', 'maskable-icon-512x512.png', 'pwa-64x64.png', 'pwa-192x192.png', 'pwa-512x512.png', 'logo.svg']) {
  rmSync(join(ROOT, 'dist-android', f), { force: true })
}

// No network code may reach the APK: refuse to build if the server client or its keys slipped in.
for (const file of readdirSync(join(ROOT, 'dist-android', 'assets'))) {
  if (!file.endsWith('.js')) continue
  const text = readFileSync(join(ROOT, 'dist-android', 'assets', file), 'utf8')
  for (const banned of ['supabase', 'VAPID', 'functions/v1']) {
    if (text.toLowerCase().includes(banned.toLowerCase())) throw new Error(`"${banned}" found in ${file}: the Android bundle must not contain server code.`)
  }
}

run(node24, ['node_modules/@capacitor/cli/bin/capacitor', 'sync', 'android'])

const gradle = join(ROOT, 'android', win ? 'gradlew.bat' : 'gradlew')
run(gradle, [debug ? 'assembleDebug' : 'assembleRelease', '--no-daemon'], { cwd: join(ROOT, 'android') })

const kind = debug ? 'debug' : 'release'
const outDir = join(ROOT, 'android', 'app', 'build', 'outputs', 'apk', kind)
const apk = readdirSync(outDir).find((f) => f.endsWith('.apk'))
if (!apk) throw new Error(`No APK in ${outDir}`)
if (!debug && apk.includes('unsigned')) throw new Error('The release APK is unsigned: create android/keystore.properties (see docs/ANDROID.md).')
const version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version
mkdirSync(join(ROOT, 'release'), { recursive: true })
const dest = join(ROOT, 'release', `flouss-${version}-${kind}.apk`)
copyFileSync(join(outDir, apk), dest)
console.log(`\n✓ ${dest} (${(statSync(dest).size / 1e6).toFixed(1)} MB)`)
