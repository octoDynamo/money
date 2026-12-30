# Flouss on iPhone (local-only Home Screen app)

The same app as the Android APK, installed from Safari with **Add to Home Screen**. No account, no
server, no sync: entries are encrypted and stay on the iPhone. After the first launch it works offline.

## Build

```sh
npm run iphone                         # → dist-iphone/ (site root)
FLOUSS_BASE=/flouss/ npm run iphone    # → if it will live in a sub-folder, e.g. user.github.io/flouss/
npm run iphone:preview                 # try it on this PC at http://localhost:4173
```

The build verifies the pinned smart-categories model, splits it into ≤ 20 MB pieces with a SHA-256
manifest (hosts cap file sizes), and refuses to finish if any server or Android code got into the bundle.

## Host it (once)

Upload the **contents of `dist-iphone/`** to any static host with HTTPS. It's only the app's code (and
the model). Your data is never sent there. Use a **separate site** from the synced web app.

| Host | Notes |
|---|---|
| Netlify | Drag the `dist-iphone` folder onto app.netlify.com/drop. |
| GitHub Pages | Needs a public repo on the free plan. A project site lives in a sub-folder: build with `FLOUSS_BASE=/<repo>/`. |
| Vercel | `npx vercel deploy dist-iphone --prod`. |
| Cloudflare Pages | Not as-is: it caps files at 25 MiB and the model runtime (`.wasm`) is 26.9 MB. |

Whoever controls the hosting controls the app's code: keep that account secure (2FA).

## Install on the iPhone

1. Open the site in **Safari**. Flouss shows install steps instead of the app.
2. **Share** (in the **•••** menu on recent iOS) → **Add to Home Screen** → keep **Open as Web App** on → **Add**.
3. Open Flouss from the Home Screen, on Wi-Fi: it downloads the model once (~135 MB, checked piece by piece).
4. Moving from the synced web app: export a backup there (Settings → Export Backup), then in the new
   app Settings → **Import Backup**. Delete that unencrypted `.json` afterwards.

The installed app has its own storage, separate from Safari: use it only from the Home Screen icon.

## Updating

Rebuild and re-upload. The installed app downloads the new version in the background and switches to it
the next time it's fully closed (swipe it away in the app switcher) and reopened. Data is kept.

## Compared with the Android app

Not available in an iPhone web app: scheduled notifications (iOS only lets servers notify web apps),
receiving text from the share sheet, the long-press Quick Add shortcut, and blocking screenshots. Quick
Add itself, the Advisor, smart categories, budgets, goals, recurring entries and encrypted backups all work.

## Security model

- Every row is sealed with XChaCha20-Poly1305 before IndexedDB sees it (same vault as Android,
  `src/lib/vault.js`): only ids, indexed fields and ciphertext are stored, and tampering is detected.
- The 32-byte database key is wrapped with AES-256-GCM by a **non-extractable WebCrypto key**
  (`src/local/keyring.js`) kept in its own IndexedDB database. Script can use it, never read it.
  This is weaker than Android's hardware Keystore, but data at rest is still protected by it and by iOS's
  own file encryption.
- Content Security Policy: the page may only load and connect to its own site. No third-party
  requests, no remote scripts. The service worker serves only the app's files.
- Backups: AES-256-GCM, key from your password with PBKDF2-SHA256 (600 000 rounds).
- **Removing the Home Screen icon erases the data and its key.** Export encrypted backups regularly.
