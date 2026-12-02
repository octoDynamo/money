import { useRef } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Page from './Page'
import AccountSheet from './AccountSheet'
import { ACCOUNT_TYPES } from './lib/accountTypes'
import { getDb } from './lib/db'
import { balances } from './lib/ledger'
import { formatDh } from './lib/money'
import { ChevronRight } from './icons'

export default function ManageAccounts({ onBack }) {
  const db = getDb()
  const sheet = useRef(null)
  const accounts = useLiveQuery(async () => balances(await db.accounts.toArray(), await db.transactions.toArray(), { includeArchived: true }), [db])

  return (
    <Page title="Accounts" onBack={onBack} action={<button className="nav-btn strong" onClick={() => sheet.current.open()}>Add</button>}>
      <ul className="group">
        {(accounts ?? []).map((a) => (
          <li key={a.id} className="cell">
            <button className="cell-button" onClick={() => sheet.current.open(a)}>
              <span className="cell-text">{a.name}<small>{ACCOUNT_TYPES[a.type]}{a.archived ? ' · Archived' : ''}</small></span>
              <span />
              <span className={`cell-value${a.balance < 0 ? ' negative' : ''}`}>{formatDh(a.balance)}<ChevronRight size={16} className="disclosure" /></span>
            </button>
          </li>
        ))}
      </ul>
      {accounts?.length === 0 && <p className="group-footer">No accounts yet. Tap Add to create one.</p>}
      <AccountSheet ref={sheet} />
    </Page>
  )
}
