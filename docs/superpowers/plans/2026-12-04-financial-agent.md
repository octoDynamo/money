# Flouss Advisor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Local financial advisor: chat, payday/weekly reports and purchase verdicts, answered by a laptop worker running `qwen3.5:9b`, exchanged through a synced Supabase table.

**Architecture:** New synced table `advisor_messages` (schema 8). Pure `src/lib/facts.js` builds a numbers-only snapshot from existing planning code. `pc/advisor.mjs` signs in as the user, polls every 30 s, answers queued chat, checks notable purchases, writes reports, and pushes risky verdicts/reports through `notify`.

**Tech Stack:** React 19 + Dexie (app), Supabase Postgres/RLS, Node 22 + supabase-js (worker), Ollama `/api/chat`, Deno edge function `notify`.

**Spec:** `docs/superpowers/specs/2026-12-04-financial-agent-design.md`

## Global Constraints

- Model default `qwen3.5:9b`; `think: false` for qwen3* models; Ollama at `http://127.0.0.1:11434`.
- Notable purchase: ≥ 30000 centimes (300 MAD) OR ≥ 10 % of spendable OR category already ≥ 80 % of budget.
- Reports: one `payday` report per cycle start, one `weekly` per ISO week (Sundays or later), catch-up on start.
- First run checks purchases from the last 7 days only; cursor in `pc/.advisor.local`.
- Push only for `verdict = 'risky'` and reports.
- `body` ≤ 4000 chars. Advisor never writes to any table except `advisor_messages`.
- Grounding: prompt contains FACTS; instruct "use only numbers from FACTS".

## Review Focus

1. Laptop off for days, several questions queued → each answered once, in order, "as of" date stated.
2. Ollama down or model missing → nothing marked answered; retried next tick; one log line.
3. Model returns empty/oversized text → truncated to 4000, never an empty advisor row (failed instead).
4. User deletes a question before it's answered → worker skips it (deleted_at set).
5. Two worker ticks overlapping / restart mid-answer → a question gets at most one reply (reply_to unique per question).

---

### Task 1: Schema 8 — `advisor_messages`
**Files:** Create `supabase/migrations/0008_advisor.sql`; Modify `src/lib/db.js` (TABLES + Dexie v3), `src/lib/columns.js`, `src/lib/sync.js` (`REQUIRED_SCHEMA = 8`).
- Table per spec; checks on role/kind/verdict/status/body length; `unique (reply_to)` where role='advisor' (partial unique index); FK `(transaction_id,user_id)`; RLS own rows; touch trigger; sync index; `update public.schema_meta set version = 8`.
- Test: run 0001–0008 in pglite; insert valid rows; reject bad kind, body > 4000, second reply to same question. `tests/sync.test.mjs` still passes.

### Task 2: Facts + what-if
**Files:** Create `src/lib/facts.js`, `tests/facts.test.mjs`.
- `buildFacts({ settings, accounts, transactions, recurring, categories, goals }, today) -> Facts` (plain object) and `factsText(facts) -> string`.
- `whatIf(data, today, tx) -> { before, after }` with `{ runOutOn, endBalance, goals: [{ name, perMonth }] }` computed without/with `tx`.
- `isNotable(facts, tx, categories) -> boolean` using the three thresholds.
- Tests: cycle day N of M; budgets with subs; run-out moves earlier with a big purchase; 299 MAD not notable / 300 notable; category at 80 % makes a small expense notable.

### Task 3: `notify` advisor path
**Files:** Modify `supabase/functions/notify/index.ts`.
- Body `{ advisor: { title, body } }` with a user JWT → send to that user's subscriptions only; title ≤ 80, body ≤ 200 chars.
- Test: deno check; harness: advisor push reaches only caller's subscriptions; missing JWT → 401.

### Task 4: Worker
**Files:** Create `pc/llm.mjs` (from parked, + `chat()`), `pc/advisor.mjs`, `pc/prompts.mjs`, `pc/README.md`, `pc/start.ps1`; Create `tests/advisor.test.mjs`; package.json script `advisor`.
- `chat({ model, baseUrl, system, messages, format?, fetchImpl, timeoutMs }) -> string`.
- Worker tick order: chat → purchases → reports. Reply rows: `role 'advisor'`, `reply_to`, mark question `answered`; failure after 2 attempts → `failed`.
- Tests against mock Supabase + fake Ollama: Review Focus 1–5; verdict JSON enum; risky → notify called; fine → not.

### Task 5: App — Advisor page
**Files:** Create `src/Advisor.jsx`, `src/lib/advisor.js`; Modify `src/App.jsx` (menu + page), `src/Insights.jsx` (latest card), `src/TxList.jsx` (verdict dot), `src/index.css`.
- `ask(text)` saves a queued user message. Page: conversation, "Waiting for your laptop…" on queued, verdict chips, tap purchase → opens transaction.
- e2e: ask offline → queued shown; mock worker reply synced → shown; purchase verdict dot in Activity.

### Task 6: Verify + deliver
- All unit suites, lint, build, e2e; files to PC with md5 check; then the notifications bug.
