import { useImperativeHandle, useRef, useState } from 'react'
import Sheet from './Sheet'
import { getDb, live, save } from './lib/db'
import { toCentimes } from './lib/money'
import { undoable } from './lib/undo'

import { ACCOUNT_TYPES } from './lib/accountTypes'
const centsToInput = (c) => (c ? (c / 100).toFixed(2).replace('.', ',').replace(',00', '') : '')

// Add or edit an account. Parent: ref.current.open(account?)
export default function AccountSheet({ ref, onSaved }) {
  const sheet = useRef(null)
  const [account, setAccount] = useState(null)
  const [name, setName] = useState('')
  const [type, setType] = useState('bank')
  const [opening, setOpening] = useState('')
  const [archived, setArchived] = useState(false)
  const [error, setError] = useState(null)

  useImperativeHandle(ref, () => ({ open: (a) => sheet.current.open(a) }))

  function onOpen(a = null) {
    setAccount(a)
    setName(a?.name ?? '')
    setType(a?.type ?? 'bank')
    setOpening(centsToInput(a?.opening_balance))
    setArchived(!!a?.archived)
    setError(null)
  }

  async function submit() {
    const clean = name.trim()
    const cents = opening.trim() === '' ? 0 : toCentimes(opening)
    if (!clean) return setError('Give the account a name.')
    if (cents === null) return setError('Enter an amount like 1500 or 1500,50.')
    const taken = live(await getDb().accounts.toArray()).some((a) => a.id !== account?.id && a.name.toLowerCase() === clean.toLowerCase())
    if (taken) return setError(`You already have an account named “${clean}”.`)
    const saved = await save('accounts', { ...(account ? { id: account.id } : {}), name: clean, type, opening_balance: cents, archived })
    sheet.current.close()
    onSaved?.(saved)
  }

  async function remove() {
    const used = live(await getDb().transactions.toArray()).some((t) => t.account_id === account.id || t.to_account_id === account.id)
    if (used) return setError('This account has transactions. Archive it instead — it disappears from lists but its history stays correct.')
    await undoable(`“${account.name}” deleted`, async (remember) => {
      await remember('accounts', account.id)
      await save('accounts', { id: account.id, deleted_at: new Date().toISOString() })
    })
    sheet.current.close()
  }

  return (
    <Sheet ref={sheet} title={account ? 'Edit Account' : 'New Account'} submitLabel={account ? 'Save' : 'Add'} onOpen={onOpen} onSubmit={submit}>
      <ul className="group">
        <li className="field">
          <label htmlFor="acc-name">Name</label>
          <input id="acc-name" placeholder="CIH, Cash, Épargne" value={name} onChange={(e) => setName(e.target.value)} required />
        </li>
        <li className="field">
          <label htmlFor="acc-opening">{account ? 'Starting balance' : 'Balance today'}</label>
          <input id="acc-opening" inputMode="decimal" placeholder="0,00 MAD" value={opening} onChange={(e) => setOpening(e.target.value)} />
        </li>
      </ul>
      {account && <p className="group-footer">The starting balance is what the account held before your first transaction here.</p>}
      <fieldset className="segmented">
        <legend className="visually-hidden">Type</legend>
        {Object.entries(ACCOUNT_TYPES).map(([value, label]) => (
          <label key={value}>
            <input type="radio" name="acc-type" value={value} checked={type === value} onChange={() => setType(value)} />
            {label}
          </label>
        ))}
      </fieldset>
      {account && (
        <>
          <ul className="group">
            <li className="field">
              <label htmlFor="acc-archived">Archived</label>
              <input id="acc-archived" type="checkbox" role="switch" className="switch" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
            </li>
          </ul>
          <p className="group-footer">Archived accounts are hidden from Home, totals and pickers. Their past transactions stay.</p>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {account && (
        <ul className="group">
          <li className="cell"><button type="button" className="cell-action destructive" onClick={remove}>Delete Account</button></li>
        </ul>
      )}
    </Sheet>
  )
}
