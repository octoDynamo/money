# Flouss for Android (100 % local)

The same app as the web version, packaged as an APK that runs entirely on the phone: no account,
no Supabase, no laptop, no internet permission.

## Build

```powershell
npm run android          # signed release APK → release/flouss-<version>-release.apk
npm run android:debug    # debug APK, for testing
```

The script verifies the smart-categories model (downloaded once into `models/`, pinned revision,
hash-checked), builds the web layer in `android` mode (`dist-android/`), refuses to continue if any
server code slipped into the bundle, then runs `cap sync` and Gradle.

Needs: JDK 21, the Android SDK (`android/local.properties` → `sdk.dir`), and Node 24 for the
Capacitor CLI (`%LOCALAPPDATA%\flouss-tools\node24`, or set `FLOUSS_NODE24`).

## Install on the phone

1. Copy the APK to the phone (USB, or any file transfer) and open it.
2. Android asks to allow installs from that app once: allow it, install, then turn it back off.
3. Or with USB debugging: `adb install -r release\flouss-1.0.0-release.apk`.

## Bring your data over from the web app

1. In the web app (iPhone or browser): Profile → **Export Backup** (a plain `.json` file).
2. Move it to the Android phone, then in Flouss: Settings → **Import Backup** → pick it.
3. **Delete the `.json` file** afterwards: it isn't encrypted. Then Settings → **Export Encrypted
   Backup** and keep that `.flouss` file + its password somewhere safe.

## The release key — back it up

`android/keystore/flouss-release.jks` and `android/keystore.properties` (password inside) sign the
APK. Both are gitignored. **Copy them somewhere safe (a password manager).** Android only installs
an update over the existing app if it's signed with the same key; without it you'd have to
uninstall (erasing the data) to install a new version.

## What runs where

| Web app | Android app |
|---|---|
| Supabase sync | none: the phone is the only copy (encrypted backups by hand) |
| Login | none |
| Server push (`notify` function) | Android local notifications, scheduled on the phone (`src/local/notify.js`) |
| Siri Shortcut (`quick-add` function) | Long-press icon → Quick Add, and Share → Flouss |
| Laptop advisor (Ollama) | Numbers-only advisor on the phone (`src/lib/advice.js`, `src/local/engine.js`) |
| Smart categories (model downloaded from Hugging Face) | Same model, built into the APK |

## Security model

- **No network.** `INTERNET` (and network-state) permissions are removed with `tools:node="remove"`,
  so no library can add them back. The page also has a strict CSP (`default-src 'none'`, scripts and
  connections only from the app's own files), and cleartext traffic is forbidden.
- **Encrypted at rest.** `src/lib/vault.js` is a Dexie middleware directly above IndexedDB: every
  row is sealed with XChaCha20-Poly1305 (random 192-bit nonce), bound to its table and key, so a
  changed, swapped or injected row is refused. Only ids, the dirty flag and dates stay readable
  (IndexedDB has to sort on them); keyword-rule keys are stored as HMACs.
- **Key in the Android Keystore.** The 32-byte database key is generated once with `SecureRandom` and
  stored only wrapped by an AES-256-GCM key that lives in the Keystore (StrongBox when available)
  and can't be exported (`FloussPlugin.java`). JS derives the working keys and wipes the master copy.
- **No copies.** `allowBackup=false`, data-extraction rules exclude everything from cloud backup and
  device transfer. `FLAG_SECURE` blocks screenshots, screen recording and the Recents preview.
- **WebView hardened.** No file/content page access, no geolocation, no Safe Browsing pings, debugging
  off, metrics opt-out. Release builds are minified (R8) and not debuggable.
- **Backups.** `.flouss` files: PBKDF2-SHA256 (600 000 rounds) → AES-256-GCM, header authenticated.
  Imports keep only known columns with plain values.
- **Notifications** use a private channel: a locked phone shows "Flouss" without the amounts.

What it does **not** protect against: someone who can use your unlocked phone (you chose no app
lock), or malware with root on an unlocked phone that reads the app's memory while it runs.

If Android's secure storage is ever reset (rare: e.g. some factory-reset flows), the key is gone and
the data can't be decrypted. The app then offers to start over; restore your latest encrypted backup.

## Tests

```powershell
node tests/vault.test.mjs; node tests/advice.test.mjs; node tests/engine.test.mjs; node tests/backup.test.mjs
```
