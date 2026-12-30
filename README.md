<p align="center">
  <img src="public/logo.svg" width="96" alt="Flouss logo">
</p>

<h1 align="center">Flouss</h1>

<p align="center">
  A personal money tracker that knows how much you can spend each day until payday.<br>
  Web app with sync, plus a 100 % local Android app and iPhone Home Screen app.
</p>

---

## What it does

- **Quick entry in plain words.** Type `taxi 35 cash, café 12 et courses 240 CIH hier` and get three
  transactions with the amounts, accounts, categories and date filled in. It understands English,
  French and Darija.
- **Smart categories.** A small on-device model (multilingual-e5-small) learns from your own history
  and guesses the category of words it has never seen.
- **Daily allowance.** "You can spend **X a day** until payday". This is what's left after
  scheduled payments, savings goals and the fixed costs you haven't paid yet.
- **Fixed expenses.** Mark categories such as rent as *fixed*. They're set aside up front and left
  out of every "average per day" figure, so a big bill doesn't skew your daily spending.
- **Accounts, budgets, recurring payments and savings goals**, with sub-categories and per-cycle
  budgets that follow your payday.
- **Insights.** Spending per day, per category and per cycle, with highlights and a projection of
  how the cycle will end at your current pace.
- **Advisor.** Payday reports, weekly check-ins, purchase checks and answers to questions such as
  "can I afford this?" (a numbers engine on the phone, and an optional laptop LLM for the web app).
- **Alerts.** A budget past 80 % or over its limit, a recurring payment due tomorrow, and a warning
  when your current pace would run you out of money (or below your alert level) before payday.
- **Encrypted backups** you can export and restore.

## Three ways to run it

| | Web app (PWA) | Android APK | iPhone (Home Screen app) |
|---|---|---|---|
| Where data lives | IndexedDB, synced to your Supabase | On the phone only | On the iPhone only |
| Network | Supabase, push, model download | **None**: no `INTERNET` permission | **None** after the first load (CSP) |
| Encryption at rest | n/a | XChaCha20-Poly1305, key in the Android Keystore | XChaCha20-Poly1305, key wrapped by a non-extractable WebCrypto key |
| Login | Supabase auth | none | none |
| Notifications | Web push from the `notify` function | Local notifications | none |
| Quick add | Siri Shortcut (`quick-add` function) | Long-press the icon, Share → Flouss | Quick Add page |
| Advisor | Laptop LLM via Ollama ([pc/](pc/README.md)) | Numbers engine on the device | Numbers engine on the device |
| Guide | [docs/SETUP.md](docs/SETUP.md) | [docs/ANDROID.md](docs/ANDROID.md) | [docs/IPHONE.md](docs/IPHONE.md) |

## Getting started

Requires Node.js 22 or later.

```bash
npm install
npm run dev
```

The web build needs a Supabase project. Create `.env.local` (it's gitignored):

```ini
VITE_SUPABASE_URL=https://<your-project>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable key>
VITE_VAPID_PUBLIC_KEY=<web-push public key>
```

Then apply the migrations in `supabase/migrations` and deploy the functions, as described in
[docs/SETUP.md](docs/SETUP.md). The app checks the database's schema version and stops syncing if
the database is older than the app (it currently needs migration `0009`).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server for the web app |
| `npm run build` | Production web build → `dist/` |
| `npm run lint` | oxlint |
| `npm run android` | Signed release APK → `release/` (needs JDK 21 and the Android SDK) |
| `npm run android:debug` | Debug APK |
| `npm run iphone` | Local-only iPhone build → `dist-iphone/` (static files to host) |
| `npm run iphone:preview` | Serve the iPhone build on your network |
| `npm run icons` | Regenerate the PWA, Apple and Android icons from `public/logo.svg` |
| `npm run advisor` | Run the laptop advisor ([pc/README.md](pc/README.md)) |
| `node scripts/sync-shared.mjs` | Copy the shared parser and planning code into the Supabase functions |

## Tests

Each test file is a plain Node script:

```bash
for f in tests/*.test.mjs; do node "$f"; done
```

```powershell
Get-ChildItem tests\*.test.mjs | ForEach-Object { node $_.FullName }
```

They cover the parser, planning and allowance maths, alerts, the advisor, sync, the encrypted vault,
backups and the local engine. `shared.test.mjs` fails if the Supabase copies of the shared code are
out of date.

## Project layout

```
src/                 React app (web build)
src/lib/             Pure logic: parser, planning, facts, advice, sync, vault, db
src/local/           Local-only shell for Android and iPhone (keys, notifications, backups, install guide)
supabase/            Migrations, edge functions (notify, quick-add) and the cron setup
android/             Capacitor Android project
pc/                  Optional laptop advisor (Ollama)
scripts/             Build, icon and model scripts
tests/               Node test scripts
docs/                Setup guides
```

## Tech stack

React 19 · Vite 8 · Dexie (IndexedDB) · Supabase · Capacitor 9 · transformers.js ·
@noble/ciphers and @noble/hashes · Workbox

## Security notes

- Never commit `.env.local`, `supabase/.env.local`, `android/keystore.properties` or the release
  keystore (`android/keystore/*.jks`). Back up the keystore: without it you can't ship updates to an
  installed APK.
- The local builds encrypt every stored row and bind it to its table and key, so a row that has been
  changed or swapped is refused. They also block all network access. Details are in the security
  sections of [docs/ANDROID.md](docs/ANDROID.md) and [docs/IPHONE.md](docs/IPHONE.md).
