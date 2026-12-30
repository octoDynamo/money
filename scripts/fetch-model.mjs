// Downloads the smart-categories model once (on your computer, at build time) so it can be built
// into the APK. Pinned to one revision, and every file is checked against its known hash:
// a changed or tampered file is refused. Output: models/Xenova/multilingual-e5-small/ (gitignored).
//   node scripts/fetch-model.mjs
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const REPO = 'Xenova/multilingual-e5-small'
const REVISION = '761b726dd34fb83930e26aab4e9ac3899aa1fa78'
// sha256 for large (LFS) files; git blob sha1 for small ones — both as published by Hugging Face.
const FILES = {
  'config.json': { git: '4104f38273cc595fd9500fd243124e9f6cf383dc' },
  'tokenizer_config.json': { git: '059214673d9d6d2ee319411e2ffec8c024b816d5' },
  'special_tokens_map.json': { git: 'e0b1d18ecd0ae4ff1d47bd297d910c0cf83e504b' },
  'tokenizer.json': { sha256: '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39' },
  'onnx/model_quantized.onnx': { sha256: 'f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193' },
}
const OUT = join(ROOT, 'models', REPO)

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')
const gitBlob = (buf) => createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex')
const ok = (buf, want) => (want.sha256 ? sha256(buf) === want.sha256 : gitBlob(buf) === want.git)

for (const [name, want] of Object.entries(FILES)) {
  const dest = join(OUT, name)
  if (existsSync(dest) && ok(readFileSync(dest), want)) { console.log(`✓ ${name} (already here)`); continue }
  const url = `https://huggingface.co/${REPO}/resolve/${REVISION}/${name}`
  process.stdout.write(`↓ ${name} … `)
  let res
  for (let attempt = 1; ; attempt++) {
    res = await fetch(url, { headers: { 'User-Agent': 'flouss-build' } }).catch((err) => ({ ok: false, status: err.message }))
    if (res.ok || attempt === 4) break
    process.stdout.write(`retry (${res.status}) … `)
    await new Promise((r) => setTimeout(r, attempt * 3000))
  }
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  if (!ok(buf, want)) throw new Error(`${name}: hash mismatch — refusing to use it.`)
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, buf)
  console.log(`${(buf.length / 1e6).toFixed(1)} MB, verified`)
}
console.log(`Model ready in ${OUT}`)
