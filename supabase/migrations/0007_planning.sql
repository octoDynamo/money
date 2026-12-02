-- 0007: schema version check, recurring charges, savings goals, budgets alerts, push + Siri support.

-- The app reads this before syncing and refuses to sync against an older database.
create table public.schema_meta (
  id boolean primary key default true check (id),
  version int not null
);
insert into public.schema_meta (version) values (7);
alter table public.schema_meta enable row level security;
create policy "anyone signed in can read the schema version" on public.schema_meta for select to authenticated using (true);
grant select on public.schema_meta to authenticated;

-- Recurring charges/income (rent, internet, salary) that post themselves each month.
create table public.recurring (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (length(trim(name)) > 0),
  type text not null check (type in ('expense', 'income')),
  amount bigint not null check (amount > 0),
  account_id uuid not null,
  category_id uuid,
  day_of_month smallint not null check (day_of_month between 1 and 31),
  starts_on date not null default current_date,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, user_id),
  foreign key (account_id, user_id) references public.accounts (id, user_id),
  foreign key (category_id, user_id) references public.categories (id, user_id)
);

-- Savings goals, each tied to the account the money is put aside in.
create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (length(trim(name)) > 0),
  target_amount bigint not null check (target_amount > 0),
  account_id uuid not null,
  target_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, user_id),
  foreign key (account_id, user_id) references public.accounts (id, user_id)
);

-- Transactions can come from a recurring charge or the Siri Shortcut, and can feed a goal.
alter table public.transactions drop constraint transactions_source_check;
alter table public.transactions add constraint transactions_source_check
  check (source in ('manual', 'pc', 'local', 'recurring', 'shortcut', 'import'));
alter table public.transactions
  add column recurring_id uuid,
  add column goal_id uuid,
  add constraint transactions_recurring_fkey foreign key (recurring_id, user_id) references public.recurring (id, user_id),
  add constraint transactions_goal_fkey foreign key (goal_id, user_id) references public.goals (id, user_id);

-- Alert when spendable money is projected to drop below this (centimes).
alter table public.settings add column low_balance_alert bigint check (low_balance_alert >= 0);

-- Push subscriptions: one per device/browser that allowed notifications.
create table public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

-- Siri Shortcut key: only its SHA-256 hash is stored, never the key itself.
create table public.shortcut_keys (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  key_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

-- Which alerts were already sent, so the daily job never repeats itself. Server-only (no policies).
create table public.notification_log (
  user_id uuid not null references auth.users on delete cascade,
  kind text not null,
  ref text not null,
  sent_on date not null,
  primary key (user_id, kind, ref, sent_on)
);

alter table public.recurring enable row level security;
alter table public.goals enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.shortcut_keys enable row level security;
alter table public.notification_log enable row level security;

create policy "own recurring" on public.recurring for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own goals" on public.goals for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own push subscriptions" on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own shortcut key" on public.shortcut_keys for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.recurring, public.goals, public.push_subscriptions to authenticated;
grant select, insert, delete on public.shortcut_keys to authenticated;

create trigger touch before insert or update on public.recurring for each row execute function public.touch_updated_at();
create trigger touch before insert or update on public.goals for each row execute function public.touch_updated_at();
create index recurring_sync_idx on public.recurring (user_id, updated_at);
create index goals_sync_idx on public.goals (user_id, updated_at);
