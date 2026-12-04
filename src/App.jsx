import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { supabase } from './lib/supabase'
import Login from './Login'
import Accounts from './Accounts'
import Transactions from './Transactions'
import TransactionSheet from './TransactionSheet'
import Insights from './Insights'
import TabBar from './TabBar'
import SyncBadge from './SyncBadge'
import Toast from './Toast'
import Projection from './Projection'
import Activity from './Activity'
import ManageAccounts from './ManageAccounts'
import ManageCategories from './ManageCategories'
import ManageRecurring from './ManageRecurring'
import Goals from './Goals'
import Notifications from './Notifications'
import Siri from './Siri'
import Advisor from './Advisor'
import { greeting } from './lib/greeting'
import * as smart from './lib/smart'
import { loadExamples } from './lib/examples'
import { openDb, save } from './lib/db'
import * as sync from './lib/sync'
import { startSync, syncNow } from './lib/sync'
import { remote } from './lib/remote'
import { exportJson, importJson } from './lib/backup'
import { postRecurring } from './lib/autopost'
import { ChevronRight } from './icons'

const MENU = [
  ['advisor', 'Advisor'], ['accounts', 'Accounts'], ['categories', 'Categories & Budgets'], ['recurring', 'Recurring'],
  ['goals', 'Savings Goals'], ['notifications', 'Notifications'], ['siri', 'Siri Shortcut'],
]

export default function App() {
  const [session, setSession] = useState(undefined)
  const [version, setVersion] = useState(0)
  const [tab, setTab] = useState('home')
  const [page, setPage] = useState(null)
  const [paydayInput, setPaydayInput] = useState('')
  const [profileError, setProfileError] = useState(null)
  const [backupMsg, setBackupMsg] = useState(null)
  const sheet = useRef(null)
  const profile = useRef(null)
  const model = useSyncExternalStore(smart.subscribe, smart.getState)
  const lastSync = useSyncExternalStore(sync.subscribe, () => sync.getState().lastSync)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => subscription.unsubscribe()
  }, [])

  const userId = session?.user.id
  const db = useMemo(() => (userId ? openDb(userId) : null), [userId])
  const settings = useLiveQuery(() => db?.settings.get(userId), [db, userId])
  const payday = settings?.deleted_at ? null : settings?.payday ?? null

  // Keep the local database, sync with Supabase, and post recurring items that are due
  // (on open and whenever the app comes back to the foreground, e.g. the morning after).
  useEffect(() => {
    if (!db) return
    navigator.storage?.persist?.()
    const stop = startSync(remote)
    postRecurring()
    const onVisible = () => document.visibilityState === 'visible' && postRecurring()
    document.addEventListener('visibilitychange', onVisible)
    return () => { stop(); document.removeEventListener('visibilitychange', onVisible) }
  }, [db])

  // After each completed sync too: on a fresh device the recurring list only exists once it's downloaded.
  useEffect(() => {
    if (db && lastSync) postRecurring()
  }, [db, lastSync])

  useEffect(() => {
    if (userId) smart.load()
  }, [userId])
  useEffect(() => {
    if (model.status === 'ready' && db) loadExamples().then(smart.index)
  }, [model.status, version, db])

  // Siri/Shortcut-style deep link: /?quick=taxi%2035 opens Quick Add pre-filled.
  useEffect(() => {
    if (!db) return
    const quick = new URLSearchParams(location.search).get('quick')
    if (quick !== null) {
      history.replaceState(null, '', location.pathname)
      setTimeout(() => sheet.current?.open(null, quick), 300)
    }
  }, [db])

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

  function go(name) {
    profile.current?.close()
    setPage(name)
    window.scrollTo(0, 0)
  }
  const back = () => { setPage(null); window.scrollTo(0, 0) }
  const refresh = () => setVersion((v) => v + 1)
  const edit = (tx) => sheet.current.open(tx)
  const initial = session.user.email[0].toUpperCase()

  const pages = {
    activity: <Activity onBack={back} onEdit={edit} payday={payday} />,
    accounts: <ManageAccounts onBack={back} />,
    categories: <ManageCategories onBack={back} />,
    recurring: <ManageRecurring onBack={back} />,
    goals: <Goals onBack={back} />,
    notifications: <Notifications onBack={back} userId={userId} />,
    siri: <Siri onBack={back} userId={userId} />,
    advisor: <Advisor onBack={back} onEdit={edit} />,
  }

  return (
    <main className="app">
      {page ? pages[page] : (
        <>
          <header className="large-header">
            <div>
              <p className="eyebrow">{tab === 'home' ? greeting() : 'Your spending'} <SyncBadge onClick={() => syncNow(remote)} /></p>
              <h1>{tab === 'home' ? 'Flouss' : 'Insights'}</h1>
            </div>
            <button className="avatar" onClick={openProfile} aria-label="Profile and settings">{initial}</button>
          </header>

          {tab === 'home' ? (
            <>
              <Accounts onManage={() => go('accounts')}>
                <Projection payday={payday} alertLevel={settings?.low_balance_alert ?? null} />
              </Accounts>
              <Transactions onEdit={edit} onSeeAll={() => go('activity')} />
            </>
          ) : (
            <Insights payday={payday} onEditBudgets={() => go('categories')} onAdvisor={() => go('advisor')} />
          )}
        </>
      )}

      <TabBar tab={page ? null : tab} onTab={(t) => { setPage(null); setTab(t) }} onAdd={() => sheet.current.open()} />
      <TransactionSheet ref={sheet} onSaved={refresh} />
      <Toast />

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
            {MENU.map(([name, label]) => (
              <li key={name} className="cell">
                <button type="button" className="cell-button menu-row" onClick={() => go(name)}>
                  <span className="cell-text">{label}</span><span /><span className="cell-value"><ChevronRight size={16} className="disclosure" /></span>
                </button>
              </li>
            ))}
          </ul>

          <ul className="group">
            <li className="field">
              <label htmlFor="smart">Smart categories</label>
              <span className="field-status">{{ off: '', idle: 'Starting…', loading: `Downloading ${model.progress} %`, ready: 'On', error: 'Failed' }[model.status]}</span>
              <input id="smart" type="checkbox" role="switch" className="switch" checked={model.status !== 'off'}
                onChange={(e) => smart.setEnabled(e.target.checked)} />
            </li>
          </ul>
          <p className="group-footer">
            Guesses the category of words it has never seen, from your own history, entirely on this phone.
            Downloads a ~{smart.smartModel.approxMB} MB model once; use Wi-Fi.{model.status === 'error' && ` Error: ${model.error}`}
          </p>

          <ul className="group">
            <li className="cell"><button type="button" className="cell-action" onClick={() => exportJson()}>Export Backup</button></li>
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
            <li className="cell"><button type="button" className="cell-action destructive" onClick={() => supabase.auth.signOut()}>Sign Out</button></li>
          </ul>
        </form>
      </dialog>
    </main>
  )
}
