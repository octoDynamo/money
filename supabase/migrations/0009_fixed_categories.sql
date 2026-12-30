-- 0009: fixed-cost categories (rent, loan, school fees…). Their expenses are left out of daily
-- averages, and their usual amount is set aside until paid each cycle.
alter table public.categories add column if not exists fixed boolean not null default false;

update public.schema_meta set version = 9;
