-- Per-user settings. For now: the day of the month the salary arrives (starts each budget cycle).
create table public.settings (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  payday smallint check (payday between 1 and 31),
  updated_at timestamptz not null default now()
);

alter table public.settings enable row level security;

create policy "own settings" on public.settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, update on public.settings to authenticated;
