-- 0008: Flouss Advisor — questions, answers, reports and purchase verdicts, synced like other tables.

-- Lets other tables point at "a transaction of the same user" (id is already unique, so this can't fail).
alter table public.transactions add constraint transactions_id_user_id_key unique (id, user_id);

create table public.advisor_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  role text not null check (role in ('user', 'advisor')),
  kind text not null check (kind in ('chat', 'report', 'purchase')),
  body text not null check (length(trim(body)) > 0 and length(body) <= 4000),
  reply_to uuid,
  transaction_id uuid,
  verdict text check (verdict in ('fine', 'watch', 'risky')),
  status text check (status in ('queued', 'answered', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, user_id),
  foreign key (reply_to, user_id) references public.advisor_messages (id, user_id),
  foreign key (transaction_id, user_id) references public.transactions (id, user_id) on delete cascade,
  -- A question has a status; only a purchase verdict has a verdict and a transaction.
  check ((role = 'user') = (status is not null)),
  check ((kind = 'purchase') = (verdict is not null and transaction_id is not null))
);

-- At most one answer per question, even if two worker runs overlap.
create unique index advisor_one_reply on public.advisor_messages (reply_to) where reply_to is not null;
-- At most one verdict per purchase.
create unique index advisor_one_verdict on public.advisor_messages (transaction_id) where kind = 'purchase';

alter table public.advisor_messages enable row level security;
create policy "own advisor messages" on public.advisor_messages for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.advisor_messages to authenticated;

create trigger touch before insert or update on public.advisor_messages for each row execute function public.touch_updated_at();
create index advisor_sync_idx on public.advisor_messages (user_id, updated_at);

update public.schema_meta set version = 8;
