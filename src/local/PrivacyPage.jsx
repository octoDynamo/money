import Page from '../Page'
import { ANDROID } from '../lib/platform'

// What protects your data, in plain words.
const ANDROID_ITEMS = [
  ['No internet access', 'Flouss doesn’t have Android’s internet permission, so it physically can’t send anything anywhere. There’s no account, server, analytics or ads.'],
  ['Encrypted on the phone', 'Every entry is encrypted (XChaCha20-Poly1305) before it’s written. The key is generated on this phone and locked by a key held in the Android Keystore that never leaves its secure hardware.'],
  ['Tamper-evident', 'Each entry is sealed to its place: if anything in the database is changed, swapped or replaced, Flouss refuses to read it instead of showing wrong numbers.'],
  ['No screenshots or previews', 'Screenshots and screen recording are blocked, and the recent-apps screen shows a blank card.'],
  ['No cloud copies', 'Android backup and device-to-device transfer are turned off for Flouss, so your data isn’t copied to Google Drive or a new phone.'],
  ['Backups you control', 'An exported backup is encrypted with your own password (AES-256-GCM, 600 000 PBKDF2 rounds). Keep it and the password somewhere safe.'],
  ['On-device intelligence', 'Smart categories and the Advisor run entirely on this phone, from your own numbers.'],
]

const IPHONE_ITEMS = [
  ['Nothing leaves this iPhone', 'There’s no account, server, sync, analytics or ads. Flouss is only allowed to load its own files, and it has no code that sends your entries anywhere. After the first launch it works fully offline.'],
  ['Encrypted on the iPhone', 'Every entry is encrypted (XChaCha20-Poly1305) before it’s written. The key is generated on this iPhone and locked by a key the browser can use but never reveal, which iOS stores encrypted.'],
  ['Tamper-evident', 'Each entry is sealed to its place: if anything in the database is changed, swapped or replaced, Flouss refuses to read it instead of showing wrong numbers.'],
  ['Backups you control', 'An exported backup is encrypted with your own password (AES-256-GCM, 600 000 PBKDF2 rounds). Keep it and the password somewhere safe.'],
  ['On-device intelligence', 'Smart categories and the Advisor run entirely on this iPhone, from your own numbers.'],
]

export default function PrivacyPage({ onBack }) {
  return (
    <Page title="Privacy & Security" onBack={onBack}>
      <ul className="group">
        {(ANDROID ? ANDROID_ITEMS : IPHONE_ITEMS).map(([title, text]) => (
          <li key={title} className="cell privacy-item"><div><strong>{title}</strong><p>{text}</p></div></li>
        ))}
      </ul>
      <p className="group-footer">{ANDROID
        ? 'Uninstalling Flouss erases its data and its key for good. Export an encrypted backup first.'
        : 'Removing Flouss from the Home Screen erases its data and its key for good. Export an encrypted backup first. Screenshots can’t be blocked in a web app, and app updates come from the address you installed it from.'}</p>
    </Page>
  )
}
