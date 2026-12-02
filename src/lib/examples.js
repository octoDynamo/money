// Training examples for the on-device model, built only from your own (local) data.
import { getDb, live } from './db'
import { BUILTIN, norm } from './parser'

export async function loadExamples() {
  const db = getDb()
  if (!db) return []
  const [tx, kw, cat] = await Promise.all([db.transactions.toArray(), db.keyword_rules.toArray(), db.categories.toArray()])
  const cats = live(cat)
  const examples = [
    ...live(tx).filter((t) => t.type === 'expense' && t.category_id && t.note)
      .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 400)
      .map((t) => ({ text: t.note, categoryId: t.category_id })),
    ...live(kw).map((k) => ({ text: k.keyword, categoryId: k.category_id })),
    ...cats.map((c) => ({ text: c.name, categoryId: c.id })),
  ]
  for (const [parent, subs] of Object.entries(BUILTIN)) {
    for (const [sub, words] of Object.entries(subs)) {
      const target = cats.find((c) => norm(c.name) === norm(sub)) ?? cats.find((c) => norm(c.name) === norm(parent))
      if (target) words.forEach((w) => examples.push({ text: w, categoryId: target.id }))
    }
  }
  return examples
}
