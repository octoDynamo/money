# Flouss PC worker

While this PC is on, it categorizes **pending** expenses (no category yet, or an unsure Siri entry)
with a local model. Sure answers are confirmed; unsure ones get a guess and stay in **Review**.
Nothing leaves the PC except the answer written back to your own Supabase rows.

## Setup (once)

1. Install Ollama from https://ollama.com/download (it starts with Windows), then:
   ```powershell
   ollama pull qwen3:8b       # skip if you already have it
   ```
2. Sign in (stores only a refresh token in `pc/.session.local`, gitignored):
   ```powershell
   node pc/worker.mjs login
   ```
3. Try it: `npm run worker` — add an expense the app can't place (e.g. "baghrir 6") and watch the log.

## Start automatically at logon

```powershell
schtasks /create /tn "Flouss worker" /sc onlogon /rl limited /tr "powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File C:\Users\mahdi\Documents\Github\money\pc\start.ps1"
```

Log: `pc\worker.log`. Stop it: `schtasks /end /tn "Flouss worker"`. Remove: `schtasks /delete /tn "Flouss worker" /f`.

## Options (`pc/.env.local`, optional)

```
OLLAMA_MODEL=qwen3:8b         # or qwen2.5:3b: less accurate, ~3x faster on CPU
OLLAMA_URL=http://127.0.0.1:11434
```

Sign out: delete `pc/.session.local`.
