import { useEffect, useMemo, useState } from 'react'
import { supabase } from './lib/supabase'
import { formatDh, formatDhShort, splitDh } from './lib/money'
import { cycleFor } from './lib/cycle'
import { dayLabel } from './lib/dates'
import { toneFor } from './lib/greeting'
import { ChevronLeft, ChevronRight } from './icons'

function fetchCycle({ start, end }) {
  return supabase
    .from('transactions')
    .select('type, amount, occurred_on, note, category:categories(name)')
    .eq('status', 'confirmed')
    .neq('type', 'transfer')
    .gte('occurred_on', start)
    .lte('occurred_on', end)
}

function summarize(rows, cycle) {
  const perDay = Object.fromEntries(cycle.days.map((d) => [d, 0]))
  const byCategory = new Map()
  let spent = 0
  let received = 0
  let biggest = null
  for (const t of rows) {
    if (t.type === 'income') { received += t.amount; continue }
    spent += t.amount
    perDay[t.occurred_on] += t.amount
    const name = t.category?.name ?? 'No category'
    const c = byCategory.get(name) ?? { name, amount: 0, count: 0 }
    c.amount += t.amount
    c.count += 1
    byCategory.set(name, c)
    if (!biggest || t.amount > biggest.amount) biggest = t
  }
  const elapsed = cycle.days.filter((d) => d <= cycle.today).length || cycle.days.length
  const categories = [...byCategory.values()].sort((a, b) => b.amount - a.amount)
  return { perDay, categories, spent, received, biggest, average: Math.round(spent / elapsed) }
}

function DailyChart({ cycle, perDay, average, selected, onSelect }) {
  const days = cycle.days
  const max = Math.max(...Object.values(perDay), average, 1)
  const W = 340, H = 150, gap = 3
  const bw = (W - gap * (days.length - 1)) / days.length
  const y = (v) => H - (v / max) * (H - 8)

  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H + 18}`} role="img" aria-label="Daily spending">
      {days.map((d, i) => {
        const v = perDay[d]
        const future = d > cycle.today
        const h = future ? 3 : Math.max(v ? H - y(v) : 3, 3)
        const x = i * (bw + gap)
        return (
          <g key={d} onClick={() => !future && onSelect(selected === d ? null : d)} className="chart-day">
            <rect x={x - gap / 2} y="0" width={bw + gap} height={H} fill="transparent" />
            <rect className={`bar${d === selected ? ' selected' : ''}${d === cycle.today ? ' today' : ''}${future ? ' future' : ''}`}
              x={x} y={H - h} width={bw} height={h} rx={Math.min(bw / 2, 3)}
              style={{ '--i': i }} />
          </g>
        )
      })}
      {average > 0 && <line className="avg" x1="0" x2={W} y1={y(average)} y2={y(average)} />}
      {[0, Math.floor(days.length / 2), days.length - 1].map((i) => (
        <text key={i} className="axis" x={i * (bw + gap) + bw / 2} y={H + 14}
          textAnchor={i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle'}>
          {Number(days[i].slice(8))}
        </text>
      ))}
    </svg>
  )
}

export default function Insights({ refreshKey, payday }) {
  const [offset, setOffset] = useState(0)
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  const [selected, setSelected] = useState(null)
  const cycle = useMemo(() => cycleFor(payday, offset), [payday, offset])

  useEffect(() => {
    let active = true
    fetchCycle(cycle).then(({ data, error }) => {
      if (!active) return
      if (error) setError(error.message)
      else setRows(data)
    })
    return () => {
      active = false
    }
  }, [cycle, refreshKey])

  function move(step) {
    setRows(null)
    setSelected(null)
    setOffset((o) => o + step)
  }

  if (error) return <p className="error" role="alert">{error}</p>

  const s = rows && summarize(rows, cycle)
  const headline = selected ? s.perDay[selected] : s?.spent ?? 0
  const { whole, cents } = splitDh(headline)

  return (
    <>
      <div className="cycle-switch">
        <button className="icon-btn" onClick={() => move(-1)} aria-label="Previous cycle"><ChevronLeft size={20} /></button>
        <span>{cycle.label}</span>
        <button className="icon-btn" onClick={() => move(1)} disabled={offset === 0} aria-label="Next cycle"><ChevronRight size={20} /></button>
      </div>

      <section className="chart-card" aria-live="polite">
        <p className="chart-label">{selected ? dayLabel(selected) : 'Spent this cycle'}</p>
        <p className="chart-amount">{whole}<span>{cents} MAD</span></p>
        {s ? (
          <DailyChart key={cycle.start} cycle={cycle} perDay={s.perDay} average={s.average} selected={selected} onSelect={setSelected} />
        ) : <div className="chart skeleton" />}
        {s && s.average > 0 && <p className="chart-legend"><i /> Daily average {formatDh(s.average)}</p>}
      </section>

      {s && (
        <>
          <ul className="stats">
            <li><small>Received</small><strong className="income">{formatDhShort(s.received)}</strong></li>
            <li><small>Spent</small><strong>{formatDhShort(s.spent)}</strong></li>
            <li><small>Net</small><strong className={s.received - s.spent < 0 ? 'negative' : undefined}>{formatDhShort(s.received - s.spent)}</strong></li>
          </ul>

          <section className="group-section">
            <h2 className="group-title">Categories</h2>
            {s.categories.length === 0 ? (
              <p className="group-footer">No spending in this cycle yet.</p>
            ) : (
              <ul className="group">
                {s.categories.map((c) => {
                  const share = c.amount / s.spent
                  const tone = c.name === 'No category' ? 'neutral' : toneFor(c.name)
                  return (
                    <li key={c.name} className="cell category">
                      <span className={`squircle tone-${tone}`} aria-hidden="true">{c.name[0].toUpperCase()}</span>
                      <span className="cell-text">{c.name}<small>{c.count} {c.count === 1 ? 'expense' : 'expenses'} · {Math.round(share * 100)} %</small></span>
                      <span className="cell-value">{formatDh(c.amount)}</span>
                      <span className="meter"><span className={`tone-${tone}`} style={{ '--share': share }} /></span>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          {s.biggest && (
            <section className="group-section">
              <h2 className="group-title">Highlights</h2>
              <ul className="group">
                <li className="cell">
                  <span className="cell-text">Biggest expense<small>{s.biggest.category?.name ?? 'No category'}{s.biggest.note ? ` · ${s.biggest.note}` : ''} · {dayLabel(s.biggest.occurred_on)}</small></span>
                  <span className="cell-value">{formatDh(s.biggest.amount)}</span>
                </li>
                <li className="cell">
                  <span className="cell-text">Daily average<small>Over {cycle.days.filter((d) => d <= cycle.today).length} days</small></span>
                  <span className="cell-value">{formatDh(s.average)}</span>
                </li>
              </ul>
            </section>
          )}
        </>
      )}
    </>
  )
}
