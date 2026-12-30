import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDb, live } from './lib/db'
import { formatDh, formatDhShort, splitDh } from './lib/money'
import { cycleFor } from './lib/cycle'
import { dayLabel } from './lib/dates'
import { toneFor } from './lib/greeting'
import { ChevronLeft, ChevronRight } from './icons'
import { rootOf } from './lib/categories'
import { fixedCategories, isEveryday } from './lib/planning'
import Budgets from './Budgets'
import { AdvisorCard } from './Advisor'

async function cycleData(db, { start, end }) {
  const [tx, categories] = await Promise.all([
    db.transactions.where('occurred_on').between(start, end, true, true).toArray(),
    db.categories.toArray(),
  ])
  // Entries waiting for review (Siri) count: their amount is known, only the category is a guess.
  const rows = live(tx).filter((t) => t.type !== 'transfer')
  return { rows, categories }
}

// The daily chart and average show everyday spending only: fixed costs (categories marked fixed, like
// rent) and entries posted by recurring items are counted in the totals, but would distort the average.
function summarize({ rows, categories }, cycle) {
  const perDay = Object.fromEntries(cycle.days.map((d) => [d, 0]))
  const byCategory = new Map()
  const fixed = fixedCategories(categories)
  let spent = 0
  let everyday = 0
  let received = 0
  let biggest = null
  for (const t of rows) {
    if (t.type === 'income') { received += t.amount; continue }
    spent += t.amount
    if (isEveryday(t, fixed)) { everyday += t.amount; perDay[t.occurred_on] += t.amount }
    // Roll every expense up to its group; remember which sub it came from.
    const root = rootOf(t.category_id, categories)
    const key = root?.id ?? 'none'
    const c = byCategory.get(key) ?? { id: key, name: root?.name ?? 'No category', amount: 0, count: 0, subs: new Map() }
    c.amount += t.amount
    c.count += 1
    const leaf = categories.find((k) => k.id === t.category_id)
    const subName = leaf && leaf.id !== root?.id ? leaf.name : 'General'
    c.subs.set(subName, (c.subs.get(subName) ?? 0) + t.amount)
    byCategory.set(key, c)
    if (!biggest || t.amount > biggest.amount) biggest = { ...t, categoryName: leaf ? leaf.name : 'No category' }
  }
  const elapsed = cycle.days.filter((d) => d <= cycle.today).length || cycle.days.length
  const groups = [...byCategory.values()].sort((a, b) => b.amount - a.amount)
  return { perDay, categories: groups, spent, received, biggest, fixedSpent: spent - everyday, elapsed, average: Math.round(everyday / elapsed) }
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

export default function Insights({ payday, onEditBudgets, onAdvisor }) {
  const db = getDb()
  const [offset, setOffset] = useState(0)
  const [selected, setSelected] = useState(null)
  const [open, setOpen] = useState(() => new Set())
  const cycle = useMemo(() => cycleFor(payday, offset), [payday, offset])
  const data = useLiveQuery(() => cycleData(db, cycle), [db, cycle])

  function move(step) {
    setSelected(null)
    setOffset((o) => o + step)
  }

  const s = data && summarize(data, cycle)
  const headline = selected ? s.perDay[selected] : s?.spent ?? 0 // a day: its everyday spending
  const { whole, cents } = splitDh(headline)

  return (
    <>
      <div className="cycle-switch">
        <button className="icon-btn" onClick={() => move(-1)} aria-label="Previous cycle"><ChevronLeft size={20} /></button>
        <span>{cycle.label}</span>
        <button className="icon-btn" onClick={() => move(1)} disabled={offset === 0} aria-label="Next cycle"><ChevronRight size={20} /></button>
      </div>

      <section className="chart-card" aria-live="polite">
        <p className="chart-label">{selected ? `${dayLabel(selected)} · everyday spending` : 'Spent this cycle'}</p>
        <p className="chart-amount">{whole}<span>{cents} MAD</span></p>
        {s ? (
          <DailyChart key={cycle.start} cycle={cycle} perDay={s.perDay} average={s.average} selected={selected} onSelect={setSelected} />
        ) : <div className="chart skeleton" />}
        {s && s.average > 0 && <p className="chart-legend"><i /> Daily average {formatDh(s.average)}</p>}
        {s && s.fixedSpent > 0 && <p className="chart-note">Bars and average: everyday spending. Fixed costs and recurring entries ({formatDhShort(s.fixedSpent)}) are left out.</p>}
      </section>

      {s && (
        <>
          <ul className="stats">
            <li><small>Received</small><strong className="income">{formatDhShort(s.received)}</strong></li>
            <li><small>Spent</small><strong>{formatDhShort(s.spent)}</strong></li>
            <li><small>Net</small><strong className={s.received - s.spent < 0 ? 'negative' : undefined}>{formatDhShort(s.received - s.spent)}</strong></li>
          </ul>

          <AdvisorCard onOpen={onAdvisor} />

          <Budgets categories={data.categories} expenses={data.rows.filter((t) => t.type === 'expense')} onEdit={onEditBudgets} />

          <section className="group-section">
            <h2 className="group-title">Categories</h2>
            {s.categories.length === 0 ? (
              <p className="group-footer">No spending in this cycle yet.</p>
            ) : (
              <ul className="group">
                {s.categories.map((c) => {
                  const share = c.amount / s.spent
                  const tone = c.id === 'none' ? 'neutral' : toneFor(c.name)
                  const expandable = c.subs.size > 1 || !c.subs.has('General')
                  const isOpen = open.has(c.id)
                  const toggle = () => setOpen((o) => { const n = new Set(o); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n })
                  return (
                    <li key={c.id} className="cell category">
                      <button className="category-row" onClick={expandable ? toggle : undefined} aria-expanded={expandable ? isOpen : undefined} disabled={!expandable}>
                        <span className={`squircle tone-${tone}`} aria-hidden="true">{c.name[0].toUpperCase()}</span>
                        <span className="cell-text">{c.name}<small>{c.count} {c.count === 1 ? 'expense' : 'expenses'} · {Math.round(share * 100)} %</small></span>
                        <span className="cell-value">{formatDh(c.amount)}{expandable && <ChevronRight size={16} className={`disclosure${isOpen ? ' open' : ''}`} />}</span>
                        <span className="meter"><span className={`tone-${tone}`} style={{ '--share': share }} /></span>
                      </button>
                      {isOpen && (
                        <ul className="subs">
                          {[...c.subs].sort((a, b) => b[1] - a[1]).map(([name, amount]) => (
                            <li key={name}>
                              <span>{name}</span>
                              <span className="sub-share">{Math.round((amount / c.amount) * 100)} %</span>
                              <span className="cell-value">{formatDh(amount)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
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
                  <span className="cell-text">Biggest expense<small>{s.biggest.categoryName}{s.biggest.note ? ` · ${s.biggest.note}` : ''} · {dayLabel(s.biggest.occurred_on)}</small></span>
                  <span className="cell-value">{formatDh(s.biggest.amount)}</span>
                </li>
                <li className="cell">
                  <span className="cell-text">Daily average<small>Everyday spending over {s.elapsed} days</small></span>
                  <span className="cell-value">{formatDh(s.average)}</span>
                </li>
                {s.fixedSpent > 0 && (
                  <li className="cell">
                    <span className="cell-text">Fixed costs<small>Fixed categories and recurring entries</small></span>
                    <span className="cell-value">{formatDh(s.fixedSpent)}</span>
                  </li>
                )}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  )
}
