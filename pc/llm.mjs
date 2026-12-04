// One call to the local Ollama model. Throws OllamaDown when it can't be reached (so work is retried
// later, not marked failed), returns the reply text otherwise.
export class OllamaDown extends Error {}

export async function chat({ model, baseUrl, system, messages, format = null, think = false, fetchImpl = fetch, timeoutMs = 5 * 60_000 }) {
  const body = {
    model,
    stream: false,
    keep_alive: '15m',
    options: { temperature: format ? 0 : 0.4, num_ctx: 8192 },
    // Qwen3.x reasons before answering by default: minutes on a CPU. Off unless asked for.
    ...(/^qwen3/i.test(model) ? { think } : {}),
    ...(format ? { format } : {}),
    messages: [{ role: 'system', content: system }, ...messages],
  }
  let res
  try {
    res = await fetchImpl(`${baseUrl}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) })
  } catch (err) {
    throw new OllamaDown(`Ollama unreachable at ${baseUrl}: ${err.message}`)
  }
  if (res.status === 404) throw new OllamaDown(`Model ${model} isn't downloaded. Run: ollama pull ${model}`)
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${(await res.text()).slice(0, 200)}`)
  const data = await res.json()
  return String(data.message?.content ?? '').trim()
}

// Structured answer: parses and returns the JSON object, or null if the model didn't follow the schema.
export async function chatJson(opts) {
  const text = await chat(opts)
  try { return JSON.parse(text) } catch { return null }
}
