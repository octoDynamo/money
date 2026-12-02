import { useEffect, useRef, useState } from 'react'
import { supabase } from './lib/supabase'
import { formatDh, splitDh, toCentimes } from './lib/money'
import { useCountUp } from './lib/useCountUp'

const TYPE_LABEL = { bank: 'Bank', cash: 'Cash', savings: 'Savings' }

function fetchAccounts() {
  return supabase
    .from('account_balances')
    .select('id, name, type, balance')
    .eq('archived', false)
    .order('name')
}

function BalanceCard({ accounts }) {
  const total = accounts.reduce((sum, a) => sum + a.balance, 0)
  const shown = useCountUp(total)
  const { whole, cents } = splitDh(shown)
  const positive = accounts.filter((a) => a.balance > 0)
  const base = positive.reduce((sum, a) => sum + a.balance, 0)

  return (
    <section className="card" aria-label="Total balance">
      <div className="card-top">
        <span className="card-label">Total balance</span>
        <span className="chip" aria-hidden="true" />
      </div>
      <p className="card-amount">
        {whole}<span className="card-cents">{cents}</span>
        <span className="card-currency">MAD</span>
      </p>
      {base > 0 && (
        <div className="split" role="img"
          aria-label={positive.map((a) => `${a.name} ${formatDh(a.balance)}`).join(', ')}>
          {positive.map((a, i) => (
            <span key={a.id} className={`split-part tone-${accounts.indexOf(a) % 5}`}
              style={{ '--share': a.balance / base, '--delay': `${300 + i * 90}ms` }} />
          ))}
        </div>
      )}
      <p className="card-foot">{accounts.length} {accounts.length === 1 ? 'account' : 'accounts'}</p>
    </section>
  )
}

export default function Accounts({ refreshKey }) {
  const [accounts, setAccounts] = useState(null)
  const [name, setName] = useState('')
  const [type, setType] = useState('bank')
  const [opening, setOpening] = useState('')
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [freshId, setFreshId] = useState(null)
  const sheet = useRef(null)

  function apply({ data, error }) {
    if (error) setError(error.message)
    else setAccounts(data)
  }

  useEffect(() => {
    let active = true
    fetchAccounts().then((result) => {
      if (active) apply(result)
    })
    return () => {
      active = false
    }
  }, [refreshKey])

  async function addAccount(e) {
    e.preventDefault()
    const openingBalance = opening.trim() === '' ? 0 : toCentimes(opening)
    if (openingBalance === null) return setError('Enter an amount like 1500 or 1500,50.')
    setError(null)
    setSaving(true)
    const { data, error } = await supabase
      .from('accounts')
      .insert({ name: name.trim(), type, opening_balance: openingBalance })
      .select('id')
      .single()
    setSaving(false)
    if (error) {
      return setError(error.code === '23505' ? `You already have an account named “${name.trim()}”.` : error.message)
    }
    setName('')
    setOpening('')
    sheet.current.close()
    setFreshId(data.id)
    apply(await fetchAccounts())
  }

  if (accounts === null) return <div className="card card-skeleton" aria-label="Loading" />

  return (
    <>
      <BalanceCard accounts={accounts} />

      <section className="accounts">
        <div className="section-head">
          <h2>Accounts</h2>
        </div>
        <div className="tiles">
          {accounts.map((a, i) => (
            <article key={a.id} className={`tile${a.id === freshId ? ' fresh' : ''}`}>
              <span className={`tile-dot tone-${i % 5}`} aria-hidden="true" />
              <span className="tile-name">{a.name}</span>
              <span className="tile-type">{TYPE_LABEL[a.type]}</span>
              <span className={`tile-balance${a.balance < 0 ? ' negative' : ''}`}>{formatDh(a.balance)}</span>
            </article>
          ))}
          <button className="tile tile-add" onClick={() => sheet.current.showModal()}>
            <span className="tile-plus" aria-hidden="true">+</span>
            Add account
          </button>
        </div>
        {accounts.length === 0 && (
          <p className="empty">Add the accounts you use — your bank card, the cash in your wallet — with what each holds today.</p>
        )}
      </section>

      <dialog ref={sheet} className="sheet" onClick={(e) => e.target === sheet.current && sheet.current.close()}>
        <form onSubmit={addAccount}>
          <h2>New account</h2>
          <label>Name
            <input placeholder="CIH, Cash, Épargne…" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
          </label>
          <fieldset className="segmented three">
            <legend className="visually-hidden">Type</legend>
            {Object.entries(TYPE_LABEL).map(([value, label]) => (
              <label key={value}>
                <input type="radio" name="type" value={value} checked={type === value} onChange={() => setType(value)} />
                {label}
              </label>
            ))}
          </fieldset>
          <label>Balance today
            <span className="input-suffix">
              <input inputMode="decimal" placeholder="0,00" value={opening} onChange={(e) => setOpening(e.target.value)} />
              <span>MAD</span>
            </span>
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="sheet-actions">
            <button type="button" className="btn-ghost" onClick={() => sheet.current.close()}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Add account'}</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
