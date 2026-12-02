import { useEffect, useState } from 'react'
import Page from './Page'
import { supabase } from './lib/supabase'

const ENDPOINT = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/quick-add`

async function sha256(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// A random personal key; only its hash is stored, so it's shown exactly once.
function newKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return 'flk_' + btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export default function Siri({ onBack, userId }) {
  const [existing, setExisting] = useState(null)
  const [key, setKey] = useState(null)
  const [msg, setMsg] = useState(null)

  useEffect(() => {
    let active = true
    supabase.from('shortcut_keys').select('created_at, last_used_at').maybeSingle()
      .then(({ data }) => active && setExisting(data ?? false))
    return () => { active = false }
  }, [])

  async function create() {
    setMsg(null)
    const k = newKey()
    await supabase.from('shortcut_keys').delete().eq('user_id', userId) // one key at a time: the old one stops working
    const { error } = await supabase.from('shortcut_keys').insert({ key_hash: await sha256(k) })
    if (error) return setMsg(error.message)
    setKey(k)
    setExisting({ created_at: new Date().toISOString(), last_used_at: null })
  }
  async function revoke() {
    await supabase.from('shortcut_keys').delete().eq('user_id', userId)
    setKey(null); setExisting(false); setMsg('Key revoked. The Shortcut won’t work until you create a new one.')
  }
  const copy = async (text, what) => { await navigator.clipboard.writeText(text); setMsg(`${what} copied.`) }

  return (
    <Page title="Siri Shortcut" onBack={onBack}>
      <p className="lead">Say “Hey Siri, Flouss” and dictate: “taxi 35 cash, café 12”. It’s added even when the app is closed; anything unsure waits for your review.</p>

      <h2 className="group-title">1. Your personal key</h2>
      <ul className="group">
        {key ? (
          <li className="cell"><button className="cell-action" onClick={() => copy(key, 'Key')}>Copy Key</button></li>
        ) : (
          <li className="cell"><button className="cell-action" onClick={create}>{existing ? 'Replace Key' : 'Create Key'}</button></li>
        )}
        {existing && <li className="cell"><button className="cell-action destructive" onClick={revoke}>Revoke Key</button></li>}
      </ul>
      <p className="group-footer">
        {key ? <><code className="key">{key}</code><br />Copy it now — for your security it can’t be shown again. </> : null}
        {existing === null ? 'Checking…' : existing ? `Created ${new Date(existing.created_at).toLocaleDateString('fr-FR')}${existing.last_used_at ? `, last used ${new Date(existing.last_used_at).toLocaleString('fr-FR')}` : ', not used yet'}.` : 'No key yet.'}
        {' '}Anyone with this key can add entries to your account (nothing else). Revoke it if it leaks.
      </p>

      <h2 className="group-title">2. Create the Shortcut</h2>
      <ol className="steps">
        <li>Open <b>Shortcuts</b> → <b>+</b>. Name it <b>Flouss</b>.</li>
        <li>Add <b>Dictate Text</b> (language: French or your choice).</li>
        <li>Add <b>Get Contents of URL</b>: URL <button className="link-btn" onClick={() => copy(ENDPOINT, 'URL')}>copy URL</button>, Method <b>POST</b>,
          Headers: <b>x-flouss-key</b> = your key, Request Body <b>JSON</b>: <b>text</b> = <i>Dictated Text</i>.</li>
        <li>Add <b>Speak Text</b> (or Show Result) with <i>Contents of URL</i>, so Siri reads back what was added.</li>
        <li>Say “Hey Siri, Flouss”.</li>
      </ol>
      {msg && <p className="group-footer">{msg}</p>}
    </Page>
  )
}
