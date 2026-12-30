// The local-only app (Android APK and iPhone Home Screen app): same screens as the web app, but no
// account, no server and no sync. Data lives only on the phone, in an encrypted database whose key is
// held by the Android Keystore, or on iPhone by a non-extractable WebCrypto key.
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import Dexie from 'dexie'
import { useLiveQuery } from 'dexie-react-hooks'
import Accounts from '../Accounts'
import Transactions from '../Transactions'
import TransactionSheet from '../TransactionSheet'
import Insights from '../Insights'
import TabBar from '../TabBar'
import Toast from '../Toast'
import Projection from '../Projection'
import Activity from '../Activity'
import ManageAccounts from '../ManageAccounts'
import ManageCategories from '../ManageCategories'
import ManageRecurring from '../ManageRecurring'
import Goals from '../Goals'
import Advisor from '../Advisor'
import { greeting } from '../lib/greeting'
import * as smart from '../lib/smart'
import { loadExamples } from '../lib/examples'
import { getDb, openDb, save } from '../lib/db'
import { encryptionMiddleware } from '../lib/vault'
import { ChevronRight } from '../icons'
import { databaseKey, onQuickText, resetDatabaseKey } from './native'
import { startEngine } from './engine'
import { exportEncrypted, importEncrypted, passwordProblem, readBackup } from './secureBackup'
import QuickAddPage from './QuickAddPage'
import PrivacyPage from './PrivacyPage'
import InstallGuide from './InstallGuide'
import { needsInstall } from './install'
import { ANDROID, IPHONE } from '../lib/platform'

// Android only: scheduling needs native alarms (iPhone web apps can only be notified by a server).
// MODE is tested inline so the bundler drops the import (and its chunk) from the iPhone build.
const NotificationsPage = import.meta.env.MODE === 'android' ? lazy(() => import('./NotificationsPage')) : null

const USER = 'local'
const DB_NAME = 'flouss-local'
const MENU = [
  ['advisor', 'Advisor'], ['accounts', 'Accounts'], ['categories', 'Categories & Budgets'], ['recurring', 'Recurring'],
  ['goals', 'Savings Goals'], ['notifications', 'Notifications'], ['quick', ANDROID ? 'Quick Add & Sharing' : 'Quick Add'], ['privacy', 'Privacy & Security'],
].filter(([name]) => name !== 'notifications' || ANDROID)

const TEXT = IPHONE
  ? {
      keyLost: 'Your entries are encrypted with a key kept by this app on this iPhone, and that key no longer matches. You can erase this iPhone’s copy and restore your last backup.',
      smart: 'Guesses the category of words it has never seen, from your own history. The model is downloaded once (about 135 MB) and then runs entirely on this iPhone, offline.',
      data: 'Your data exists only on this iPhone, encrypted, and is never sent anywhere. Removing Flouss from the Home Screen erases it: export an encrypted backup regularly and keep it with its password somewhere safe.',
    }
  : {
      keyLost: 'Your entries are encrypted with a key kept by this phone’s secure hardware, and that key no longer matches. You can erase this phone’s copy and restore your last backup.',
      smart: 'Guesses the category of words it has never seen, from your own history. The model is built into the app and runs entirely on this phone.',
      data: 'Your data exists only on this phone, encrypted, and Flouss has no internet access. A backup is protected by its own password: keep both somewhere safe, it’s the only way back if this phone is lost or reset.',
    }

async function openVault() {
  const key = await databaseKey()
  const middleware = encryptionMiddleware(key, { hashKeys: ['keyword_rules'] })
  key.fill(0) // the working keys are derived; the master key isn't kept in memory
  const db = openDb(USER, { name: DB_NAME, middleware: [middleware] })
  await db.settings.get(USER) // opens the database and proves the key matches
  return db
}

export default function LocalApp() {
  const [db, setDb] = useState(null)
  const [fatal, setFatal] = useState(null)
  const [install, setInstall] = useState(needsInstall)
  useEffect(() => {
    if (!install) openVault().then(setDb, (err) => setFatal(err))
  }, [install])
  if (install) return <InstallGuide onContinue={() => setInstall(false)} />
  if (fatal) return <VaultError error={fatal} />
  if (!db) return null
  return <Home db={db} />
}

// The key no longer opens the data (e.g. Android's secure storage was reset). Nothing can recover
// it: start over, then import a backup.
function VaultError({ error }) {
  const [sure, setSure] = useState(false)
  async function erase() {
    getDb()?.close()
    await Dexie.delete(DB_NAME)
    await resetDatabaseKey()
    location.reload()
  }
  return (
    <main className="login">
      <div>
        <div className="login-mark" aria-hidden="true">dh</div>
        <h1>Can’t open your data</h1>
        <p className="login-sub">{error.message}</p>
        <p className="group-footer">{TEXT.keyLost}</p>
        {sure
          ? <button className="btn-filled destructive-fill" onClick={erase}>Erase Everything on This Phone</button>
          : <button className="btn-filled" onClick={() => setSure(true)}>Start Over…</button>}
      </div>
    </main>
  )
}

function Home({ db }) {
  const [version, setVersion] = useState(0)
  const [tab, setTab] = useState('home')
  const [page, setPage] = useState(null)
  const [paydayInput, setPaydayInput] = useState('')
  const [profileError, setProfileError] = useState(null)
  const [backupMsg, setBackupMsg] = useState(null)
  const [pw, setPw] = useState(null) // { mode: 'export' | 'import', parsed? }
  const sheet = useRef(null)
  const profile = useRef(null)
  const model = useSyncExternalStore(smart.subscribe, smart.getState)
  const settings = useLiveQuery(() => db.settings.get(USER), [db])
  const payday = settings?.deleted_at ? null : settings?.payday ?? null

  useEffect(() => {
    navigator.storage?.persist?.()
    return startEngine()
  }, [db])
  useEffect(() => { smart.load() }, [])
  useEffect(() => {
    if (model.status === 'ready') loadExamples().then(smart.index)
  }, [model.status, version])
  // The Quick Add shortcut, or text shared to Flouss from another app, opens Quick Add pre-filled.
  useEffect(() => {
    let off = () => {}
    let active = true
    onQuickText((text) => setTimeout(() => sheet.current?.open(null, text || null), 300)).then((f) => { if (active) off = f; else f() })
    return () => { active = false; off() }
  }, [])

  function openProfile() {
    setPaydayInput(payday ? String(payday) : '')
    setProfileError(null)
    setBackupMsg(null)
    profile.current.showModal()
  }
  async function savePayday(e) {
    e.preventDefault()
    const day = paydayInput.trim() === '' ? null : Number(paydayInput)
    if (day !== null && !(Number.isInteger(day) && day >= 1 && day <= 31)) return setProfileError('Enter a day between 1 and 31.')
    await save('settings', { user_id: USER, payday: day, low_balance_alert: settings?.low_balance_alert ?? null, deleted_at: null })
    profile.current.close()
  }
  async function pickBackup(file) {
    setBackupMsg(null)
    try {
      const r = await readBackup(file)
      if (r.needsPassword) setPw({ mode: 'import', parsed: r.parsed })
      else setBackupMsg(`Imported ${r.count} items. That file isn’t encrypted: delete it now, and keep an encrypted backup instead.`)
    } catch (err) { setBackupMsg(err.message) }
  }

  function go(name) {
    profile.current?.close()
    setPage(name)
    window.scrollTo(0, 0)
  }
  const back = () => { setPage(null); window.scrollTo(0, 0) }
  const refresh = () => setVersion((v) => v + 1)
  const edit = (tx) => sheet.current.open(tx)

  const pages = {
    activity: <Activity onBack={back} onEdit={edit} payday={payday} />,
    accounts: <ManageAccounts onBack={back} />,
    categories: <ManageCategories onBack={back} />,
    recurring: <ManageRecurring onBack={back} />,
    goals: <Goals onBack={back} />,
    notifications: NotificationsPage && <Suspense fallback={null}><NotificationsPage onBack={back} userId={USER} /></Suspense>,
    quick: <QuickAddPage onBack={back} onTry={() => sheet.current.open()} />,
    privacy: <PrivacyPage onBack={back} />,
    advisor: <Advisor onBack={back} onEdit={edit} />,
  }

  return (
    <main className="app">
      {page ? pages[page] : (
        <>
          <header className="large-header">
            <div>
              <p className="eyebrow">{tab === 'home' ? greeting() : 'Your spending'}</p>
              <h1>{tab === 'home' ? 'Flouss' : 'Insights'}</h1>
            </div>
            <button className="avatar" onClick={openProfile} aria-label="Settings">dh</button>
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
            <h2>Settings</h2>
            <button type="submit" className="nav-btn strong">Done</button>
          </header>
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
              <span className="field-status">{{ off: '', idle: 'Starting…', loading: model.progress > 0 && model.progress < 100 ? `Loading… ${model.progress} %` : 'Loading…', ready: 'On', error: 'Failed' }[model.status]}</span>
              <input id="smart" type="checkbox" role="switch" className="switch" checked={model.status !== 'off'} onChange={(e) => smart.setEnabled(e.target.checked)} />
            </li>
          </ul>
          <p className="group-footer">{TEXT.smart}{model.status === 'error' && ` Error: ${model.error}`}</p>

          <ul className="group">
            <li className="cell"><button type="button" className="cell-action" onClick={() => { setBackupMsg(null); setPw({ mode: 'export' }) }}>Export Encrypted Backup</button></li>
            <li className="cell">
              <label className="cell-action file-action">
                Import Backup
                <input type="file" accept={IPHONE ? undefined /* iOS greys out unknown extensions like .flouss */ : '.flouss,.json,application/json,application/octet-stream'} className="visually-hidden" onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) pickBackup(file)
                }} />
              </label>
            </li>
          </ul>
          <p className="group-footer">{TEXT.data}{backupMsg && ` ${backupMsg}`}</p>
        </form>
      </dialog>

      {pw && <PasswordSheet request={pw} onClose={() => setPw(null)} onDone={(msg) => { setPw(null); setBackupMsg(msg) }} />}
    </main>
  )
}

function PasswordSheet({ request, onClose, onDone }) {
  const ref = useRef(null)
  const [pw, setPw] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const exporting = request.mode === 'export'

  // Mounted only while open, so its fields always start empty.
  useEffect(() => { ref.current.showModal() }, [])

  async function submit(e) {
    e.preventDefault()
    const problem = exporting ? passwordProblem(pw, again) : pw ? null : 'Enter the backup’s password.'
    if (problem) return setError(problem)
    setBusy(true); setError(null)
    try {
      if (exporting) {
        const saved = await exportEncrypted(pw)
        onDone(saved ? 'Encrypted backup saved.' : 'Backup cancelled.')
      } else {
        onDone(`Imported ${await importEncrypted(request.parsed, pw)} items.`)
      }
    } catch (err) {
      setError(err.message)
      setBusy(false)
    } finally {
      setPw(''); setAgain('')
    }
  }

  return (
    <dialog ref={ref} className="sheet" onClose={onClose} onClick={(e) => e.target === ref.current && !busy && ref.current.close()}>
      <form onSubmit={submit}>
        <header className="sheet-nav">
          <button type="button" className="nav-btn" disabled={busy} onClick={() => ref.current.close()}>Cancel</button>
          <h2>{exporting ? 'Encrypt Backup' : 'Open Backup'}</h2>
          <button type="submit" className="nav-btn strong" disabled={busy}>{busy ? '…' : exporting ? 'Save' : 'Import'}</button>
        </header>
        <ul className="group">
          <li className="field">
            <label htmlFor="bk-pw">Password</label>
            <input id="bk-pw" type="password" autoComplete={exporting ? 'new-password' : 'current-password'} value={pw} onChange={(e) => setPw(e.target.value)} />
          </li>
          {exporting && (
            <li className="field">
              <label htmlFor="bk-pw2">Again</label>
              <input id="bk-pw2" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
            </li>
          )}
        </ul>
        <p className="group-footer">{exporting
          ? 'At least 10 characters. Nobody can open the file without it — not even you, if you forget it.'
          : 'The password you chose when you exported this backup. Its entries are merged into this phone.'}</p>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </dialog>
  )
}
