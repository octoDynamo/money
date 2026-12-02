import { toISODate } from './dates.js'

const daysIn = (y, m) => new Date(y, m + 1, 0).getDate()

// Start date of the cycle that begins in month m of year y (payday clamped to short months).
function startOf(y, m, payday) {
  const first = new Date(y, m, 1)
  return new Date(first.getFullYear(), first.getMonth(), Math.min(payday, daysIn(first.getFullYear(), first.getMonth())))
}

const dayMonth = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })
const monthYear = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' })

// The budget cycle `offset` cycles away from the one containing `today` (0 = current, -1 = previous).
export function cycleFor(payday, offset = 0, today = new Date()) {
  const p = payday || 1
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  let m = day.getMonth()
  if (day < startOf(day.getFullYear(), m, p)) m -= 1
  m += offset
  const start = startOf(day.getFullYear(), m, p)
  const next = startOf(day.getFullYear(), m + 1, p)
  const end = new Date(next.getFullYear(), next.getMonth(), next.getDate() - 1)

  const days = []
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) days.push(toISODate(d))

  const label = p === 1
    ? monthYear.format(start).replace(/^./, (c) => c.toUpperCase())
    : `${dayMonth.format(start)} – ${dayMonth.format(end)}`

  return { start: toISODate(start), end: toISODate(end), days, label, today: toISODate(day) }
}
