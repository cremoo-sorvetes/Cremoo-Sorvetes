begin;

create table if not exists public.cremoo_referral_clicks (
  code uuid not null,
  visit_id uuid not null,
  clicked_at timestamptz not null default now(),
  primary key (code, visit_id)
);
create index if not exists cremoo_referral_clicks_code_at
  on public.cremoo_referral_clicks (code, clicked_at);
alter table public.cremoo_referral_clicks enable row level security;
revoke all on public.cremoo_referral_clicks from public, anon, authenticated;
grant select, insert on public.cremoo_referral_clicks to service_role;

create or replace function public.cremoo_referral_click_days(referral_code uuid, from_day date)
returns table (day date, clicks bigint) language sql stable set search_path = '' as $$
  select (hit.clicked_at at time zone 'America/Sao_Paulo')::date, count(*)
  from public.cremoo_referral_clicks hit
  where hit.code = referral_code
    and hit.clicked_at >= (from_day::timestamp at time zone 'America/Sao_Paulo')
  group by 1;
$$;
revoke all on function public.cremoo_referral_click_days(uuid, date) from public, anon, authenticated;
grant execute on function public.cremoo_referral_click_days(uuid, date) to service_role;

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Configure partner_withdrawals_url (the production site origin) and
-- partner_withdrawals_secret (the Vercel CRON_SECRET) in Supabase Vault.
select cron.schedule('mooberry-partner-withdrawals', '*/5 * * * *', $job$
  select net.http_get(
    url := rtrim(site.decrypted_secret, '/') || '/api/partners?withdrawals=cron',
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret.decrypted_secret),
    timeout_milliseconds := 20000
  )
  from vault.decrypted_secrets site, vault.decrypted_secrets secret
  where site.name = 'partner_withdrawals_url' and secret.name = 'partner_withdrawals_secret'
    and site.decrypted_secret like 'https://%';
$job$);

commit;
