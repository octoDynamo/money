import { useImperativeHandle, useRef, useState } from 'react'
import Sheet from './Sheet'
import { getDb, live, save } from './lib/db'
import { buildTree } from './lib/categories'
import { toCentimes } from './lib/money'
import { undoable } from './lib/undo'

const centsToInput = (c) => (c ? (c / 100).toFixed(2).replace('.', ',').replace(',00', '') : '')

// Add/edit a category: name, group, monthly budget. Parent: ref.current.open(category?, { parentId })
export default function CategorySheet({ ref }) {
  const sheet = useRef(null)
  const [category, setCategory] = useState(null)
  const [all, setAll] = useState([])
  const [name, setName] = useState('')
  const [parentId, setParentId] = useState('')
  const [budget, setBudget] = useState('')
  const [fixed, setFixed] = useState(false)
  const [error, setError] = useState(null)

  useImperativeHandle(ref, () => ({ open: (c, opts) => sheet.current.open(c, opts) }))

  async function onOpen(c = null, { parentId: p = '' } = {}) {
    setAll(live(await getDb().categories.toArray()))
    setCategory(c)
    setName(c?.name ?? '')
    setParentId(c ? c.parent_id ?? '' : p)
    setBudget(centsToInput(c?.monthly_budget))
    setFixed(!!c?.fixed)
    setError(null)
  }

  const hasSubs = category && all.some((c) => c.parent_id === category.id)
  const groups = buildTree(all).filter((g) => g.id !== category?.id)
  // A subcategory of a fixed group is fixed too.
  const parent = !hasSubs && parentId ? all.find((c) => c.id === parentId) : null
  const inherited = !!parent?.fixed

  async function submit() {
    const clean = name.trim()
    const cents = budget.trim() === '' ? null : toCentimes(budget)
    if (!clean) return setError('Give the category a name.')
    if (cents === null && budget.trim() !== '') return setError('Enter a budget like 1500, or leave it empty.')
    if (all.some((c) => c.id !== category?.id && c.name.toLowerCase() === clean.toLowerCase())) return setError(`“${clean}” already exists.`)
    await save('categories', { ...(category ? { id: category.id } : {}), name: clean, parent_id: hasSubs ? null : parentId || null, monthly_budget: cents, fixed: fixed && !inherited })
    sheet.current.close()
  }

  // Deleting keeps history meaningful: expenses move to the group (or to none), subs become groups.
  async function remove() {
    const db = getDb()
    const fallback = category.parent_id ?? null
    await undoable(`“${category.name}” deleted`, async (remember) => {
      for (const sub of all.filter((c) => c.parent_id === category.id)) {
        await remember('categories', sub.id)
        await save('categories', { id: sub.id, parent_id: null })
      }
      for (const t of live(await db.transactions.toArray()).filter((t) => t.category_id === category.id)) {
        await remember('transactions', t.id)
        await save('transactions', { id: t.id, category_id: fallback })
      }
      for (const r of live(await db.recurring.toArray()).filter((r) => r.category_id === category.id)) {
        await remember('recurring', r.id)
        await save('recurring', { id: r.id, category_id: fallback })
      }
      for (const k of live(await db.keyword_rules.toArray()).filter((k) => k.category_id === category.id)) {
        await remember('keyword_rules', k.keyword)
        await save('keyword_rules', { keyword: k.keyword, deleted_at: new Date().toISOString() })
      }
      await remember('categories', category.id)
      await save('categories', { id: category.id, deleted_at: new Date().toISOString() })
    })
    sheet.current.close()
  }

  return (
    <Sheet ref={sheet} title={category ? 'Edit Category' : 'New Category'} submitLabel={category ? 'Save' : 'Add'} onOpen={onOpen} onSubmit={submit}>
      <ul className="group">
        <li className="field">
          <label htmlFor="cat-name">Name</label>
          <input id="cat-name" placeholder="Food, Breakfast, Billiard" value={name} onChange={(e) => setName(e.target.value)} required />
        </li>
        <li className="field">
          <label htmlFor="cat-parent">Inside</label>
          <select id="cat-parent" value={hasSubs ? '' : parentId} disabled={hasSubs} onChange={(e) => setParentId(e.target.value)}>
            <option value="">Nothing (a group)</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </li>
        <li className="field">
          <label htmlFor="cat-budget">Monthly budget</label>
          <input id="cat-budget" inputMode="decimal" placeholder="None" value={budget} onChange={(e) => setBudget(e.target.value)} />
        </li>
      </ul>
      <p className="group-footer">
        {hasSubs ? 'This group has subcategories, so it stays a group. ' : ''}
        The budget is per pay cycle. A group’s budget covers all its subcategories.
      </p>
      <ul className="group">
        <li className="field">
          <label htmlFor="cat-fixed">Fixed expense</label>
          <span className="field-status">{inherited ? `Like ${parent.name}` : ''}</span>
          <input id="cat-fixed" type="checkbox" role="switch" className="switch" checked={fixed || inherited} disabled={inherited} onChange={(e) => setFixed(e.target.checked)} />
        </li>
      </ul>
      <p className="group-footer">
        For costs paid every cycle, like rent (logement), a loan or school fees{hasSubs ? ', for the whole group' : ''}. They’re left out of daily averages, and until they’re paid each cycle their usual amount is set aside from what you can spend per day.
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      {category && (
        <>
          <ul className="group">
            <li className="cell"><button type="button" className="cell-action destructive" onClick={remove}>Delete Category</button></li>
          </ul>
          <p className="group-footer">Its expenses move to {category.parent_id ? 'its group' : '“No category”'}{hasSubs ? ', and its subcategories become groups' : ''}. You can undo.</p>
        </>
      )}
    </Sheet>
  )
}
