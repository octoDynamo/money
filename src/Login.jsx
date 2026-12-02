import { useState } from 'react'
import { supabase } from './lib/supabase'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  async function signIn(e) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    setBusy(false)
    if (error) setError(error.message === 'Invalid login credentials' ? 'Email or password is incorrect.' : error.message)
  }

  return (
    <main className="login">
      <form onSubmit={signIn}>
        <div className="login-mark" aria-hidden="true">dh</div>
        <h1>Flouss</h1>
        <p className="login-sub">Sign in to see where your money goes.</p>
        <ul className="group">
          <li className="field">
            <label htmlFor="email" className="visually-hidden">Email</label>
            <input id="email" type="email" placeholder="Email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </li>
          <li className="field">
            <label htmlFor="password" className="visually-hidden">Password</label>
            <input id="password" type="password" placeholder="Password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </li>
        </ul>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="btn-filled" disabled={busy}>{busy ? 'Signing In…' : 'Sign In'}</button>
      </form>
    </main>
  )
}
