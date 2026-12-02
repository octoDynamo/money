// Nearest-neighbour category guess from embedding vectors (all vectors are unit length).
// Model-agnostic: instead of a fixed similarity cut-off, it measures how much the best match
// stands out from the query's similarity to everything else (a z-score), plus the gap to the runner-up.

const dot = (a, b) => {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}

// minSimilarity is model-specific: below it, the best match is treated as unrelated.
export function rank(query, examples, { minSimilarity = 0 } = {}) {
  if (examples.length < 2) return null
  const sims = examples.map((e) => dot(query, e.vec))
  const best = new Map() // categoryId -> best similarity among its examples
  examples.forEach((e, i) => best.set(e.categoryId, Math.max(best.get(e.categoryId) ?? -1, sims[i])))
  const ranked = [...best].sort((a, b) => b[1] - a[1])
  if (ranked.length < 2) return null

  const mean = sims.reduce((s, v) => s + v, 0) / sims.length
  const std = Math.sqrt(sims.reduce((s, v) => s + (v - mean) ** 2, 0) / sims.length) || 1e-6
  const [[categoryId, top], [, second]] = ranked
  const z = (top - mean) / std
  const margin = top - second
  // z ≥ 3 with a clear gap ≈ certain; z ≈ 1 is noise.
  const confidence = top < minSimilarity ? 0 : Math.max(0, Math.min(1, (z - 1) / 2.5)) * Math.min(1, margin / 0.04)
  return { categoryId, similarity: top, z, margin, confidence: Math.round(confidence * 100) / 100 }
}
