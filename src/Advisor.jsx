import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import Page from './Page'
import { getDb, live, remove } from './lib/db'
import { ask, plain, splitReport, VERDICTS } from './lib/advisor'
import { formatDh } from './lib/money'
import { LOCAL } from './lib/platform'
import { QUESTIONS } from './lib/advice'

const SUGGESTIONS = LOCAL ? QUESTIONS.map((q) => q.label) : ['Where does my money go this cycle?', 'Can I afford a 2 000 MAD purchase this week?', 'How can I reach my goals faster?']
const when = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function useMessages() {
  const db = getDb()
  return useLiveQuery(async () => {
    const [messages, tx] = await Promise.all([db.advisor_messages.orderBy('created_at').toArray(), db.transactions.toArray()])
    return { messages: live(messages), tx: new Map(tx.map((t) => [t.id, t])) }
  }, [db])
}

function Message({ m, reply, tx, onOpenTx }) {
  if (m.role === 'user') {
    return (
      <div className="msg-row mine">
        <p className="bubble mine">{m.body}</p>
        {m.status === 'queued' && !reply && <small className="msg-state">{LOCAL ? 'Working it out…' : 'Waiting for your laptop…'}</small>}
        {m.status === 'failed' && <small className="msg-state error">The advisor couldn’t answer this one. <button className="link" onClick={() => { ask(m.body); remove('advisor_messages', m.id) }}>Ask again</button></small>}
      </div>
    )
  }
  if (m.kind === 'report') {
    const { title, text } = splitReport(m.body)
    return <article className="advisor-card"><h3>{title}</h3><p>{plain(text)}</p></article>
  }
  if (m.kind === 'purchase') {
    return (
      <article className={`advisor-card verdict-${m.verdict}`}>
        <h3><span className={`verdict ${m.verdict}`}>{VERDICTS[m.verdict]}</span>{tx ? ` ${tx.note || 'Purchase'} · ${formatDh(tx.amount)}` : ' Purchase'}</h3>
        <p>{plain(m.body)}</p>
        {tx && !tx.deleted_at && <button className="link" onClick={() => onOpenTx(tx)}>Open purchase</button>}
      </article>
    )
  }
  return <div className="msg-row"><p className="bubble">{plain(m.body)}</p></div>
}

export default function Advisor({ onBack, onEdit }) {
  const data = useMessages()
  const [text, setText] = useState('')
  const end = useRef(null)
  const count = data?.messages.length ?? 0
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [count])

  async function send(e, value = text) {
    e?.preventDefault()
    if (!value.trim()) return
    await ask(value)
    setText('')
  }
  const replies = new Map((data?.messages ?? []).filter((m) => m.reply_to).map((m) => [m.reply_to, m]))

  return (
    <Page title="Advisor" onBack={onBack}>
      {data && count === 0 && (
        <div className="advisor-empty">
          <p className="group-footer">{LOCAL
            ? 'Ask about your money: every answer is worked out from your own numbers, on this phone. It also checks big purchases and writes a report after payday and on Sundays.'
            : 'Ask anything about your money. Your laptop answers with a local model when it’s on, and checks big purchases and writes a report after payday and on Sundays.'}</p>
          {SUGGESTIONS.map((s) => <button key={s} className="pill ghost suggestion" onClick={() => send(null, s)}>{s}</button>)}
        </div>
      )}
      <div className="conversation">
        {(data?.messages ?? []).map((m) => (
          <div key={m.id}>
            <small className="msg-time">{when.format(new Date(m.created_at))}</small>
            <Message m={m} reply={replies.get(m.id)} tx={data.tx.get(m.transaction_id)} onOpenTx={onEdit} />
          </div>
        ))}
        {LOCAL && count > 0 && (
          <div className="advisor-chips">
            {SUGGESTIONS.map((s) => <button key={s} className="pill ghost suggestion" onClick={() => send(null, s)}>{s}</button>)}
          </div>
        )}
        <div ref={end} className="conversation-end" />
      </div>
      {/* Rendered into <body>: the page's entrance animation uses a transform, which would make
          position: fixed relative to the page instead of the screen. */}
      {createPortal(<form className="composer" onSubmit={send}>
        <textarea rows={1} maxLength={4000} placeholder="Ask your advisor" value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} aria-label="Your question" />
        <button className="pill" type="submit" disabled={!text.trim()}>Send</button>
      </form>, document.body)}
    </Page>
  )
}

// Latest report or verdict, shown on Insights.
export function AdvisorCard({ onOpen }) {
  const db = getDb()
  const latest = useLiveQuery(async () => live(await db.advisor_messages.orderBy('created_at').reverse().limit(30).toArray())
    .find((m) => m.role === 'advisor' && m.kind !== 'chat'), [db])
  if (!latest) return null
  const { title, text } = latest.kind === 'report' ? splitReport(latest.body) : { title: `Purchase check · ${VERDICTS[latest.verdict]}`, text: latest.body }
  return (
    <button className="advisor-card insights-advisor" onClick={onOpen}>
      <h3>{title}</h3>
      <p className="clamp">{plain(text)}</p>
      <span className="link">Open Advisor</span>
    </button>
  )
}
