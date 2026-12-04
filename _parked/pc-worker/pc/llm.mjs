// Asks a local Ollama model which of YOUR categories an expense belongs to.
// The answer is grammar-constrained (JSON schema with an enum of your category paths),
// so the model can only pick an existing category or "unknown" — never invent one.

export const UNKNOWN = 'unknown'

// "Food › Breakfast" for subcategories, "Food" for groups. Paths are what the model sees.
export function categoryPaths(categories) {
  const byId = new Map(categories.map((c) => [c.id, c]))
  const paths = new Map() // path -> id
  for (const c of categories) {
    const parent = c.parent_id ? byId.get(c.parent_id) : null
    paths.set(parent ? `${parent.name} › ${c.name}` : c.name, c.id)
  }
  return paths
}

// Up to `limit` distinct notes you already categorized yourself, newest first: the model's examples.
export function examplesFrom(transactions, paths, limit = 40) {
  const pathOf = new Map([...paths].map(([path, id]) => [id, path]))
  const seen = new Set()
  const out = []
  for (const t of transactions) {
    const note = t.note?.trim().toLowerCase()
    const path = pathOf.get(t.category_id)
    if (!note || !path || seen.has(note)) continue
    seen.add(note)
    out.push({ note, path })
    if (out.length === limit) break
  }
  return out
}

// Only the item's own note is sent: the full sentence ("taxi 20, zzz 5") would let one item's words leak into another's answer.
export function buildRequest({ model, note, paths, examples }) {
  const list = [...paths.keys()]
  const system = [
    'You categorize personal expenses for one person in Morocco (amounts in MAD).',
    'Notes can be French, Darija (Moroccan Arabic, often in Latin letters), English or a mix.',
    'Pick the most specific category from the list. Answer "unknown" if none fits or the note means nothing.',
    'Set "sure" to true only when the note clearly belongs to that category.',
    '',
    'Categories:',
    ...list.map((p) => `- ${p}`),
    ...(examples.length ? ['', 'How this person categorized past expenses:', ...examples.map((e) => `- "${e.note}" → ${e.path}`)] : []),
  ].join('\n')
  return {
    model,
    stream: false,
    keep_alive: '10m',
    options: { temperature: 0 },
    // Qwen3 reasons before answering by default: slow on a CPU and useless for picking one category.
    ...(/^qwen3/i.test(model) ? { think: false } : {}),
    format: {
      type: 'object',
      properties: { category: { type: 'string', enum: [...list, UNKNOWN] }, sure: { type: 'boolean' } },
      required: ['category', 'sure'],
    },
    messages: [{ role: 'system', content: system }, { role: 'user', content: `Expense: "${note}"` }],
  }
}

// Returns { categoryId, sure } or null (unknown / unusable answer). Throws if Ollama can't be reached.
export async function classify({ note, categories, history = [], model, baseUrl, fetchImpl = fetch, timeoutMs = 120_000 }) {
  const paths = categoryPaths(categories)
  if (!note?.trim() || !paths.size) return null
  const body = buildRequest({ model, note: note.trim(), paths, examples: examplesFrom(history, paths) })
  const res = await fetchImpl(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${(await res.text()).slice(0, 200)}`)
  let answer
  try { answer = JSON.parse((await res.json()).message?.content ?? '') } catch { return null }
  // Validate anyway: never trust model output just because a schema was requested.
  if (typeof answer?.category !== 'string' || typeof answer.sure !== 'boolean') return null
  const categoryId = paths.get(answer.category)
  return categoryId ? { categoryId, sure: answer.sure } : null
}

// What to write back for a pending expense, given the model's answer. null = leave it alone.
export function decide(tx, answer) {
  if (!answer) return null
  if (answer.sure) return { category_id: answer.categoryId, status: 'confirmed' }
  if (!tx.category_id) return { category_id: answer.categoryId } // a guess to confirm in Review
  return null // keep the existing guess; you'll decide
}
