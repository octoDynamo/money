# Flouss — server setup

Do these in order. Database first, then app, then the server functions.

## 1. Database migrations (Supabase CLI)

```powershell
npx supabase login
npx supabase init                                   # once: creates supabase/config.toml (answer N to the prompts)
npx supabase link --project-ref lloojlsqimxogjlnijko
npx supabase migration repair --status applied 0001 0002 0003 0004 0005 0006   # already applied by hand
npx supabase db push                                # applies 0007 and any future migration
```

If the CLI rejects the file names, paste `supabase/migrations/0007_planning.sql` into the SQL Editor instead.
The app checks `schema_meta`: if the database is older than the app, the badge shows **Update database** and nothing syncs.

## 2. Push notification keys (VAPID)

```powershell
npx web-push generate-vapid-keys
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"    # your CRON_SECRET
```

- Put the **public** key in `.env.local` and in Vercel → Environment Variables as `VITE_VAPID_PUBLIC_KEY`, then redeploy.
- Store all secrets in Supabase (never in the app):

```powershell
npx supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com CRON_SECRET=...
```

## 3. Deploy the server functions

```powershell
node scripts/sync-shared.mjs                          # copy the shared parser/planning code
npx supabase functions deploy notify --no-verify-jwt
npx supabase functions deploy quick-add --no-verify-jwt
```

`--no-verify-jwt`: these functions check access themselves (cron secret, your session, or your Siri key).

## 4. Daily alerts

Run `supabase/setup/daily_alerts.sql` once in the SQL Editor (paste your CRON_SECRET in it first).

## 5. On the iPhone

- Profile → **Notifications** → turn on, then **Send Test Notification**.
- Profile → **Siri Shortcut** → **Create Key**, then follow the steps shown.

## Tests

```powershell
node tests/parser.test.mjs; node tests/sync.test.mjs; node tests/planning.test.mjs; node tests/alerts.test.mjs; node tests/shared.test.mjs
```
