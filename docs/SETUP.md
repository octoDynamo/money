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

## 2. Push notification keys (VAPID) and server secrets

```powershell
npx web-push generate-vapid-keys
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"    # your CRON_SECRET
```

Fill in the placeholders (both files match `*.local` in `.gitignore`, so they are never committed):

- `.env.local` → `VITE_VAPID_PUBLIC_KEY=` (the **public** key only). Add the same variable in Vercel → Settings → Environment Variables, then redeploy.
- `supabase/.env.local` → `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET`. Then upload them to Supabase:

```powershell
npx supabase secrets set --env-file supabase/.env.local
npx supabase secrets list                                  # shows the names (values stay hidden)
```

## 3. Deploy the server functions

```powershell
node scripts/sync-shared.mjs                          # copy the shared parser/planning code
npx supabase functions deploy notify --no-verify-jwt
npx supabase functions deploy quick-add --no-verify-jwt
```

`--no-verify-jwt`: these functions check access themselves (cron secret, your session, or your Siri key).

## 4. Daily alerts

Run `supabase/setup/daily_alerts.sql` once in the SQL Editor (paste your CRON_SECRET in it first),
then put `PASTE_CRON_SECRET` back in the file so the real secret never reaches git.

Check it works (SQL Editor):

```sql
select jobname, schedule, active from cron.job;          -- flouss-daily-alerts | 0 8 * * * | true

-- run the job now instead of waiting for 09:00
select net.http_post(
  url := 'https://lloojlsqimxogjlnijko.supabase.co/functions/v1/notify',
  headers := jsonb_build_object('Content-Type','application/json',
    'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'flouss_cron_secret')),
  body := '{}'::jsonb);

select status_code, content from net._http_response order by created desc limit 1;
```

- 200 `{"users":0,...}` → works (0 until a phone subscribes).
- 401 → the Vault secret doesn't match `CRON_SECRET` in Supabase secrets.
- 500 → reason in `content` (e.g. missing VAPID keys). 404 → `notify` not deployed.

Change the secret later: `select vault.update_secret((select id from vault.secrets where name = 'flouss_cron_secret'), 'new_value');`

## 5. Ship the app

Make sure `VITE_VAPID_PUBLIC_KEY` is set in Vercel, then check `git status` shows no `.env.local` file and:

```powershell
git add -A
git commit -m "Planning: budgets, recurring, projection, push, Siri, goals"
git push
```

## 6. On the iPhone (after Vercel finishes deploying)

- Profile → **Notifications** → turn on, then **Send Test Notification**.
- Profile → **Siri Shortcut** → **Create Key**, then follow the steps shown.
- Open it from the Home Screen icon (push only works there). Badge says **Update database** → migration 0007 isn't applied.
- Run the "run the job now" SQL again: it should return `"users":1`.

## Tests

```powershell
node tests/parser.test.mjs; node tests/sync.test.mjs; node tests/planning.test.mjs; node tests/alerts.test.mjs; node tests/shared.test.mjs
```
