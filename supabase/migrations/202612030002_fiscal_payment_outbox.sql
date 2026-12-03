begin;

create table if not exists public.cremoo_fiscal_payments (
  order_id text primary key,
  channel text not null check (channel in ('PDV', 'Delivery')),
  confirmed_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'retry', 'blocked', 'authorized', 'closed')),
  environment text check (environment in ('homologation', 'production')),
  issuer text,
  lease_until timestamptz not null default '-infinity',
  lease_id uuid,
  document jsonb
);

alter table public.cremoo_fiscal_payments enable row level security;
revoke all on public.cremoo_fiscal_payments from public, anon, authenticated;
grant select, update on public.cremoo_fiscal_payments to service_role;

create index if not exists cremoo_fiscal_pending_idx
on public.cremoo_fiscal_payments (confirmed_at)
where status in ('pending', 'retry');

create or replace function public.cremoo_queue_fiscal_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.cremoo_fiscal_payments (order_id, channel)
  with orders_by_version as (
    select true as current_version, value as order_data
    from jsonb_array_elements(coalesce(new.data->'orders', '[]'::jsonb))
    union all
    select false as current_version, value as order_data
    from jsonb_array_elements(coalesce(old.data->'orders', '[]'::jsonb))
  ),
  confirmed_orders as (
    select current_version, order_data->>'id' as order_id, order_data->>'channel' as channel
    from orders_by_version
    where order_data->>'id' ~ '^[0-9]+$'
      and (
        (order_data->>'channel' = 'PDV' and order_data->>'status' = 'Concluído')
        or (order_data->>'channel' = 'Delivery' and order_data #>> '{onlinePayment,state}' = 'paid')
      )
  )
  (
    select order_id, channel from confirmed_orders where current_version
    except
    select order_id, channel from confirmed_orders where not current_version
  )
  on conflict (order_id) do nothing;
  return new;
end;
$$;

revoke all on function public.cremoo_queue_fiscal_payment() from public, anon, authenticated;

drop trigger if exists cremoo_queue_fiscal_payment on public.cremoo_shop;
create trigger cremoo_queue_fiscal_payment
after update of data on public.cremoo_shop
for each row
when ((old.data->'orders') is distinct from (new.data->'orders'))
execute function public.cremoo_queue_fiscal_payment();

commit;
