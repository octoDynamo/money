import { useDeferredValue, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Page from './Page'
import TxList from './TxList'
import { describe } from './lib/describe'
import CategoryOptions from './CategoryOptions'
import { getDb, live } from './lib/db'
import { formatDh } from './lib/money'
import { cycleFor } from './lib/cycle'
import { norm } from './lib/parser'
import { todayISO, toISODate } from './lib/dates'

const TYPES = [['', 'All'], ['expense', 'Expenses'], ['income', 'Income'], ['transfer', 'Transfers']]

function rangeFor(preset, payday) {
  const today = todayISO()
  if (preset === 'cycle') { const c = cycleFor(payday, 0); return [c.start, c.end] }
  if (preset === 'last') { const c = cycleFor(payday, -1); return [c.start, c.end] }
  if (preset === '90') { const d = new Date(); d.setDate(d.getDate() - 89); return [toISODate(d), today] }
  if (preset === 'year') return [`${today.slice(0, 4)}-01-01`, today]
  return ['0000-01-01', '9999-12-31']
}

export default function Activity({ onBack, onEdit, payday }) {
  const db = getDb()
  const data = useLiveQuery(async () => ({
    tx: live(await db.transactions.toArray()),
    accounts: await db.accounts.toArray(),
    categories: await db.categories.toArray(),
  }), [db])
  const [query, setQuery] = useState('')
  const [type, setType] = useState('')
  const [category, setCategory] = useState('')
  const [account, setAccount] = useState('')
  const [preset, setPreset] = useState('all')
  const q = useDeferredValue(norm(query.trim()))

  const result = useMemo(() => {
    if (!data) return null
    const [from, to] = rangeFor(preset, payday)
    const names = new Map(data.accounts.map((a) => [a.id, a.name]))
    const inCategory = (t) => !category || t.category_id === category
      || data.categories.find((c) => c.id === t.category_id)?.parent_id === category
    const rows = data.tx.filter((t) => {
      if (type && t.type !== type) return false
      if (account && t.account_id !== account && t.to_account_id !== account) return false
      if (!inCategory(t) || t.occurred_on < from || t.occurred_on > to) return false
      if (!q) return true
      const { title, detail } = describe(t, data.categories, names)
      const amount = (t.amount / 100).toFixed(2)
      return norm(`${title} ${detail} ${t.raw_text ?? ''}`).includes(q) || amount.startsWith(q.replace(',', '.'))
    }).sort((a, b) => b.occurred_on.localeCompare(a.occurred_on) || b.created_at.localeCompare(a.created_at))
    const net = rows.reduce((s, t) => s + (t.type === 'income' ? t.amount : t.type === 'expense' ? -t.amount : 0), 0)
    return { rows, net }
  }, [data, q, type, category, account, preset, payday])

  const filtered = type || category || account || preset !== 'all'

  return (
    <Page title="Activity" onBack={onBack}>
      <input className="search" type="search" placeholder="Search notes, categories, amounts" value={query} onChange={(e) => setQuery(e.target.value)} />
      <fieldset className="segmented">
        <legend className="visually-hidden">Type</legend>
        {TYPES.map(([value, label]) => (
          <label key={value}><input type="radio" name="act-type" checked={type === value} onChange={() => setType(value)} />{label}</label>
        ))}
      </fieldset>
      <div className="filters">
        <select aria-label="Period" value={preset} onChange={(e) => setPreset(e.target.value)}>
          <option value="all">All time</option><option value="cycle">This cycle</option><option value="last">Last cycle</option>
          <option value="90">Last 90 days</option><option value="year">This year</option>
        </select>
        <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          <CategoryOptions categories={(data?.categories ?? []).filter((c) => !c.deleted_at)} groupSuffix=" (all)" />
        </select>
        <select aria-label="Account" value={account} onChange={(e) => setAccount(e.target.value)}>
          <option value="">All accounts</option>
          {(data?.accounts ?? []).filter((a) => !a.deleted_at).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        {filtered && <button className="link-btn" onClick={() => { setType(''); setCategory(''); setAccount(''); setPreset('all') }}>Clear</button>}
      </div>
      {result && (
        <>
          <p className="result-summary">{result.rows.length} {result.rows.length === 1 ? 'result' : 'results'} · net {formatDh(result.net)}</p>
          {result.rows.length === 0
            ? <p className="group-footer">Nothing matches. Try fewer filters or another word.</p>
            : <TxList rows={result.rows.slice(0, 300)} categories={data.categories} accounts={data.accounts} onEdit={onEdit} />}
          {result.rows.length > 300 && <p className="group-footer">Showing the 300 most recent. Narrow the search to see older ones.</p>}
        </>
      )}
    </Page>
  )
}
