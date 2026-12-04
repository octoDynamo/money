import { buildRequest, categoryPaths, classify, decide, examplesFrom } from '../pc/llm.mjs'
let pass = 0, fail = 0
const check = (name, ok, extra = '') => { if (ok) pass++; else { fail++; console.log('FAIL', name, extra) } }

const categories = [
  { id: 'food', name: 'Food', parent_id: null }, { id: 'bf', name: 'Breakfast', parent_id: 'food' },
  { id: 'tr', name: 'Transport', parent_id: null }, { id: 'taxi', name: 'Taxi', parent_id: 'tr' },
]
const history = [
  { note: 'Msemen', category_id: 'bf' }, { note: 'msemen', category_id: 'bf' }, { note: 'petit taxi', category_id: 'taxi' }, { note: 'x', category_id: 'gone' },
]
// Fake Ollama: records the request, answers with whatever `content` is.
const fake = (content, status = 200) => {
  const calls = []
  const fetchImpl = async (u, init) => { calls.push({ u, body: JSON.parse(init.body) }); return new Response(JSON.stringify({ message: { content } }), { status }) }
  return { calls, fetchImpl }
}
const base = { categories, history, model: 'qwen2.5:3b', baseUrl: 'http://ollama' }

const paths = categoryPaths(categories)
check('paths use Parent › Sub', paths.get('Food › Breakfast') === 'bf' && paths.get('Transport') === 'tr', JSON.stringify([...paths]))
const ex = examplesFrom(history, paths)
check('examples: deduped, lowercased, unknown categories dropped', ex.length === 2 && ex[0].note === 'msemen' && ex[1].path === 'Transport › Taxi', JSON.stringify(ex))

const req = buildRequest({ model: 'm', note: 'taxi', paths, examples: ex })
check('schema enum = your categories + unknown', JSON.stringify(req.format.properties.category.enum) === JSON.stringify(['Food', 'Food › Breakfast', 'Transport', 'Transport › Taxi', 'unknown']))
check('qwen3: thinking off; other models: no think field', buildRequest({ model: 'qwen3:8b', note: 'a', paths, examples: [] }).think === false && !('think' in req))
check('deterministic + non-streaming', req.options.temperature === 0 && req.stream === false)
check('prompt carries your examples; user message is only the item', req.messages[0].content.includes('"msemen" → Food › Breakfast') && req.messages[1].content === 'Expense: "taxi"')

let f = fake(JSON.stringify({ category: 'Transport › Taxi', sure: true }))
let r = await classify({ ...base, note: 'grand taxi', fetchImpl: f.fetchImpl })
check('valid answer → category id', r?.categoryId === 'taxi' && r.sure === true, JSON.stringify(r))
check('calls /api/chat with the model', f.calls[0].u === 'http://ollama/api/chat' && f.calls[0].body.model === 'qwen2.5:3b')

f = fake(JSON.stringify({ category: 'unknown', sure: false }))
check('"unknown" → null', (await classify({ ...base, note: 'zzz', fetchImpl: f.fetchImpl })) === null)
f = fake(JSON.stringify({ category: 'Shopping', sure: true }))
check('category outside your list → null', (await classify({ ...base, note: 'shoes', fetchImpl: f.fetchImpl })) === null)
f = fake('not json at all')
check('malformed JSON → null', (await classify({ ...base, note: 'taxi', fetchImpl: f.fetchImpl })) === null)
f = fake(JSON.stringify({ category: 'Transport', sure: 'yes' }))
check('wrong field type → null', (await classify({ ...base, note: 'taxi', fetchImpl: f.fetchImpl })) === null)
f = fake('', 500)
let threw = false
try { await classify({ ...base, note: 'taxi', fetchImpl: f.fetchImpl }) } catch { threw = true }
check('Ollama error → throws (so the entry is retried later)', threw)
f = fake('{}')
check('empty note → no call', (await classify({ ...base, note: '  ', fetchImpl: f.fetchImpl })) === null && f.calls.length === 0)
// A real fetch rejects when the signal fires, so a stuck model can't freeze the worker.
let signal
classify({ ...base, note: 'a', fetchImpl: (_u, init) => { signal = init.signal; return new Promise(() => {}) } })
await new Promise((r) => setTimeout(r, 10))
check('timeout signal is passed to fetch', signal instanceof AbortSignal)

check('decide: sure → confirmed with category', JSON.stringify(decide({ category_id: null }, { categoryId: 'taxi', sure: true })) === '{"category_id":"taxi","status":"confirmed"}')
check('decide: sure overrides a weak guess', decide({ category_id: 'bf' }, { categoryId: 'taxi', sure: true })?.category_id === 'taxi')
check('decide: unsure, no category → guess, stays pending', JSON.stringify(decide({ category_id: null }, { categoryId: 'taxi', sure: false })) === '{"category_id":"taxi"}')
check('decide: unsure, has a guess → leave it', decide({ category_id: 'bf' }, { categoryId: 'taxi', sure: false }) === null)
check('decide: no answer → leave it', decide({ category_id: null }, null) === null)

console.log(`pc: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
