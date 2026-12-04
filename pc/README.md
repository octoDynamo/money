# Flouss Advisor (laptop)

While this laptop is on, the advisor answers questions you ask in the app, judges notable purchases
(fine / watch / risky) and writes a payday report and a Sunday check-in. Everything runs locally in
Ollama; it talks to your phone only through your own Supabase, signed in as you.

## Setup (once)

1. Ollama (https://ollama.com/download), then:
   ```powershell
   ollama pull qwen3.5:9b
   ollama rm qwen3:8b          # optional: frees ~5 GB
   ```
2. Apply `supabase/migrations/0008_advisor.sql` (SQL Editor or `npx supabase db push`).
3. Deploy the updated notify function:
   `npx supabase functions deploy notify --no-verify-jwt --project-ref lloojlsqimxogjlnijko`
4. Sign in (stores only a refresh token in `pc/.session.local`, gitignored):
   ```powershell
   node pc/advisor.mjs login
   ```
5. Try it: `npm run advisor`, then ask something on the phone (Profile → Advisor).

## Start automatically at logon

```powershell
schtasks /create /tn "Flouss Advisor" /sc onlogon /rl limited /tr "powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File C:\Users\mahdi\Documents\Github\money\pc\start.ps1"
schtasks /run /tn "Flouss Advisor"
```

Log: `Get-Content pc\advisor.log -Wait`. Stop: `schtasks /end /tn "Flouss Advisor"`. Remove: `schtasks /delete /tn "Flouss Advisor" /f`.

## Options (`pc/.env.local`)

```
OLLAMA_MODEL=qwen3.5:9b
OLLAMA_URL=http://127.0.0.1:11434
ADVISOR_LANG=en               # fr for French reports and verdicts
```

Purchase checks: ≥ 300 MAD, or ≥ 10 % of what you can spend, or in a category already at 80 % of
its budget. Notifications: risky verdicts and reports only. Sign out: delete `pc/.session.local`.
