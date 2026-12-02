import { useImperativeHandle, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Page from './Page'
import Sheet from './Sheet'
import { getDb, save } from './lib/db'
import { byName } from './lib/ledger'
import { goalProgress } from './lib/planning'
import { formatDhShort, toCentimes } from './lib/money'
import { todayISO } from './lib/dates'
import { undoable } from './lib/undo'

const centsToInput = (c) => (c ? (c / 100).toFixed(2).replace('.', ',').replace(',00', '') : '')
const monthYear = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' })

function GoalSheet({ ref, accounts }) {
  const sheet = useRef(null)
  const [goal, setGoal] = useState(null)
  const [f, setF] = useState({})
  const [error, setError] = useState(null)
  useImperativeHandle(ref, () => ({ open: (g) => sheet.current.open(g) }))
  const set = (patch) => setF((x) => ({ ...x, ...patch }))

  function onOpen(g = null) {
    setGoal(g)
    const savings = accounts.find((a) => a.type === 'savings') ?? accounts[0]
    setF({ name: g?.name ?? '', target: centsToInput(g?.target_amount), account_id: g?.account_id ?? savings?.id ?? '', target_date: g?.target_date ?? '' })
    setError(null)
  }
  async function submit() {
    const target = toCentimes(f.target)
    if (!f.name.trim()) return setError('Name your goal, like Laptop or Vacances.')
    if (!target) return setError('Enter the amount you want to reach.')
    if (!f.account_id) return setError('Add an account to save into first (a Savings account is best).')
    await save('goals', { ...(goal ? { id: goal.id } : {}), name: f.name.trim(), target_amount: target, account_id: f.account_id, target_date: f.target_date || null })
    sheet.current.close()
  }
  async function remove() {
    await undoable(`“${goal.name}” deleted`, async (remember) => {
      await remember('goals', goal.id)
      await save('goals', { id: goal.id, deleted_at: new Date().toISOString() })
    })
    sheet.current.close()
  }
  return (
    <Sheet ref={sheet} title={goal ? 'Edit Goal' : 'New Goal'} submitLabel={goal ? 'Save' : 'Add'} onOpen={onOpen} onSubmit={submit}>
      <ul className="group">
        <li className="field"><label htmlFor="g-name">Name</label><input id="g-name" placeholder="Laptop, Vacances" value={f.name ?? ''} onChange={(e) => set({ name: e.target.value })} required /></li>
        <li className="field"><label htmlFor="g-target">Target</label><input id="g-target" inputMode="decimal" placeholder="0 MAD" value={f.target ?? ''} onChange={(e) => set({ target: e.target.value })} required /></li>
        <li className="field"><label htmlFor="g-acc">Saved in</label>
          <select id="g-acc" value={f.account_id ?? ''} onChange={(e) => set({ account_id: e.target.value })}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select></li>
        <li className="field"><label htmlFor="g-date">By</label><input id="g-date" type="date" min={todayISO()} value={f.target_date ?? ''} onChange={(e) => set({ target_date: e.target.value })} /></li>
      </ul>
      <p className="group-footer">Money you add is moved into this account and counted towards the goal. The date is optional.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {goal && <ul className="group"><li className="cell"><button type="button" className="cell-action destructive" onClick={remove}>Delete Goal</button></li></ul>}
    </Sheet>
  )
}

function MoneySheet({ ref, accounts }) {
  const sheet = useRef(null)
  const [goal, setGoal] = useState(null)
  const [mode, setMode] = useState('add')
  const [amount, setAmount] = useState('')
  const [other, setOther] = useState('')
  const [error, setError] = useState(null)
  useImperativeHandle(ref, () => ({ open: (g, m) => sheet.current.open(g, m) }))

  function onOpen(g, m) {
    setGoal(g); setMode(m); setAmount(''); setError(null)
    setOther(accounts.find((a) => a.id !== g.account_id && a.type !== 'savings')?.id ?? accounts.find((a) => a.id !== g.account_id)?.id ?? '')
  }
  async function submit() {
    const cents = toCentimes(amount)
    if (!cents) return setError('Enter an amount above zero.')
    if (!other || other === goal.account_id) return setError('Pick a different account than the goal’s own.')
    const [from, to] = mode === 'add' ? [other, goal.account_id] : [goal.account_id, other]
    await save('transactions', { type: 'transfer', amount: cents, account_id: from, to_account_id: to, goal_id: goal.id,
      occurred_on: todayISO(), note: goal.name, status: 'confirmed', source: 'manual' })
    sheet.current.close()
  }
  return (
    <Sheet ref={sheet} title={mode === 'add' ? 'Add Money' : 'Take Out'} submitLabel={mode === 'add' ? 'Add' : 'Take Out'} onOpen={onOpen} onSubmit={submit}>
      <label className="amount-entry"><span className="visually-hidden">Amount</span>
        <input inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} required /><span className="amount-unit">MAD</span></label>
      <ul className="group">
        <li className="field"><label htmlFor="m-acc">{mode === 'add' ? 'From' : 'Into'}</label>
          <select id="m-acc" value={other} onChange={(e) => setOther(e.target.value)}>
            {accounts.filter((a) => a.id !== goal?.account_id).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select></li>
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
    </Sheet>
  )
}

export default function Goals({ onBack }) {
  const db = getDb()
  const edit = useRef(null)
  const money = useRef(null)
  const data = useLiveQuery(async () => ({
    goals: byName(await db.goals.toArray()),
    tx: await db.transactions.toArray(),
    accounts: byName(await db.accounts.toArray()).filter((a) => !a.archived),
  }), [db])
  const today = todayISO()

  return (
    <Page title="Savings Goals" onBack={onBack} action={<button className="nav-btn strong" onClick={() => edit.current.open()}>Add</button>}>
      {(data?.goals ?? []).map((g) => {
        const p = goalProgress(g, data.tx, today)
        return (
          <article key={g.id} className={`goal${p.done ? ' done' : ''}`}>
            <button className="goal-head" onClick={() => edit.current.open(g)}>
              <span className="goal-name">{g.name}</span>
              <span className="goal-pct">{Math.min(Math.round(p.ratio * 100), 100)} %</span>
            </button>
            <p className="goal-amount"><strong>{formatDhShort(p.saved)}</strong> of {formatDhShort(g.target_amount)}</p>
            <span className="meter goal-meter"><span className="budget-fill ok" style={{ '--share': Math.min(Math.max(p.ratio, 0), 1) }} /></span>
            <p className="goal-detail">
              {p.done ? 'Goal reached 🎉'
                : p.perMonth ? `${formatDhShort(p.perMonth)} a month to reach it by ${monthYear.format(new Date(`${g.target_date}T12:00`))}`
                  : `${formatDhShort(p.left)} to go`}
            </p>
            <div className="goal-actions">
              <button className="pill" onClick={() => money.current.open(g, 'add')}>Add Money</button>
              <button className="pill ghost" disabled={p.saved <= 0} onClick={() => money.current.open(g, 'take')}>Take Out</button>
            </div>
          </article>
        )
      })}
      {data?.goals.length === 0 && <p className="group-footer">Save towards something: a laptop, a trip, an emergency fund. Tap Add to start.</p>}
      <GoalSheet ref={edit} accounts={data?.accounts ?? []} />
      <MoneySheet ref={money} accounts={data?.accounts ?? []} />
    </Page>
  )
}
