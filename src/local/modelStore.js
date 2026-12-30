// iPhone Home Screen app: the smart-categories model, downloaded once into the app's own storage.
// Hosts limit file sizes, so the build splits each model file into pieces (scripts/build-iphone.mjs)
// listed in models/manifest.json with their sizes and SHA-256. Pieces already stored are skipped, so
// an interrupted download resumes where it stopped. The model is then read from storage, offline.
const BASE = new URL(`${import.meta.env?.BASE_URL ?? '/'}models/`, self.location.origin).href
const PREFIX = 'flouss-model-'

let manifest = null
async function getManifest() {
  if (!manifest) {
    const res = await fetch(`${BASE}manifest.json`, { cache: 'no-cache' })
    if (!res.ok) throw new Error(`The smart-categories model list is missing (${res.status}).`)
    manifest = await res.json()
  }
  return manifest
}
const cacheName = (m) => PREFIX + m.rev

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')

async function download(url, size, onBytes) {
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok || !res.body) throw new Error(`Couldn’t download the smart-categories model (${res.status}). Check the connection and try again.`)
  const out = new Uint8Array(size)
  let at = 0
  for (const reader = res.body.getReader(); ;) {
    const { done, value } = await reader.read()
    if (done) break
    if (at + value.length > size) throw new Error('The downloaded model is larger than expected.')
    out.set(value, at)
    at += value.length
    onBytes(at)
  }
  if (at !== size) throw new Error('The model download was cut short. Try again.')
  return out
}

export const modelBase = BASE

// Downloads every missing piece, checking each against its SHA-256. onProgress(loaded, total).
export async function ensureModel(onProgress) {
  const m = await getManifest()
  const name = cacheName(m)
  for (const old of await caches.keys()) if (old.startsWith(PREFIX) && old !== name) await caches.delete(old)
  const cache = await caches.open(name)
  const parts = m.files.flatMap((f) => f.parts)
  const total = parts.reduce((n, p) => n + p.size, 0)
  let loaded = 0
  for (const part of parts) {
    const url = BASE + part.name
    if (!(await cache.match(url))) {
      const bytes = await download(url, part.size, (n) => onProgress(loaded + n, total))
      if (hex(await crypto.subtle.digest('SHA-256', bytes)) !== part.sha256) throw new Error('The downloaded model is damaged. Try again.')
      await cache.put(url, new Response(bytes, { headers: { 'content-type': 'application/octet-stream', 'content-length': String(part.size) } }))
    }
    loaded += part.size
    onProgress(loaded, total)
  }
}

// transformers.js custom cache: each model file, assembled from its stored pieces.
export const modelCache = {
  async match(key) {
    const url = String(key)
    if (!url.startsWith(BASE)) return undefined
    const m = await getManifest()
    const file = m.files.find((f) => BASE + f.path === url)
    if (!file) return undefined
    const cache = await caches.open(cacheName(m))
    const blobs = []
    for (const part of file.parts) {
      const res = await cache.match(BASE + part.name)
      if (!res) return undefined
      blobs.push(await res.blob())
    }
    return new Response(new Blob(blobs), { headers: { 'content-type': 'application/octet-stream', 'content-length': String(file.size) } })
  },
  async put() {}, // ensureModel stores everything; nothing else is cached
}
