-- Words the app has learned: "taxi" -> Transport. Filled automatically when you save Quick Add items.
create table public.keyword_rules (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  keyword text not null check (length(keyword) between 1 and 60),
  category_id uuid not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, keyword),
  foreign key (category_id, user_id) references public.categories (id, user_id) on delete cascade
);

alter table public.keyword_rules enable row level security;

create policy "own keyword rules" on public.keyword_rules for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.keyword_rules to authenticated;
