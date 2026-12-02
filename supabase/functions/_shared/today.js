// "Today" for the user, at local midnight, in their time zone (the server runs in UTC).
export function todayIn(timeZone = 'Africa/Casablanca') {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map((p) => [p.type, p.value]))
  return new Date(Number(parts.year), Number(parts.month) - 1, Number(parts.day))
}
