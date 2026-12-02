export function greeting(date = new Date()) {
  const h = date.getHours()
  if (h < 5) return 'Bonne nuit'
  if (h < 18) return 'Bonjour'
  return 'Bonsoir'
}

// Stable colour index for a label, so "Café" always gets the same avatar tone.
export function toneFor(label, tones = 5) {
  let hash = 0
  for (const ch of label) hash = (hash * 31 + ch.codePointAt(0)) >>> 0
  return hash % tones
}
