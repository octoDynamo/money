import Page from '../Page'
import { ANDROID } from '../lib/platform'

// The stand-in for the old Siri Shortcut: no key and no server needed.
export default function QuickAddPage({ onBack, onTry }) {
  return (
    <Page title={ANDROID ? 'Quick Add & Sharing' : 'Quick Add'} onBack={onBack}>
      <p className="lead">Type or dictate several entries at once: “taxi 35 cash, café 12 et courses 240 hier”. Flouss splits them, picks accounts and categories, and shows them for you to confirm.</p>

      {ANDROID ? (
        <>
          <h2 className="group-title">From the Home Screen</h2>
          <ol className="steps">
            <li>Touch and hold the <b>Flouss</b> icon, then tap <b>Quick Add</b>.</li>
            <li>To keep it one tap away, drag <b>Quick Add</b> from that menu onto your Home Screen.</li>
            <li>Tap the <b>microphone</b> on your keyboard to dictate instead of typing.</li>
          </ol>

          <h2 className="group-title">From any app</h2>
          <ol className="steps">
            <li>Select text (a message, a receipt, a note), tap <b>Share</b>, then <b>Flouss</b>.</li>
            <li>Quick Add opens with that text. Nothing is saved until you tap <b>Add</b>.</li>
          </ol>
        </>
      ) : (
        <>
          <h2 className="group-title">How</h2>
          <ol className="steps">
            <li>Tap <b>+</b>, then type everything in one go, separated by commas or “et”.</li>
            <li>Tap the <b>microphone</b> on the keyboard to dictate instead of typing.</li>
            <li>To add something you read in another app, copy it, then paste it into Quick Add.</li>
            <li>Nothing is saved until you tap <b>Add</b>.</li>
          </ol>
        </>
      )}

      <ul className="group">
        <li className="cell"><button className="cell-action" onClick={onTry}>Try Quick Add</button></li>
      </ul>
    </Page>
  )
}
