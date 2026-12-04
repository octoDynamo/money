// Questions for the laptop advisor. Saved locally first (works offline), synced like everything else;
// the laptop picks them up from Supabase and writes the answer back.
import { save } from './db'

export const VERDICTS = { fine: 'Fine', watch: 'Watch', risky: 'Risky' }

export function ask(text) {
  const body = text.trim().slice(0, 4000)
  if (!body) return null
  return save('advisor_messages', { role: 'user', kind: 'chat', body, status: 'queued' })
}

// Models like **bold**; the app shows plain text.
export const plain = (text) => text.replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#+\s*/gm, '')

// A report's first line is its title ("Payday report · 25 Nov – 24 Dec"), the rest is the text.
export function splitReport(body) {
  const [title, ...rest] = body.split('\n')
  return { title, text: rest.join('\n').trim() }
}
