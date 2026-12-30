import { useRef } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Page from './Page'
import CategorySheet from './CategorySheet'
import { getDb, live } from './lib/db'
import { buildTree } from './lib/categories'
import { formatDhShort } from './lib/money'
import { toneFor } from './lib/greeting'
import { ChevronRight } from './icons'

export default function ManageCategories({ onBack }) {
  const db = getDb()
  const sheet = useRef(null)
  const tree = useLiveQuery(async () => buildTree(live(await db.categories.toArray()).sort((a, b) => a.name.localeCompare(b.name))), [db])

  const Row = ({ c, sub }) => (
    <li className={`cell${sub ? ' sub-cell' : ''}`}>
      <button className="cell-button" onClick={() => sheet.current.open(c)}>
        {sub ? <span /> : <span className={`squircle tone-${toneFor(c.name)}`} aria-hidden="true">{c.name[0].toUpperCase()}</span>}
        <span className="cell-text">{c.name}{c.monthly_budget || c.fixed ? <small>{[c.fixed && 'Fixed expense', c.monthly_budget && `Budget ${formatDhShort(c.monthly_budget)}`].filter(Boolean).join(' · ')}</small> : null}</span>
        <span className="cell-value"><ChevronRight size={16} className="disclosure" /></span>
      </button>
    </li>
  )

  return (
    <Page title="Categories" onBack={onBack} action={<button className="nav-btn strong" onClick={() => sheet.current.open()}>Add</button>}>
      {(tree ?? []).map((g) => (
        <ul key={g.id} className="group group-gap">
          <Row c={g} />
          {g.subs.map((s) => <Row key={s.id} c={s} sub />)}
          <li className="cell">
            <button className="cell-action" onClick={() => sheet.current.open(null, { parentId: g.id })}>Add to {g.name}</button>
          </li>
        </ul>
      ))}
      {tree?.length === 0 && <p className="group-footer">No categories yet. They’re also created automatically from Quick Add.</p>}
      <CategorySheet ref={sheet} />
    </Page>
  )
}
