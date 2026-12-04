begin;

create table public.cremoo_delivery_visits (
  id uuid primary key,
  started_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  opened_at timestamptz,
  cart_at timestamptz,
  checkout_at timestamptz,
  method text check (method in ('Pix', 'Cartão de crédito')),
  method_at timestamptz
);

create table public.cremoo_delivery_attempts (
  id uuid primary key,
  order_id text not null,
  visit_id uuid,
  method text not null check (method in ('Pix', 'Cartão de crédito')),
  state text not null check (state in ('new', 'starting', 'pending', 'paid', 'failed', 'cancelled', 'expired')),
  environment text check (environment in ('sandbox', 'production')),
  amount bigint not null,
  started_at timestamptz not null default now(),
  pending_at timestamptz,
  changed_at timestamptz not null default now()
);

create index on public.cremoo_delivery_visits (started_at);
create index on public.cremoo_delivery_visits (last_seen);
create index on public.cremoo_delivery_attempts (changed_at);
create index on public.cremoo_delivery_attempts (visit_id) where state = 'paid' and environment = 'production';

alter table public.cremoo_delivery_visits enable row level security;
alter table public.cremoo_delivery_attempts enable row level security;
revoke all on public.cremoo_delivery_visits, public.cremoo_delivery_attempts from public, anon, authenticated;
grant select on public.cremoo_delivery_visits, public.cremoo_delivery_attempts to authenticated, service_role;

create policy delivery_staff_read on public.cremoo_delivery_visits for select to authenticated
  using ((select auth.jwt()) #>> '{app_metadata,cremoo_role}' = 'admin');
create policy delivery_staff_read on public.cremoo_delivery_attempts for select to authenticated
  using ((select auth.jwt()) #>> '{app_metadata,cremoo_role}' = 'admin');

alter publication supabase_realtime add table public.cremoo_delivery_visits, public.cremoo_delivery_attempts;

create function public.cremoo_record_delivery_visit(visit_id uuid, steps jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.cremoo_delivery_visits as visit (id, opened_at, cart_at, checkout_at, method, method_at)
  values (visit_id,
    case when steps ? 'opened' or steps ? 'cart' or steps ? 'checkout' or steps ? 'method' then now() end,
    case when steps ? 'cart' or steps ? 'checkout' or steps ? 'method' then now() end,
    case when steps ? 'checkout' or steps ? 'method' then now() end,
    steps->>'method', case when steps ? 'method' then now() end)
  on conflict (id) do update set
    last_seen = now(), opened_at = coalesce(visit.opened_at, excluded.opened_at),
    cart_at = coalesce(visit.cart_at, excluded.cart_at), checkout_at = coalesce(visit.checkout_at, excluded.checkout_at),
    method = coalesce(excluded.method, visit.method),
    method_at = case when excluded.method is distinct from visit.method and excluded.method is not null
      then excluded.method_at else visit.method_at end;
$$;

-- Keep the payment timeline in the same database transaction as checkout and gateway verification.
create function public.cremoo_sync_delivery_attempts()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.cremoo_delivery_attempts as attempt (id, order_id, visit_id, method, state, environment, amount, pending_at)
  with payment_versions as (
    select version.current_version, order_data->>'id' as order_id,
      order_data #>> '{onlinePayment,id}' as payment_id, order_data->>'visitId' as visit_id,
      order_data->>'method' as method, order_data #>> '{onlinePayment,state}' as state,
      order_data #>> '{onlinePayment,mode}' as environment, order_data->>'total' as amount
    from (values (true, new.data->'orders'), (false, old.data->'orders')) version(current_version, orders)
    cross join lateral jsonb_array_elements(coalesce(version.orders, '[]'::jsonb)) order_data
    where order_data->>'channel' = 'Delivery' and order_data ? 'onlinePayment'
  ), eligible as (
    select order_id, payment_id, visit_id, method, state, environment, amount from payment_versions where current_version
    except
    select order_id, payment_id, visit_id, method, state, environment, amount from payment_versions where not current_version
  )
  select payment_id::uuid, order_id,
    case when visit_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then visit_id::uuid end,
    method, state, case when environment in ('sandbox', 'production') then environment end, amount::bigint,
    case when state = 'pending' then now() end
  from eligible
  where payment_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    and order_id ~ '^[0-9]+$' and amount ~ '^[0-9]{1,16}$'
    and method in ('Pix', 'Cartão de crédito')
    and state in ('new', 'starting', 'pending', 'paid', 'failed', 'cancelled', 'expired')
  on conflict (id) do update set state = excluded.state, environment = coalesce(excluded.environment, attempt.environment),
    pending_at = coalesce(attempt.pending_at, excluded.pending_at), changed_at = now()
  where attempt.state in ('new', 'starting', 'pending') and (attempt.state, attempt.environment)
    is distinct from (excluded.state, coalesce(excluded.environment, attempt.environment));
  return new;
end;
$$;

create trigger cremoo_sync_delivery_attempts after update of data on public.cremoo_shop
for each row when ((old.data->'orders') is distinct from (new.data->'orders'))
execute function public.cremoo_sync_delivery_attempts();

create function public.cremoo_record_delivery_checkout()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.cremoo_record_delivery_visit(new.visit_id, jsonb_build_object('checkout', true, 'method', new.method));
  return new;
end;
$$;

create trigger cremoo_record_delivery_checkout after insert on public.cremoo_delivery_attempts
for each row when (new.visit_id is not null and new.state = 'new')
execute function public.cremoo_record_delivery_checkout();

create function public.cremoo_delivery_activity()
returns jsonb language sql stable set search_path = '' as $$
  with bounds as (
    select date_trunc('day', now(), 'America/Sao_Paulo') as today
  ), visits as (
    select visit.*, exists (select 1 from public.cremoo_delivery_attempts attempt
      where attempt.visit_id = visit.id and attempt.state = 'paid' and attempt.environment = 'production') as converted
    from public.cremoo_delivery_visits visit, bounds where visit.started_at >= bounds.today
  ), attempts as (
    select attempt.* from public.cremoo_delivery_attempts attempt, bounds where attempt.changed_at >= bounds.today
  ), recent as (
    select events.kind, events.at, events.method, null::text as order_id, null::bigint as amount
    from public.cremoo_delivery_visits visit
    cross join lateral (values ('visit', visit.started_at, null::text), ('opened', visit.opened_at, null),
      ('cart', visit.cart_at, null), ('checkout', visit.checkout_at, null), ('method', visit.method_at, visit.method)) events(kind, at, method)
    where visit.last_seen >= now() - interval '1 hour' and events.at >= now() - interval '1 hour'
    union all
    select state, changed_at, method, order_id, amount from attempts
    where environment is distinct from 'sandbox' and (state <> 'paid' or environment = 'production')
      and changed_at >= now() - interval '1 hour'
    union all
    select 'new', started_at, method, order_id, amount from attempts
    where state <> 'new' and environment is distinct from 'sandbox' and started_at >= now() - interval '1 hour'
    union all
    select 'pending', pending_at, method, order_id, amount from attempts
    where state <> 'pending' and environment is distinct from 'sandbox' and pending_at >= now() - interval '1 hour'
  )
  select jsonb_build_object(
    'asOf', now(),
    'active', (select count(*) from public.cremoo_delivery_visits where last_seen >= now() - interval '2 minutes'),
    'sessions', (select count(*) from visits),
    'opened', (select count(*) from visits where opened_at is not null or converted),
    'cart', (select count(*) from visits where cart_at is not null or converted),
    'checkout', (select count(*) from visits where checkout_at is not null or converted),
    'converted', (select count(*) from visits where converted),
    'payments', (select jsonb_agg(jsonb_build_object('method', methods.method,
      'selected', (select count(*) from visits where visits.method = methods.method),
      'pending', totals.pending, 'confirmed', totals.confirmed, 'failed', totals.failed, 'amount', totals.amount) order by methods.position)
      from (values ('Pix', 1), ('Cartão de crédito', 2)) methods(method, position)
      cross join lateral (select count(*) filter (where state in ('new', 'starting', 'pending')) as pending,
        count(*) filter (where state = 'paid' and environment = 'production') as confirmed,
        count(*) filter (where state in ('failed', 'cancelled', 'expired')) as failed,
        coalesce(sum(amount) filter (where state = 'paid' and environment = 'production'), 0) as amount
        from attempts where attempts.method = methods.method and environment is distinct from 'sandbox') totals),
    'activity', (select coalesce(jsonb_agg(to_jsonb(event) order by event.at desc), '[]'::jsonb)
      from (select * from recent order by at desc, kind limit 12) event)
  );
$$;

revoke all on function public.cremoo_record_delivery_visit(uuid, jsonb), public.cremoo_sync_delivery_attempts(),
  public.cremoo_record_delivery_checkout(), public.cremoo_delivery_activity() from public, anon, authenticated;
grant execute on function public.cremoo_record_delivery_visit(uuid, jsonb), public.cremoo_delivery_activity() to service_role;

commit;
