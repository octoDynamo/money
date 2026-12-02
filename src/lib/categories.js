// Helpers for two-level categories: parents (parent_id null) with optional subs.

export function buildTree(categories) {
  const parents = categories.filter((c) => !c.parent_id).map((p) => ({ ...p, subs: [] }))
  const byId = new Map(parents.map((p) => [p.id, p]))
  for (const c of categories) if (c.parent_id) byId.get(c.parent_id)?.subs.push(c)
  return parents
}

// "Food › Breakfast" for a sub, "Food" for a parent.
export function fullName(id, categories) {
  const c = categories.find((k) => k.id === id)
  if (!c) return null
  const parent = c.parent_id && categories.find((k) => k.id === c.parent_id)
  return parent ? `${parent.name} › ${c.name}` : c.name
}

// The top-level category an expense rolls up to.
export function rootOf(id, categories) {
  const c = categories.find((k) => k.id === id)
  return c?.parent_id ? categories.find((k) => k.id === c.parent_id) ?? c : c
}
