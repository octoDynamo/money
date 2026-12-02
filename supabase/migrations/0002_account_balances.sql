-- Balance per account, computed from confirmed transactions (never stored).
create view public.account_balances
with (security_invoker = true) as
select
  a.id,
  a.name,
  a.type,
  a.archived,
  (a.opening_balance + coalesce(sum(
    case
      when t.type = 'income' then t.amount
      when t.type = 'expense' then -t.amount
      when t.type = 'transfer' and t.account_id = a.id then -t.amount
      when t.type = 'transfer' and t.to_account_id = a.id then t.amount
    end
  ), 0))::bigint as balance
from public.accounts a
left join public.transactions t
  on (t.account_id = a.id or t.to_account_id = a.id)
  and t.status = 'confirmed'
group by a.id;

grant select on public.account_balances to authenticated;
