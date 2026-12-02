-- Two-level categories: a category with parent_id is a sub (Food › Breakfast).
alter table public.categories add column parent_id uuid;

alter table public.categories
  add constraint categories_parent_fkey foreign key (parent_id, user_id)
    references public.categories (id, user_id) on delete set null (parent_id),
  add constraint categories_not_own_parent check (parent_id is null or parent_id <> id);

-- Keep the tree two levels deep: a parent can't itself have a parent, and a parent can't become a sub.
create function public.categories_two_levels() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.parent_id is null then return new; end if;
  if exists (select 1 from public.categories where id = new.parent_id and parent_id is not null) then
    raise exception 'A subcategory cannot have its own subcategories';
  end if;
  if exists (select 1 from public.categories where parent_id = new.id) then
    raise exception 'This category has subcategories, so it cannot move under another one';
  end if;
  return new;
end $$;

create trigger categories_two_levels
  before insert or update of parent_id on public.categories
  for each row execute function public.categories_two_levels();
