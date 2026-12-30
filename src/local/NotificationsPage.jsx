import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Page from '../Page'
import { getDb, save } from '../lib/db'
import { toCentimes } from '../lib/money'
import * as notify from './notify'
import { runNow } from './engine'

const centsToInput = (c) => (c ? (c / 100).toFixed(2).replace('.', ',').replace(',00', '') : '')

export default function NotificationsPage({ onBack, userId }) {
  const db = getDb()
  const settings = useLiveQuery(() => db.settings.get(userId), [db, userId])
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const [alert, setAlert] = useState(null)

  useEffect(() => {
    let active = true
    notify.isOn().then((v) => active && setOn(v))
    return () => { active = false }
  }, [])

  async function toggle(next) {
    setBusy(true); setMsg(null)
    try {
      await notify.setOn(next)
      setOn(next)
      await runNow() // schedule (or cancel) right away
    } catch (err) { setMsg(err.message) } finally { setBusy(false) }
  }
  async function test() {
    setBusy(true); setMsg(null)
    try { await notify.sendTest(); setMsg('Sent — it should appear in a few seconds.') } catch (err) { setMsg(err.message) } finally { setBusy(false) }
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
      <ul className="group">
        <li className="field">
          <label htmlFor="push-on">Alerts on this phone</label>
          <input id="push-on" type="checkbox" role="switch" className="switch" checked={on} disabled={busy} onChange={(e) => toggle(e.target.checked)} />
        </li>
        <li className="field">
          <label htmlFor="push-low">Warn below</label>
          <input id="push-low" inputMode="decimal" placeholder="No limit" value={alert ?? centsToInput(settings?.low_balance_alert)}
            onChange={(e) => setAlert(e.target.value)} onBlur={saveAlert} />
        </li>
        {on && <li className="cell"><button className="cell-action" disabled={busy} onClick={test}>Send Test Notification</button></li>}
      </ul>
      <p className="group-footer">
        At 09:00 you’re told when a budget passes 80 % or runs over, and if your bank + cash is on track to run out (or drop below the amount above) before payday.
        You also get a reminder the day before each recurring charge, on payday (your report is ready) and on Sunday (weekly check-in).
        Everything is worked out on this phone and scheduled with Android’s alarms: no server is involved. Open Flouss now and then so the alerts stay up to date.
      </p>
      <p className="group-footer">On a locked phone Android shows only “Flouss”, not the amounts.</p>
      {msg && <p className="group-footer">{msg}</p>}
    </Page>
  )
}
