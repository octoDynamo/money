import { useLiveQuery } from 'dexie-react-hooks'
import { getDb, live } from './lib/db'
import TxList from './TxList'

async function recent(db) {
  const [tx, accounts, categories] = await Promise.all([db.transactions.toArray(), db.accounts.toArray(), db.categories.toArray()])
  const rows = live(tx)
    .sort((a, b) => b.occurred_on.localeCompare(a.occurred_on) || b.created_at.localeCompare(a.created_at))
  return { rows: rows.slice(0, 30), pending: rows.filter((t) => t.status === 'pending'), accounts, categories }
}

export default function Transactions({ onEdit, onSeeAll }) {
  const db = getDb()
  const data = useLiveQuery(() => recent(db), [db])
  if (!data) return null

  return (
    <section className="group-section">
      {data.pending.length > 0 && (
        <div className="review-banner">
          <strong>{data.pending.length} {data.pending.length === 1 ? 'entry needs' : 'entries need'} a check</strong>
          <span>Added by Siri with a guessed category. Open {data.pending.length === 1 ? 'it' : 'each'} and tap Save to confirm.</span>
        </div>
      )}
      <div className="group-head">
        <h2 className="group-title">Recent Activity</h2>
        {data.rows.length > 0 && <button className="link-btn" onClick={onSeeAll}>See All</button>}
      </div>
      {data.rows.length === 0
        ? <p className="group-footer">Tap + to log your first expense.</p>
        : <TxList rows={data.rows} categories={data.categories} accounts={data.accounts} onEdit={onEdit} />}
    </section>
  )
}
