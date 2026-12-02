import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDb } from './lib/db'
import { balances } from './lib/ledger'
import { formatDh, splitDh } from './lib/money'
import { useCountUp } from './lib/useCountUp'
import AccountSheet from './AccountSheet'
import { ACCOUNT_TYPES } from './lib/accountTypes'
import { BankIcon, CashIcon, SavingsIcon } from './icons'

const ICONS = { bank: BankIcon, cash: CashIcon, savings: SavingsIcon }

function BalanceCard({ accounts }) {
  const total = accounts.reduce((sum, a) => sum + a.balance, 0)
  const { whole, cents } = splitDh(useCountUp(total))
  const positive = accounts.filter((a) => a.balance > 0)
  const base = positive.reduce((sum, a) => sum + a.balance, 0)

  return (
    <section className="balance" aria-label="Total balance">
      <p className="balance-label">Total balance</p>
      <p className="balance-amount">{whole}<span>{cents} MAD</span></p>
      {base > 0 && (
        <div className="split" role="img"
          aria-label={positive.map((a) => `${a.name} ${formatDh(a.balance)}`).join(', ')}>
          {positive.map((a, i) => (
            <span key={a.id} className={`split-part tone-${accounts.indexOf(a) % 5}`}
              style={{ '--share': a.balance / base, '--delay': `${150 + i * 80}ms` }} />
          ))}
        </div>
      )}
    </section>
  )
}

export default function Accounts({ onManage, children }) {
  const db = getDb()
  const accounts = useLiveQuery(async () => balances(await db.accounts.toArray(), await db.transactions.toArray()), [db])
  const [freshId, setFreshId] = useState(null)
  const sheet = useRef(null)

  if (!accounts) return <div className="balance skeleton" aria-label="Loading" />

  return (
    <>
      <BalanceCard accounts={accounts} />
      {children}
      <section className="group-section">
        <div className="group-head">
          <h2 className="group-title">Accounts</h2>
          <button className="link-btn" onClick={onManage}>Edit</button>
        </div>
        <ul className="group">
          {accounts.map((a, i) => {
            const Icon = ICONS[a.type]
            return (
              <li key={a.id} className={`cell${a.id === freshId ? ' fresh' : ''}`}>
                <button className="cell-button" onClick={() => sheet.current.open(a)}>
                  <span className={`squircle tone-${i % 5}`}><Icon size={18} /></span>
                  <span className="cell-text">{a.name}<small>{ACCOUNT_TYPES[a.type]}</small></span>
                  <span className={`cell-value${a.balance < 0 ? ' negative' : ''}`}>{formatDh(a.balance)}</span>
                </button>
              </li>
            )
          })}
          <li className="cell">
            <button className="cell-action" onClick={() => sheet.current.open()}>Add Account</button>
          </li>
        </ul>
        {accounts.length === 0 && (
          <p className="group-footer">Add the accounts you use — your bank card, the cash in your wallet — with what each holds today.</p>
        )}
      </section>
      <AccountSheet ref={sheet} onSaved={(a) => setFreshId(a.id)} />
    </>
  )
}
