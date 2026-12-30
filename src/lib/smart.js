// On-device "smart categories": an embedding model + nearest-neighbour vote over your own history.
// Opt-in (the model is a one-time download), cached by the browser, and your text never leaves the phone.
import { rank } from './knn'
import { LOCAL } from './platform'

const MODEL = { id: 'Xenova/multilingual-e5-small', prefix: 'query: ', minSimilarity: 0.82, approxMB: 130 }
const KEY = 'smartCategories'

let worker = null
let nextId = 0
const pending = new Map()
let state = { status: readEnabled() ? 'idle' : 'off', progress: 0, error: null }
const listeners = new Set()
let examples = [] // [{ text, categoryId, vec }]
const vectorCache = new Map() // text -> vector

function readEnabled() {
  // Android app: the model is built in, so it's on unless you turned it off.
  try { const v = localStorage.getItem(KEY); return LOCAL ? v !== 'off' : v === 'on' } catch { return LOCAL }
}
function set(patch) {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}

export const smartModel = MODEL
export const subscribe = (l) => (listeners.add(l), () => listeners.delete(l))
export const getState = () => state

function call(message) {
  return new Promise((resolve, reject) => {
    const id = ++nextId
    pending.set(id, { resolve, reject })
    worker.postMessage({ ...message, id })
  })
}

export function setEnabled(on) {
  try { localStorage.setItem(KEY, on ? 'on' : 'off') } catch { /* storage unavailable */ }
  if (!on) {
    worker?.terminate()
    worker = null
    examples = []
    return set({ status: 'off', progress: 0, error: null })
  }
  set({ status: 'idle', error: null })
  return load()
}

export async function load() {
  if (state.status === 'off' || worker) return
  worker = new Worker(new URL('./embed.worker.js', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }) => {
    if (data.type === 'progress') return set({ progress: Math.round((data.loaded / data.total) * 100) })
    const p = pending.get(data.id)
    if (!p) return
    pending.delete(data.id)
    if (data.type === 'error') p.reject(new Error(data.message))
    else p.resolve(data)
  }
  set({ status: 'loading', progress: 0 })
  try {
    await call({ type: 'load', model: MODEL.id, prefix: MODEL.prefix })
    set({ status: 'ready', progress: 100 })
  } catch (err) {
    worker?.terminate()
    worker = null
    set({ status: 'error', error: err.message })
  }
}

async function embed(texts) {
  const missing = [...new Set(texts.filter((t) => !vectorCache.has(t)))]
  for (let i = 0; i < missing.length; i += 32) {
    const batch = missing.slice(i, i + 32)
    const { vectors } = await call({ type: 'embed', texts: batch })
    batch.forEach((t, j) => vectorCache.set(t, vectors[j]))
  }
  return texts.map((t) => vectorCache.get(t))
}

// examples: [{ text, categoryId }] from your history, learned keywords and category names.
export async function index(items) {
  if (state.status !== 'ready') return
  const clean = items.filter((e) => e.text && e.categoryId).slice(0, 600)
  const vecs = await embed(clean.map((e) => e.text.toLowerCase()))
  examples = clean.map((e, i) => ({ ...e, vec: vecs[i] }))
}

// Best category for a word or phrase, or null if the model isn't ready / has no clear answer.
export async function classify(text) {
  if (state.status !== 'ready' || examples.length < 2 || !text) return null
  const [vec] = await embed([text.toLowerCase()])
  const r = rank(vec, examples, { minSimilarity: MODEL.minSimilarity })
  return r && r.confidence > 0 ? r : null
}
