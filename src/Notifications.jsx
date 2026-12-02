import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Page from './Page'
import { getDb, save } from './lib/db'
import { currentSubscription, disablePush, enablePush, pushSupport, sendTest } from './lib/push'
import { toCentimes } from './lib/money'

const centsToInput = (c) => (c ? (c / 100).toFixed(2).replace('.', ',').replace(',00', '') : '')

export default function Notifications({ onBack, userId }) {
  const db = getDb()
  const settings = useLiveQuery(() => db.settings.get(userId), [db, userId])
  const support = pushSupport()
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const [alert, setAlert] = useState(null)

  useEffect(() => {
    let active = true
    currentSubscription().then((s) => active && setOn(!!s))
    return () => { active = false }
  }, [])

  async function toggle(next) {
    setBusy(true); setMsg(null)
    try {
      if (next) await enablePush(); else await disablePush()
      setOn(next)
    } catch (err) { setMsg(err.message) } finally { setBusy(false) }
  }
  async function test() {
    setBusy(true); setMsg(null)
    try { await sendTest(); setMsg('Sent — it should appear in a few seconds.') } catch (err) { setMsg(err.message) } finally { setBusy(false) }
  }
  async function saveAlert() {
    if (alert === null) return
    const cents = alert.trim() === '' ? null : toCentimes(alert)
    if (cents === null && alert.trim() !== '') return setMsg('Enter an amount like 500, or leave it empty.')
    await save('settings', { user_id: userId, payday: settings?.payday ?? null, low_balance_alert: cents, deleted_at: null })
    setAlert(null)
  }

  return (
    <Page title="Notifications" onBack={onBack}>
      {support !== 'ok' && (
        <p className="notice">
          {support === 'not-configured' && 'Push isn’t set up on the server yet (missing VAPID key). See the setup steps.'}
          {support === 'needs-install' && 'Open Flouss from its Home Screen icon (not from Safari) to turn on notifications.'}
          {support === 'unsupported' && 'This device doesn’t support web notifications (iOS 16.4 or later is needed).'}
        </p>
      )}
      <ul className="group">
        <li className="field">
          <label htmlFor="push-on">Alerts on this device</label>
          <input id="push-on" type="checkbox" role="switch" className="switch" checked={on} disabled={busy || support !== 'ok'} onChange={(e) => toggle(e.target.checked)} />
        </li>
        <li className="field">
          <label htmlFor="push-low">Warn below</label>
          <input id="push-low" inputMode="decimal" placeholder="No limit" value={alert ?? centsToInput(settings?.low_balance_alert)}
            onChange={(e) => setAlert(e.target.value)} onBlur={saveAlert} />
        </li>
        {on && <li className="cell"><button className="cell-action" disabled={busy} onClick={test}>Send Test Notification</button></li>}
      </ul>
      <p className="group-footer">Once a day you’ll be told when a budget passes 80 % or runs over, the day before a recurring charge, and if your bank + cash is on track to run out (or drop below the amount above) before payday. Each alert is sent once.</p>
      {msg && <p className="group-footer">{msg}</p>}
    </Page>
  )
}
