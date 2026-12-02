import { useEffect, useRef, useState } from 'react'
import { supabase } from './lib/supabase'
import Login from './Login'
import Accounts from './Accounts'
import Transactions from './Transactions'
import TransactionSheet from './TransactionSheet'
import Insights from './Insights'
import TabBar from './TabBar'
import { greeting } from './lib/greeting'

export default function App() {
  const [session, setSession] = useState(undefined)
  const [version, setVersion] = useState(0)
  const [tab, setTab] = useState('home')
  const [payday, setPayday] = useState(null)
  const [paydayInput, setPaydayInput] = useState('')
  const [profileError, setProfileError] = useState(null)
  const sheet = useRef(null)
  const profile = useRef(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => subscription.unsubscribe()
  }, [])

  const userId = session?.user.id
  useEffect(() => {
    if (!userId) return
    let active = true
    supabase.from('settings').select('payday').maybeSingle().then(({ data }) => {
      if (active) setPayday(data?.payday ?? null)
    })
    return () => {
      active = false
    }
  }, [userId])

  if (session === undefined) return null
  if (!session) return <Login />

  function openProfile() {
    setPaydayInput(payday ? String(payday) : '')
    setProfileError(null)
    profile.current.showModal()
  }

  async function savePayday(e) {
    e.preventDefault()
    const day = paydayInput.trim() === '' ? null : Number(paydayInput)
    if (day !== null && !(Number.isInteger(day) && day >= 1 && day <= 31)) {
      return setProfileError('Enter a day between 1 and 31.')
    }
    const { error } = await supabase.from('settings').upsert({ user_id: userId, payday: day }, { onConflict: 'user_id' })
    if (error) return setProfileError(error.message)
    setPayday(day)
    profile.current.close()
  }

  const refresh = () => setVersion((v) => v + 1)
  const initial = session.user.email[0].toUpperCase()

  return (
    <main className="app">
      <header className="large-header">
        <div>
          <p className="eyebrow">{tab === 'home' ? greeting() : 'Your spending'}</p>
          <h1>{tab === 'home' ? 'Flouss' : 'Insights'}</h1>
        </div>
        <button className="avatar" onClick={openProfile} aria-label="Profile and settings">{initial}</button>
      </header>

      {tab === 'home' ? (
        <>
          <Accounts refreshKey={version} />
          <Transactions refreshKey={version} onEdit={(tx) => sheet.current.open(tx)} />
        </>
      ) : (
        <Insights refreshKey={version} payday={payday} />
      )}

      <TabBar tab={tab} onTab={setTab} onAdd={() => sheet.current.open()} />
      <TransactionSheet ref={sheet} onSaved={refresh} />

      <dialog ref={profile} className="sheet" onClick={(e) => e.target === profile.current && profile.current.close()}>
        <form onSubmit={savePayday}>
          <header className="sheet-nav">
            <button type="button" className="nav-btn" onClick={() => profile.current.close()}>Cancel</button>
            <h2>Profile</h2>
            <button type="submit" className="nav-btn strong">Done</button>
          </header>
          <div className="profile">
            <span className="avatar large" aria-hidden="true">{initial}</span>
            <p>{session.user.email}</p>
          </div>
          <ul className="group">
            <li className="field">
              <label htmlFor="payday">Payday</label>
              <input id="payday" inputMode="numeric" placeholder="1–31" value={paydayInput} onChange={(e) => setPaydayInput(e.target.value)} />
            </li>
          </ul>
          <p className="group-footer">Each budget cycle starts on this day of the month. Leave empty to use calendar months.</p>
          {profileError && <p className="error" role="alert">{profileError}</p>}
          <ul className="group">
            <li className="cell">
              <button type="button" className="cell-action destructive" onClick={() => supabase.auth.signOut()}>Sign Out</button>
            </li>
          </ul>
        </form>
      </dialog>
    </main>
  )
}
