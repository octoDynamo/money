import { useImperativeHandle, useRef, useState } from 'react'
import Sheet from './Sheet'
import CategoryOptions from './CategoryOptions'
import { getDb, live, save } from './lib/db'
import { byName } from './lib/ledger'
import { toCentimes } from './lib/money'
import { todayISO } from './lib/dates'
import { undoable } from './lib/undo'
import { postRecurring } from './lib/autopost'

const centsToInput = (c) => (c ? (c / 100).toFixed(2).replace('.', ',').replace(',00', '') : '')

export default function RecurringSheet({ ref }) {
  const sheet = useRef(null)
  const [rec, setRec] = useState(null)
  const [accounts, setAccounts] = useState([])
  const [categories, setCategories] = useState([])
  const [f, setF] = useState({})
  const [error, setError] = useState(null)
  const set = (patch) => setF((x) => ({ ...x, ...patch }))

  useImperativeHandle(ref, () => ({ open: (r) => sheet.current.open(r) }))

  async function onOpen(r = null) {
    const db = getDb()
    const acc = byName(await db.accounts.toArray()).filter((a) => !a.archived)
    setAccounts(acc)
    setCategories(byName(await db.categories.toArray()))
    setRec(r)
    setF({
      name: r?.name ?? '', type: r?.type ?? 'expense', amount: centsToInput(r?.amount), account_id: r?.account_id ?? acc[0]?.id ?? '',
      category_id: r?.category_id ?? '', day_of_month: String(r?.day_of_month ?? new Date().getDate()), starts_on: r?.starts_on ?? todayISO(), active: r?.active ?? true,
    })
    setError(null)
  }

  async function submit() {
    const amount = toCentimes(f.amount)
    const day = Number(f.day_of_month)
    if (!f.name.trim()) return setError('Give it a name, like Loyer or Internet.')
    if (!amount) return setError('Enter an amount above zero.')
    if (!Number.isInteger(day) || day < 1 || day > 31) return setError('Pick a day between 1 and 31.')
    if (!f.account_id) return setError('Add an account first.')
    await save('recurring', {
      ...(rec ? { id: rec.id } : {}), name: f.name.trim(), type: f.type, amount, account_id: f.account_id,
      category_id: f.type === 'expense' ? f.category_id || null : null, day_of_month: day, starts_on: f.starts_on, active: f.active,
    })
    sheet.current.close()
    postRecurring()
  }

  async function remove() {
    await undoable(`“${rec.name}” deleted`, async (remember) => {
      await remember('recurring', rec.id)
      await save('recurring', { id: rec.id, deleted_at: new Date().toISOString() })
    })
    sheet.current.close()
  }

  return (
    <Sheet ref={sheet} title={rec ? 'Edit Recurring' : 'New Recurring'} submitLabel={rec ? 'Save' : 'Add'} onOpen={onOpen} onSubmit={submit}>
      <fieldset className="segmented">
        <legend className="visually-hidden">Type</legend>
        {[['expense', 'Charge'], ['income', 'Income']].map(([v, l]) => (
          <label key={v}><input type="radio" name="rec-type" checked={f.type === v} onChange={() => set({ type: v })} />{l}</label>
        ))}
      </fieldset>
      <ul className="group">
        <li className="field"><label htmlFor="rec-name">Name</label>
          <input id="rec-name" placeholder="Loyer, Internet, Salaire" value={f.name ?? ''} onChange={(e) => set({ name: e.target.value })} required /></li>
        <li className="field"><label htmlFor="rec-amount">Amount</label>
          <input id="rec-amount" inputMode="decimal" placeholder="0,00 MAD" value={f.amount ?? ''} onChange={(e) => set({ amount: e.target.value })} required /></li>
        <li className="field"><label htmlFor="rec-day">Day of month</label>
          <input id="rec-day" inputMode="numeric" value={f.day_of_month ?? ''} onChange={(e) => set({ day_of_month: e.target.value })} required /></li>
        <li className="field"><label htmlFor="rec-acc">{f.type === 'income' ? 'Into' : 'From'}</label>
          <select id="rec-acc" value={f.account_id ?? ''} onChange={(e) => set({ account_id: e.target.value })}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select></li>
        {f.type === 'expense' && (
          <li className="field"><label htmlFor="rec-cat">Category</label>
            <select id="rec-cat" value={f.category_id ?? ''} onChange={(e) => set({ category_id: e.target.value })}>
              <option value="">None</option><CategoryOptions categories={live(categories)} />
            </select></li>
        )}
        <li className="field"><label htmlFor="rec-start">Starts</label>
          <input id="rec-start" type="date" value={f.starts_on ?? ''} onChange={(e) => set({ starts_on: e.target.value })} required /></li>
        <li className="field"><label htmlFor="rec-active">Active</label>
          <input id="rec-active" type="checkbox" role="switch" className="switch" checked={!!f.active} onChange={(e) => set({ active: e.target.checked })} /></li>
      </ul>
      <p className="group-footer">It’s added to your transactions automatically on that day each month (the last day in shorter months). Set “Starts” in the past to fill in earlier months.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {rec && <ul className="group"><li className="cell"><button type="button" className="cell-action destructive" onClick={remove}>Delete Recurring</button></li></ul>}
    </Sheet>
  )
}
