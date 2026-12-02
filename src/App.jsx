import { useEffect, useRef, useState } from 'react'
import { supabase } from './lib/supabase'
import Login from './Login'
import Accounts from './Accounts'
import Transactions from './Transactions'
import TransactionSheet from './TransactionSheet'
import { greeting } from './lib/greeting'

export default function App() {
  const [session, setSession] = useState(undefined)
  const [version, setVersion] = useState(0)
  const sheet = useRef(null)
  const profile = useRef(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => subscription.unsubscribe()
  }, [])

  if (session === undefined) return null
  if (!session) return <Login />

  return (
    <main className="app">
      <header className="topbar">
        <div>
          <p className="hello">{greeting()}</p>
          <span className="brand">Flouss</span>
        </div>
        <button className="avatar-btn" onClick={() => profile.current.showModal()} aria-label="Profile">
          {session.user.email[0].toUpperCase()}
        </button>
      </header>
      <dialog ref={profile} className="sheet" onClick={(e) => e.target === profile.current && profile.current.close()}>
        <div className="profile">
          <span className="avatar-btn large" aria-hidden="true">{session.user.email[0].toUpperCase()}</span>
          <p>{session.user.email}</p>
          <button className="btn-secondary" onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </dialog>
      <Accounts refreshKey={version} />
      <Transactions refreshKey={version} onEdit={(tx) => sheet.current.open(tx)} />
      <TransactionSheet ref={sheet} onSaved={() => setVersion((v) => v + 1)} />
    </main>
  )
}
