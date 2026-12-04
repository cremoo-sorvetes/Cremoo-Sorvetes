begin;

-- Each page has its own connection so closing one tab cannot hide another.
create table public.cremoo_delivery_presence (
  connection_id uuid primary key,
  visit_id uuid not null,
  event_sequence integer not null check (event_sequence > 0),
  visible boolean not null,
  expires_at timestamptz not null
);

create index on public.cremoo_delivery_presence (expires_at);
alter table public.cremoo_delivery_presence enable row level security;
revoke all on public.cremoo_delivery_presence from public, anon, authenticated;
grant select on public.cremoo_delivery_presence to authenticated, service_role;
grant delete on public.cremoo_delivery_presence to service_role;
create policy delivery_staff_read on public.cremoo_delivery_presence for select to authenticated
  using ((select auth.jwt()) #>> '{app_metadata,cremoo_role}' = 'admin');
alter publication supabase_realtime add table public.cremoo_delivery_presence;

create function public.cremoo_record_delivery_presence(visit_id uuid, connection_id uuid, event_sequence integer, visible boolean)
returns void language sql security definer set search_path = '' as $$
  insert into public.cremoo_delivery_visits (id)
  select visit_id where visible
  on conflict (id) do nothing;

  insert into public.cremoo_delivery_presence as presence (connection_id, visit_id, event_sequence, visible, expires_at)
  values (connection_id, visit_id, event_sequence, visible, statement_timestamp() + interval '35 seconds')
  on conflict on constraint cremoo_delivery_presence_pkey do update set
    visit_id = excluded.visit_id, event_sequence = excluded.event_sequence,
    visible = excluded.visible, expires_at = excluded.expires_at
  where presence.event_sequence < excluded.event_sequence;
$$;

revoke all on function public.cremoo_record_delivery_presence(uuid, uuid, integer, boolean) from public, anon, authenticated;
grant execute on function public.cremoo_record_delivery_presence(uuid, uuid, integer, boolean) to service_role;

create or replace function public.cremoo_delivery_activity()
returns jsonb language sql stable set search_path = '' as $$
  with bounds as (
    select date_trunc('day', now(), 'America/Sao_Paulo') as today
  ), visible_visits as (
    select visit_id, max(expires_at) as expires_at from public.cremoo_delivery_presence
    where visible and expires_at > now() group by visit_id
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
    'active', (select count(*) from visible_visits),
    'presenceExpiresAt', (select min(expires_at) from visible_visits),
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

commit;
