import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import Login from './Login'
import Accounts from './Accounts'

export default function App() {
  const [session, setSession] = useState(undefined)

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
        <span className="brand">Flouss</span>
        <button className="btn-ghost small" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </header>
      <Accounts />
    </main>
  )
}
