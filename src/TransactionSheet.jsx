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

  const submitLabel = editingId ? 'Save changes' : { expense: 'Add expense', income: 'Add income', transfer: 'Add transfer' }[type]

  return (
    <>
      <div className="dock" aria-hidden="true" />
      <button className="fab" aria-label="Add transaction" onClick={() => open()}>+</button>
      <dialog ref={sheet} className="sheet" onClick={(e) => e.target === sheet.current && sheet.current.close()}>
        <form onSubmit={save}>
          <fieldset className="segmented three">
            <legend className="visually-hidden">Type</legend>
            {TYPES.map(([value, label]) => (
              <label key={value}>
                <input type="radio" name="tx-type" value={value} checked={type === value} onChange={() => setType(value)} />
                {label}
              </label>
            ))}
          </fieldset>
          <label>Amount
            <span className="input-suffix">
              <input inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus required />
              <span>MAD</span>
            </span>
          </label>
          {type === 'expense' && (
            <label>Category
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">No category</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                <option value={NEW}>New category…</option>
              </select>
            </label>
          )}
          {type === 'expense' && categoryId === NEW && (
            <label>New category name
              <input placeholder="Courses, Transport, Café…" value={newCategory} onChange={(e) => setNewCategory(e.target.value)} required />
            </label>
          )}
          <div className="row">
            <label>{{ expense: 'Paid from', income: 'Received in', transfer: 'From' }[type]}
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)} required>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
            {type === 'transfer' ? (
              <label>To
                <select value={toAccountId} onChange={(e) => setToAccountId(e.target.value)} required>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </label>
            ) : (
              <label>Date
                <input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} required />
              </label>
            )}
          </div>
          {type === 'transfer' && (
            <label>Date
              <input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} required />
            </label>
          )}
          <label>Note
            <input placeholder="Optional — msemen + café" value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="sheet-actions">
            {editingId && (
              <button type="button" className={`btn-danger${confirmDelete ? ' armed' : ''}`} onClick={remove} disabled={saving}>
                {confirmDelete ? 'Confirm delete' : 'Delete'}
              </button>
            )}
            <button type="button" className="btn-ghost" onClick={() => sheet.current.close()}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : submitLabel}</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
