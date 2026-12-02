// Amounts live in the database as integer centimes: 12,50 dh -> 1250.

export function toCentimes(input) {
  const match = String(input).trim().match(/^(\d+)(?:[.,](\d{1,2}))?$/)
  if (!match) return null
  const [, dh, cts = ''] = match
  return Number(dh) * 100 + Number(cts.padEnd(2, '0'))
}

// One format everywhere: 12 480,50 MAD (regular no-break space as thousands separator,
// because the narrow one Intl uses is missing from many fonts).
const plain = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const format = (centimes) => plain.format(centimes / 100).replace(/\u202f/g, '\u00a0')

export function formatDh(centimes) {
  return `${format(centimes)}\u00a0MAD`
}

// Splits 1248050 into { whole: '12 480', cents: ',50' } for large display.
export function splitDh(centimes) {
  const [whole, cents] = format(centimes).split(',')
  return { whole, cents: ',' + cents }
}

// Rounded to whole dirhams for tight spaces: 8 000 MAD.
const whole = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })

export function formatDhShort(centimes) {
  return `${whole.format(Math.round(centimes / 100)).replace(/ /g, ' ')} MAD`
}
