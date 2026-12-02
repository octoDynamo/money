-- Run ONCE in the Supabase SQL Editor after deploying the "notify" function.
-- Replace PASTE_CRON_SECRET with the same CRON_SECRET you set with `supabase secrets set`.
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- The secret lives in Supabase Vault (encrypted), not in the job text.
select vault.create_secret('PASTE_CRON_SECRET', 'flouss_cron_secret');

-- Every day at 08:00 UTC = 09:00 in Morocco.
select cron.schedule('flouss-daily-alerts', '0 8 * * *', $$
  select net.http_post(
    url := 'https://lloojlsqimxogjlnijko.supabase.co/functions/v1/notify',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'flouss_cron_secret')
    ),
    body := '{}'::jsonb
  )
$$);

-- To check later:   select * from cron.job_run_details order by start_time desc limit 5;
-- To stop alerts:   select cron.unschedule('flouss-daily-alerts');
