# Flouss Advisor — personal financial agent (design)

Status: draft for Mahdi's approval · 2026-12-04

## Intent

A personal financial advisor inside Flouss that knows all of Mahdi's data (accounts, expenses,
budgets, recurring charges, goals, payday cycle), explains what it sees, gives concrete advice on
managing money better, answers his questions, and **acts on its own**: periodic analyses, and a
verdict on purchases — "good buy" or "this puts your plan at risk".

Why local: financial data stays on his own devices + his own Supabase. Model: `qwen3.5:9b` in
Ollama on his laptop (16 GB RAM, integrated GPU → CPU inference, ~30 s–2 min per answer).

## Goals

1. **Ask**: chat with the advisor from the phone; questions queue while the laptop is off.
2. **Reports** (proactive): a written analysis after each payday (cycle review + plan for the new
   cycle) and a short weekly check-in (Sunday).
3. **Purchase checks** (proactive): for each notable new expense, a verdict — fine / watch / risky —
   with the reason in numbers (e.g. "run-out moves from 24 to 17 Dec", "Laptop goal slips 1 month").
4. Advice is grounded: every number it states comes from the app's own calculations.

## Non-goals (v1)

- Live streaming chat, Tailscale, cloud models.
- The advisor changing anything (budgets, transactions, goals). It advises; Mahdi acts.
- Investment / bank-product recommendations, tax advice.
- In-app settings for cadence/thresholds (they live in `pc/.env.local` for now).

## Anti-goals (a failure even if it "works")

- **Invented numbers.** A wrong figure in financial advice is worse than no advice.
- **Nagging.** Pushing a notification for every coffee. Only *risky* verdicts and reports notify.
- Generic advice ("spend less, save more") that ignores his actual data.

## Approaches considered

| | How | Trade-off | |
|---|---|---|---|
| **A. Mailbox via Supabase** | Phone writes a message row → syncs → laptop worker answers → reply row syncs back | Works anywhere, queues when laptop is off, enables proactive runs, no new network exposure. Answer arrives whole (30 s–2 min) | **Chosen** |
| B. Live over Tailscale | Phone → HTTPS on the laptop, streamed | Word-by-word, but needs Tailscale on the phone, nothing queues, no proactive runs | Rejected (could be a later "fast lane") |
| Cloud model | Edge function → hosted LLM | Best quality/speed, but data leaves to a provider; costs | Rejected: Mahdi chose local |

## Design

### Data: one new synced table `advisor_messages` (migration 0008, schema version 8)

| column | notes |
|---|---|
| `id` uuid, `user_id`, `created_at`, `updated_at`, `deleted_at` | same conventions as other tables (RLS own rows, touch trigger, sync index) |
| `role` | `'user'` \| `'advisor'` |
| `kind` | `'chat'` \| `'report'` \| `'purchase'` |
| `body` | text (≤ 4 000 chars, checked) |
| `reply_to` | uuid of the question an answer belongs to (chat) |
| `transaction_id` | for `purchase` verdicts (FK to transactions) |
| `verdict` | `'fine'` \| `'watch'` \| `'risky'` (purchase only) |
| `status` | user message: `'queued'` → `'answered'` \| `'failed'` |

It joins the existing sync engine (`TABLES`, `columns.js`, Dexie v3), so offline questions,
last-write-wins and tombstones work as everywhere else.

### Facts: `src/lib/facts.js` (pure, shared by app + worker)

Builds a compact, numbers-only snapshot from the same functions the app uses
(`cycleFor`, `balances`, `budgetStatus`, `project`, `goalProgress`, `dueDates`):
current cycle dates and day N of M, spendable balance, spending this cycle vs the last 3 cycles'
average per category, budgets (used/left/%), upcoming recurring until payday, projection
(daily average, end balance, run-out date), goals (saved/left/per-month needed), largest expenses
this cycle, count of entries in Review. Amounts formatted in MAD. Raw notes are included only
as category totals + top merchants/keywords, not every line.

`whatIf(snapshot inputs, extraExpense)` recomputes projection and goal pace without/with a given
purchase → the before/after numbers for purchase checks.

### Worker: `pc/advisor.mjs` (+ shared `pc/llm.mjs` from the parked worker)

Signs in as Mahdi (refresh token in `pc/.session.local`; RLS applies; no service-role key).
Every 30 s while the laptop is on:

1. **Chat** — for each `user` message with `status='queued'`: build facts + last ~10 messages of
   conversation → ask the model → insert the `advisor` reply → mark the question `answered`.
2. **Purchase checks** — for confirmed expenses created since the last check that are *notable*
   (≥ 300 MAD, or ≥ 10 % of spendable, or in a category already ≥ 80 % of budget): compute
   `whatIf` → ask the model for a verdict (JSON: verdict + 2–3 sentence reason) → insert a
   `purchase` message. Thresholds in `pc/.env.local`.
3. **Reports** — if no report exists for the current cycle start → payday report; if Sunday and
   no weekly report this week → weekly check-in. Missed runs catch up when the laptop comes on.

Grounding rule in the prompt: "Use only numbers from FACTS; if a number isn't there, say you
don't know". Purchase verdicts use a JSON schema (enum verdict) like the categorizer.
Replies in the language of the question (French/English); reports in English unless
`ADVISOR_LANG=fr`.

### Notifications

Only **risky** purchase verdicts and **reports** push a notification. The worker calls the
existing `notify` function with Mahdi's own session: new `{ advisor: { title, body } }` path,
which sends only to the caller's own subscriptions (same auth as the existing test path).

### App

- **Advisor page** (profile menu + a card on Insights showing the latest report/verdict):
  conversation list, input box, "Waiting for your laptop…" state for queued questions,
  verdict chips (fine / watch / risky) on purchase messages, tap → the transaction.
- Activity rows for checked purchases show a small verdict dot.

## Constraints

- CPU inference: one job at a time; chat first, then purchase checks, then reports.
- Prompt size ~2–3 k tokens (facts + history) to keep latency ≈ 1 min.
- Schema bump to 8: phone shows "Update database" until migration 0008 is applied (existing guard).

## Left to the builder

Exact prompt wording, facts formatting, UI layout details within the existing Apple-style system,
test fixtures. Tests: facts/whatIf unit tests, worker against mock Supabase + fake Ollama (as done
for the categorizer), e2e for the Advisor page.

## Decided by Claude (Mahdi to confirm)

- Notable-purchase thresholds: ≥ 300 MAD / ≥ 10 % of spendable / category ≥ 80 % of budget.
- Report cadence: after payday + Sundays.
- Push only for risky verdicts and reports.
- The parked categorizer worker is not revived in v1; `pc/llm.mjs` is reused for the model call.
- "Since the last check" is a cursor (last checked `created_at`) in `pc/.advisor.local`; on the very
  first run only the last 7 days are checked, so old purchases don't flood the inbox.
- Facts are computed when the answer is written; a question that waited for the laptop gets a reply
  that says "as of <date>".
- Facts count Review (pending) entries, like the rest of the app.
