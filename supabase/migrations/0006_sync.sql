-- Local-first sync: every row gets a server-set updated_at (the sync cursor) and a soft-delete marker.

alter table public.accounts add column updated_at timestamptz not null default now(), add column deleted_at timestamptz;
alter table public.categories add column updated_at timestamptz not null default now(), add column deleted_at timestamptz;
alter table public.transactions add column updated_at timestamptz not null default now(), add column deleted_at timestamptz;
alter table public.keyword_rules add column deleted_at timestamptz;
alter table public.settings add column deleted_at timestamptz;

-- The server clock decides updated_at, so a phone with a wrong clock can't break the sync cursor.
create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin 
  new.updated_at := clock_timestamp();
  return new;
end $$;

create trigger touch before insert or update on public.accounts for each row execute function public.touch_updated_at();
create trigger touch before insert or update on public.categories for each row execute function public.touch_updated_at();
create trigger touch before insert or update on public.transactions for each row execute function public.touch_updated_at();
create trigger touch before insert or update on public.keyword_rules for each row execute function public.touch_updated_at();
create trigger touch before insert or update on public.settings for each row execute function public.touch_updated_at();

create index accounts_sync_idx on public.accounts (user_id, updated_at);
create index categories_sync_idx on public.categories (user_id, updated_at);
create index transactions_sync_idx on public.transactions (user_id, updated_at);
create index keyword_rules_sync_idx on public.keyword_rules (user_id, updated_at);

-- Names only need to be unique among rows that aren't deleted, so you can re-create "Cash" after deleting it.
alter table public.accounts drop constraint accounts_user_id_name_key;
alter table public.categories drop constraint categories_user_id_name_key;
create unique index accounts_name_live_idx on public.accounts (user_id, name) where deleted_at is null;
create unique index categories_name_live_idx on public.categories (user_id, name) where deleted_at is null;
