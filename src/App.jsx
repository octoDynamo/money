import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { supabase } from './lib/supabase'
import Login from './Login'
import Accounts from './Accounts'
import Transactions from './Transactions'
import TransactionSheet from './TransactionSheet'
import Insights from './Insights'
import TabBar from './TabBar'
import { greeting } from './lib/greeting'
import * as smart from './lib/smart'
import { loadExamples } from './lib/examples'
import { openDb, save } from './lib/db'
import { startSync, syncNow } from './lib/sync'
import { remote } from './lib/remote'
import { exportJson, importJson } from './lib/backup'
import SyncBadge from './SyncBadge'

export default function App() {
  const [session, setSession] = useState(undefined)
  const [version, setVersion] = useState(0)
  const [tab, setTab] = useState('home')
  const [paydayInput, setPaydayInput] = useState('')
  const [profileError, setProfileError] = useState(null)
  const sheet = useRef(null)
  const profile = useRef(null)
  const model = useSyncExternalStore(smart.subscribe, smart.getState)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => subscription.unsubscribe()
  }, [])

  const userId = session?.user.id
  const db = useMemo(() => (userId ? openDb(userId) : null), [userId])
  const settings = useLiveQuery(() => db?.settings.get(userId), [db, userId])
  const payday = settings?.deleted_at ? null : settings?.payday ?? null
  const [backupMsg, setBackupMsg] = useState(null)

  // Ask iOS to keep the local database even when storage is low; start syncing with Supabase.
  useEffect(() => {
    if (!db) return
    navigator.storage?.persist?.()
    return startSync(remote)
  }, [db])

  // Start the on-device model (if enabled) once signed in, and re-learn after every change.
  useEffect(() => {
    if (userId) smart.load()
  }, [userId])
  useEffect(() => {
    if (model.status === 'ready' && db) loadExamples().then(smart.index)
  }, [model.status, version, db])

  if (session === undefined) return null
  if (!session) return <Login />

  function openProfile() {
    setPaydayInput(payday ? String(payday) : '')
    setProfileError(null)
    setBackupMsg(null)
    profile.current.showModal()
  }

  async function savePayday(e) {
    e.preventDefault()
    const day = paydayInput.trim() === '' ? null : Number(paydayInput)
    if (day !== null && !(Number.isInteger(day) && day >= 1 && day <= 31)) {
      return setProfileError('Enter a day between 1 and 31.')
    }
    await save('settings', { user_id: userId, payday: day, deleted_at: null })
    profile.current.close()
  }

  const refresh = () => setVersion((v) => v + 1)
  const initial = session.user.email[0].toUpperCase()

  return (
    <main className="app">
      <header className="large-header">
        <div>
          <p className="eyebrow">{tab === 'home' ? greeting() : 'Your spending'} <SyncBadge onClick={() => syncNow(remote)} /></p>
          <h1>{tab === 'home' ? 'Flouss' : 'Insights'}</h1>
        </div>
        <button className="avatar" onClick={openProfile} aria-label="Profile and settings">{initial}</button>
      </header>

      {tab === 'home' ? (
        <>
          <Accounts />
          <Transactions onEdit={(tx) => sheet.current.open(tx)} />
        </>
      ) : (
        <Insights payday={payday} />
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
          <ul className="group">
            <li className="field">
              <label htmlFor="smart">Smart categories</label>
              <span className="field-status">{{ off: '', idle: 'Starting…', loading: `Downloading ${model.progress} %`, ready: 'On', error: 'Failed' }[model.status]}</span>
              <input id="smart" type="checkbox" role="switch" className="switch" checked={model.status !== 'off'}
                onChange={(e) => smart.setEnabled(e.target.checked)} />
            </li>
          </ul>
          <p className="group-footer">
            Guesses the category of words it has never seen, from your own history. Runs entirely on this phone —
            your text never leaves it. Downloads a ~{smart.smartModel.approxMB} MB language model once; use Wi-Fi.
            {model.status === 'error' && ` Error: ${model.error}`}
          </p>
          {profileError && <p className="error" role="alert">{profileError}</p>}
          <ul className="group">
            <li className="cell">
              <button type="button" className="cell-action" onClick={() => exportJson()}>Export Backup</button>
            </li>
            <li className="cell">
              <label className="cell-action file-action">
                Import Backup
                <input type="file" accept="application/json,.json" className="visually-hidden" onChange={async (e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (!file) return
                  try { setBackupMsg(`Imported ${await importJson(file)} items. They will sync automatically.`) } catch (err) { setBackupMsg(err.message) }
                }} />
              </label>
            </li>
          </ul>
          <p className="group-footer">Your data lives on this phone and syncs to your account when online. A backup file is an extra copy you keep yourself.{backupMsg && ` ${backupMsg}`}</p>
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
