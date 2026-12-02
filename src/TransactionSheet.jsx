import { useImperativeHandle, useRef, useState } from 'react'
import { getDb, live, save as saveRow, saveMany } from './lib/db'
import { undoable } from './lib/undo'
import { byName } from './lib/ledger'
import { toCentimes } from './lib/money'
import { todayISO } from './lib/dates'
import { parse } from './lib/parser'
import QuickDrafts from './QuickDrafts'
import CategoryOptions from './CategoryOptions'
import { buildTree } from './lib/categories'
import { classify } from './lib/smart'

const NEW = '__new'
const TYPES = [['expense', 'Expense'], ['income', 'Income'], ['transfer', 'Transfer']]

function readLastAccount() {
  try { return localStorage.getItem('lastAccountId') } catch { return null }
}
function saveLastAccount(id) {
  try { localStorage.setItem('lastAccountId', id) } catch { /* storage unavailable */ }
}
const newValue = (s) => `new:${s.parent}/${s.sub}`
const centsToInput = (c) => (c / 100).toFixed(2).replace('.', ',').replace(',00', '')

// Add, edit and delete transactions. Parent opens it with ref.current.open(tx?).
export default function TransactionSheet({ ref, onSaved }) {
  const sheet = useRef(null)
  const quickInput = useRef(null)
  const amountInput = useRef(null)
  const [editingId, setEditingId] = useState(null)
  const [accounts, setAccounts] = useState([])
  const [categories, setCategories] = useState([])
  const [type, setType] = useState('expense')
  const [amount, setAmount] = useState('')
  const [accountId, setAccountId] = useState('')
  const [toAccountId, setToAccountId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [newCategory, setNewCategory] = useState('')
  const [newParent, setNewParent] = useState('')
  const [date, setDate] = useState(todayISO)
  const [note, setNote] = useState('')
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [quick, setQuick] = useState('')
  const [drafts, setDrafts] = useState([])
  const [rules, setRules] = useState(new Map())
  const quickVersion = useRef(0)

  async function open(tx = null, quickText = null) {
    setEditingId(tx?.id ?? null)
    setType(tx?.type ?? 'expense')
    setAmount(tx ? centsToInput(tx.amount) : '')
    setCategoryId(tx?.category_id ?? '')
    setNewCategory('')
    setNewParent('')
    setDate(tx?.occurred_on ?? todayISO())
    setNote(tx?.note ?? '')
    setError(null)
    setQuick('')
    setDrafts([])
    sheet.current.showModal()
    const focusTarget = tx ? amountInput : quickInput
    focusTarget.current?.focus()

    const db = getDb()
    const acc = { data: byName(await db.accounts.toArray()).filter((a) => !a.archived) }
    setAccounts(acc.data)
    setCategories(byName(await db.categories.toArray()))
    const learned = new Map(live(await db.keyword_rules.toArray()).map((r) => [r.keyword, r.category_id]))
    setRules(learned)
    const last = readLastAccount()
    const from = tx?.account_id ?? (acc.data.some((a) => a.id === last) ? last : (acc.data[0]?.id ?? ''))
    setAccountId(from)
    setToAccountId(tx?.to_account_id ?? (acc.data.find((a) => a.id !== from)?.id ?? ''))
    if (quickText) onQuick(quickText, { accounts: acc.data, categories: byName(await db.categories.toArray()), rules: learned, accountId: from })
  }

  useImperativeHandle(ref, () => ({ open }))

  async function resolveCategory() {
    if (categoryId !== NEW) return categoryId || null
    const clean = newCategory.trim()
    if (categories.some((c) => c.name.toLowerCase() === clean.toLowerCase())) throw new Error(`“${clean}” already exists — pick it from the list.`)
    const data = await saveRow('categories', { name: clean, parent_id: newParent || null })
    setCategories((list) => [...list, data].sort((a, b) => a.name.localeCompare(b.name)))
    setCategoryId(data.id)
    setNewCategory('')
    setNewParent('')
    return data.id
  }

  // ctx lets open() parse a deep-linked sentence before the state updates above have landed.
  function onQuick(text, ctx = { accounts, categories, rules, accountId }) {
    setQuick(text)
    setError(null)
    const version = ++quickVersion.current
    const items = parse(text, { accounts: ctx.accounts, categories: ctx.categories, rules: ctx.rules, defaultAccountId: ctx.accountId || null })
    setDrafts(items.map((it) => ({
      ...it,
      note: it.note ?? '',
      amountText: it.amount === null ? '' : centsToInput(it.amount),
      category: it.categoryId ?? (it.suggestion ? newValue(it.suggestion) : ''),
    })))
    // Ask the on-device model about words the rules didn't know (runs in the background).
    items.forEach(async (it, i) => {
      if (it.type !== 'expense' || !it.keyword || ['rule', 'name'].includes(it.source)) return
      const guess = await classify(it.keyword)
      if (!guess || quickVersion.current !== version) return
      if (it.source === 'builtin' && guess.categoryId === it.categoryId) return
      if (it.source === 'builtin' && guess.confidence < 0.8) return // keep the dictionary unless the model is sure
      setDrafts((list) => list.map((d, j) => (j === i && !d.touched
        ? { ...d, category: guess.categoryId, source: 'model', confidence: guess.confidence }
        : d)))
    })
  }

  // Creates any "New: Parent › Sub" categories once (parent first), returning "Parent/Sub" -> sub id.
  async function ensureCategories(values) {
    const known = [...categories]
    const find = (name) => known.find((c) => c.name.toLowerCase() === name.toLowerCase())
    async function create(name, parentId) {
      const data = await saveRow('categories', { name, parent_id: parentId })
      known.push(data)
      return data
    }
    const ids = new Map()
    for (const value of new Set(values)) {
      const [parentName, subName] = value.split('/')
      const parent = find(parentName) ?? (await create(parentName, null))
      const sub = find(subName) ?? (await create(subName, parent.id))
      ids.set(value, sub.id)
    }
    return ids
  }

  async function saveAll() {
    const parsed = drafts.map((d) => ({ ...d, cents: toCentimes(d.amountText) }))
    if (parsed.some((d) => !d.cents)) return setError('Every item needs an amount above zero.')
    if (parsed.some((d) => d.type === 'transfer' && (!d.toAccountId || d.toAccountId === d.accountId))) {
      return setError('A transfer needs two different accounts — add a bank and a cash account first.')
    }
    setError(null)
    setSaving(true)
    try {
      const created = await ensureCategories(parsed.filter((d) => d.type === 'expense' && d.category.startsWith('new:')).map((d) => d.category.slice(4)))
      const categoryOf = (d) => (d.category.startsWith('new:') ? created.get(d.category.slice(4)) : d.category || null)
      const rows = parsed.map((d) => ({
        type: d.type,
        amount: d.cents,
        account_id: d.accountId,
        to_account_id: d.type === 'transfer' ? d.toAccountId : null,
        category_id: d.type === 'expense' ? categoryOf(d) : null,
        occurred_on: d.date,
        note: d.note.trim() || null,
        raw_text: quick.trim(),
        source: 'local',
        confidence: d.confidence,
        status: 'confirmed',
      }))
      await saveMany('transactions', rows)

      // Learn: remember which category each keyword ended up in.
      const learned = new Map()
      parsed.forEach((d, i) => {
        if (d.type === 'expense' && d.keyword && rows[i].category_id) learned.set(d.keyword, rows[i].category_id)
      })
      if (learned.size) {
        await saveMany('keyword_rules', [...learned].map(([keyword, category_id]) => ({ keyword, category_id, deleted_at: null })))
      }
      saveLastAccount(rows.at(-1).account_id)
      finish()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  function finish() {
    sheet.current.close()
    onSaved()
  }

  async function save(e) {
    e.preventDefault()
    if (quickMode) return saveAll()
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
      // Saving an entry that was waiting for review (from Siri) confirms it.
      await saveRow('transactions', editingId ? { ...row, id: editingId, status: 'confirmed' } : { ...row, status: 'confirmed', source: 'manual' })
      if (!editingId) saveLastAccount(accountId)
      finish()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    await undoable('Transaction deleted', async (remember) => {
      await remember('transactions', editingId)
      await saveRow('transactions', { id: editingId, deleted_at: new Date().toISOString() })
    })
    finish()
  }

  const quickMode = !editingId && quick.trim() !== ''
  const title = quickMode ? `${drafts.length} ${drafts.length === 1 ? 'Item' : 'Items'}` : editingId ? 'Edit Transaction' : { expense: 'New Expense', income: 'New Income', transfer: 'New Transfer' }[type]

  return (
    <dialog ref={sheet} className="sheet" onClick={(e) => e.target === sheet.current && sheet.current.close()}>
      <form onSubmit={save}>
        <header className="sheet-nav">
          <button type="button" className="nav-btn" onClick={() => sheet.current.close()}>Cancel</button>
          <h2>{title}</h2>
          <button type="submit" className="nav-btn strong" disabled={saving || (quickMode && drafts.length === 0)}>
            {editingId ? 'Save' : quickMode && drafts.length > 1 ? 'Add All' : 'Add'}
          </button>
        </header>

        {!editingId && (
          <div className="quick">
            <textarea ref={quickInput} aria-label="Quick add" rows={2} placeholder="taxi 35 cash, café 12 et courses 240 hier"
              value={quick} onChange={(e) => onQuick(e.target.value)} />
            <p className="group-footer">Type or dictate several expenses at once. Tap the mic on the keyboard to speak.</p>
          </div>
        )}

        {quickMode && (
          <>
            <QuickDrafts drafts={drafts} accounts={accounts} categories={categories}
              onChange={(i, patch) => setDrafts((list) => list.map((d, j) => (j === i ? { ...d, ...patch } : d)))}
              onRemove={(i) => setDrafts((list) => list.filter((_, j) => j !== i))} />
            {drafts.some((d) => d.amountText === '' || (d.type === 'expense' && d.category === '')) && (
              <p className="group-footer warn">Highlighted items need an amount or a category.</p>
            )}
          </>
        )}

        {!quickMode && (<>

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
          <input inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} ref={amountInput} required />
          <span className="amount-unit">MAD</span>
        </label>

        <ul className="group">
          {type === 'expense' && (
            <li className="field">
              <label htmlFor="tx-cat">Category</label>
              <select id="tx-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">None</option>
                <CategoryOptions categories={categories} />
                <option value={NEW}>New Category…</option>
              </select>
            </li>
          )}
          {type === 'expense' && categoryId === NEW && (
            <li className="field">
              <label htmlFor="tx-newcat">Name</label>
              <input id="tx-newcat" placeholder="Breakfast, Taxi, Billiard" value={newCategory} onChange={(e) => setNewCategory(e.target.value)} required />
            </li>
          )}
          {type === 'expense' && categoryId === NEW && (
            <li className="field">
              <label htmlFor="tx-newparent">Inside</label>
              <select id="tx-newparent" value={newParent} onChange={(e) => setNewParent(e.target.value)}>
                <option value="">Nothing (new group)</option>
                {buildTree(categories).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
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

        </>)}

        {error && <p className="error" role="alert">{error}</p>}

        {editingId && (
          <ul className="group">
            <li className="cell">
              <button type="button" className="cell-action destructive" onClick={remove} disabled={saving}>Delete Transaction</button>
            </li>
          </ul>
        )}
      </form>
    </dialog>
  )
}
