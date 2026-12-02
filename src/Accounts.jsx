import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDb, live, save } from './lib/db'
import { balances } from './lib/ledger'
import { formatDh, splitDh, toCentimes } from './lib/money'
import { useCountUp } from './lib/useCountUp'
import { BankIcon, CashIcon, SavingsIcon } from './icons'

const TYPES = {
  bank: { label: 'Bank', Icon: BankIcon },
  cash: { label: 'Cash', Icon: CashIcon },
  savings: { label: 'Savings', Icon: SavingsIcon },
}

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

export default function Accounts() {
  const db = getDb()
  const accounts = useLiveQuery(async () => balances(await db.accounts.toArray(), await db.transactions.toArray()), [db])
  const [name, setName] = useState('')
  const [type, setType] = useState('bank')
  const [opening, setOpening] = useState('')
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [freshId, setFreshId] = useState(null)
  const sheet = useRef(null)

  async function addAccount(e) {
    e.preventDefault()
    const openingBalance = opening.trim() === '' ? 0 : toCentimes(opening)
    if (openingBalance === null) return setError('Enter an amount like 1500 or 1500,50.')
    const clean = name.trim()
    const existing = live(await db.accounts.toArray()).some((a) => a.name.toLowerCase() === clean.toLowerCase())
    if (existing) return setError(`You already have an account named “${clean}”.`)
    setError(null)
    setSaving(true)
    const saved = await save('accounts', { name: clean, type, opening_balance: openingBalance, archived: false })
    setSaving(false)
    setName('')
    setOpening('')
    sheet.current.close()
    setFreshId(saved.id)
  }

  if (!accounts) return <div className="balance skeleton" aria-label="Loading" />

  return (
    <>
      <BalanceCard accounts={accounts} />

      <section className="group-section">
        <h2 className="group-title">Accounts</h2>
        <ul className="group">
          {accounts.map((a, i) => {
            const { label, Icon } = TYPES[a.type]
            return (
              <li key={a.id} className={`cell${a.id === freshId ? ' fresh' : ''}`}>
                <span className={`squircle tone-${i % 5}`}><Icon size={18} /></span>
                <span className="cell-text">{a.name}<small>{label}</small></span>
                <span className={`cell-value${a.balance < 0 ? ' negative' : ''}`}>{formatDh(a.balance)}</span>
              </li>
            )
          })}
          <li className="cell">
            <button className="cell-action" onClick={() => { setError(null); sheet.current.showModal() }}>Add Account</button>
          </li>
        </ul>
        {accounts.length === 0 && (
          <p className="group-footer">Add the accounts you use — your bank card, the cash in your wallet — with what each holds today.</p>
        )}
      </section>

      <dialog ref={sheet} className="sheet" onClick={(e) => e.target === sheet.current && sheet.current.close()}>
        <form onSubmit={addAccount}>
          <header className="sheet-nav">
            <button type="button" className="nav-btn" onClick={() => sheet.current.close()}>Cancel</button>
            <h2>New Account</h2>
            <button type="submit" className="nav-btn strong" disabled={saving}>Add</button>
          </header>
          <ul className="group">
            <li className="field">
              <label htmlFor="acc-name">Name</label>
              <input id="acc-name" placeholder="CIH, Cash, Épargne" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
            </li>
            <li className="field">
              <label htmlFor="acc-balance">Balance today</label>
              <input id="acc-balance" inputMode="decimal" placeholder="0,00 MAD" value={opening} onChange={(e) => setOpening(e.target.value)} />
            </li>
          </ul>
          <fieldset className="segmented">
            <legend className="visually-hidden">Type</legend>
            {Object.entries(TYPES).map(([value, { label }]) => (
              <label key={value}>
                <input type="radio" name="type" value={value} checked={type === value} onChange={() => setType(value)} />
                {label}
              </label>
            ))}
          </fieldset>
          {error && <p className="error" role="alert">{error}</p>}
        </form>
      </dialog>
    </>
  )
}
