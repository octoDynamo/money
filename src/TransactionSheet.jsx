import { useImperativeHandle, useRef, useState } from 'react'
import { supabase } from './lib/supabase'
import { toCentimes } from './lib/money'
import { todayISO } from './lib/dates'

const NEW = '__new'
const TYPES = [['expense', 'Expense'], ['income', 'Income'], ['transfer', 'Transfer']]

function readLastAccount() {
  try { return localStorage.getItem('lastAccountId') } catch { return null }
}
function saveLastAccount(id) {
  try { localStorage.setItem('lastAccountId', id) } catch { /* storage unavailable */ }
}
const centsToInput = (c) => (c / 100).toFixed(2).replace('.', ',').replace(',00', '')

// Add, edit and delete transactions. Parent opens it with ref.current.open(tx?).
export default function TransactionSheet({ ref, onSaved }) {
  const sheet = useRef(null)
  const [editingId, setEditingId] = useState(null)
  const [accounts, setAccounts] = useState([])
  const [categories, setCategories] = useState([])
  const [type, setType] = useState('expense')
  const [amount, setAmount] = useState('')
  const [accountId, setAccountId] = useState('')
  const [toAccountId, setToAccountId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [newCategory, setNewCategory] = useState('')
  const [date, setDate] = useState(todayISO)
  const [note, setNote] = useState('')
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  async function open(tx = null) {
    setEditingId(tx?.id ?? null)
    setType(tx?.type ?? 'expense')
    setAmount(tx ? centsToInput(tx.amount) : '')
    setCategoryId(tx?.category_id ?? '')
    setNewCategory('')
    setDate(tx?.occurred_on ?? todayISO())
    setNote(tx?.note ?? '')
    setError(null)
    setConfirmDelete(false)
    sheet.current.showModal()

    const [acc, cat] = await Promise.all([
      supabase.from('accounts').select('id, name').eq('archived', false).order('name'),
      supabase.from('categories').select('id, name').order('name'),
    ])
    if (acc.error || cat.error) return setError((acc.error ?? cat.error).message)
    setAccounts(acc.data)
    setCategories(cat.data)
    const last = readLastAccount()
    const from = tx?.account_id ?? (acc.data.some((a) => a.id === last) ? last : (acc.data[0]?.id ?? ''))
    setAccountId(from)
    setToAccountId(tx?.to_account_id ?? (acc.data.find((a) => a.id !== from)?.id ?? ''))
  }

  useImperativeHandle(ref, () => ({ open }))

  async function resolveCategory() {
    if (categoryId !== NEW) return categoryId || null
    const { data, error } = await supabase
      .from('categories').insert({ name: newCategory.trim() }).select('id, name').single()
    if (error) throw new Error(error.code === '23505' ? `“${newCategory.trim()}” already exists — pick it from the list.` : error.message)
    setCategories((list) => [...list, data].sort((a, b) => a.name.localeCompare(b.name)))
    setCategoryId(data.id)
    setNewCategory('')
    return data.id
  }

  function finish() {
    sheet.current.close()
    onSaved()
  }

  async function save(e) {
    e.preventDefault()
    const cents = toCentimes(amount)
    if (!cents) return setError('Enter an amount above zero, like 12 or 12,50.')
    if (!accountId) return setError('Add an account first.')
    if (type === 'transfer' && (!toAccountId || toAccountId === accountId)) {
      return setError('Pick two different accounts for a transfer.')
    }
    setError(null)
    setSaving(true)
    try {
      const row = {
        type,
        amount: cents,
        account_id: accountId,
        to_account_id: type === 'transfer' ? toAccountId : null,
        category_id: type === 'expense' ? await resolveCategory() : null,
        occurred_on: date,
        note: note.trim() || null,
      }
      const { error } = editingId
        ? await supabase.from('transactions').update(row).eq('id', editingId)
        : await supabase.from('transactions').insert(row)
      if (error) throw new Error(error.message)
      if (!editingId) saveLastAccount(accountId)
      finish()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!confirmDelete) return setConfirmDelete(true)
    setSaving(true)
    const { error } = await supabase.from('transactions').delete().eq('id', editingId)
    setSaving(false)
    if (error) return setError(error.message)
    finish()
  }

  const title = editingId ? 'Edit Transaction' : { expense: 'New Expense', income: 'New Income', transfer: 'New Transfer' }[type]

  return (
    <dialog ref={sheet} className="sheet" onClick={(e) => e.target === sheet.current && sheet.current.close()}>
      <form onSubmit={save}>
        <header className="sheet-nav">
          <button type="button" className="nav-btn" onClick={() => sheet.current.close()}>Cancel</button>
          <h2>{title}</h2>
          <button type="submit" className="nav-btn strong" disabled={saving}>{editingId ? 'Save' : 'Add'}</button>
        </header>

        <fieldset className="segmented">
          <legend className="visually-hidden">Type</legend>
          {TYPES.map(([value, label]) => (
            <label key={value}>
              <input type="radio" name="tx-type" value={value} checked={type === value} onChange={() => setType(value)} />
              {label}
            </label>
          ))}
        </fieldset>

        <label className="amount-entry">
          <span className="visually-hidden">Amount</span>
          <input inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus required />
          <span className="amount-unit">MAD</span>
        </label>

        <ul className="group">
          {type === 'expense' && (
            <li className="field">
              <label htmlFor="tx-cat">Category</label>
              <select id="tx-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">None</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                <option value={NEW}>New Category…</option>
              </select>
            </li>
          )}
          {type === 'expense' && categoryId === NEW && (
            <li className="field">
              <label htmlFor="tx-newcat">Name</label>
              <input id="tx-newcat" placeholder="Courses, Transport" value={newCategory} onChange={(e) => setNewCategory(e.target.value)} required />
            </li>
          )}
          <li className="field">
            <label htmlFor="tx-from">{{ expense: 'Paid from', income: 'Received in', transfer: 'From' }[type]}</label>
            <select id="tx-from" value={accountId} onChange={(e) => setAccountId(e.target.value)} required>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </li>
          {type === 'transfer' && (
            <li className="field">
              <label htmlFor="tx-to">To</label>
              <select id="tx-to" value={toAccountId} onChange={(e) => setToAccountId(e.target.value)} required>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </li>
          )}
          <li className="field">
            <label htmlFor="tx-date">Date</label>
            <input id="tx-date" type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} required />
          </li>
          <li className="field">
            <label htmlFor="tx-note">Note</label>
            <input id="tx-note" placeholder="Optional" value={note} onChange={(e) => setNote(e.target.value)} />
          </li>
        </ul>

        {error && <p className="error" role="alert">{error}</p>}

        {editingId && (
          <ul className="group">
            <li className="cell">
              <button type="button" className={`cell-action destructive${confirmDelete ? ' armed' : ''}`} onClick={remove} disabled={saving}>
                {confirmDelete ? 'Tap Again to Delete' : 'Delete Transaction'}
              </button>
            </li>
          </ul>
        )}
      </form>
    </dialog>
  )
}
