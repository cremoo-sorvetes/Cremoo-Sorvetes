begin;

create table if not exists public.cremoo_shop (
  id integer primary key check (id = 1),
  revision integer not null default 0 check (revision >= 0),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object')
);
insert into public.cremoo_shop (id) values (1) on conflict (id) do nothing;

create table if not exists public.cremoo_gateway (
  kind text not null check (kind in ('config', 'delivery', 'deposit')),
  id text not null,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  primary key (kind, id)
);

alter table public.cremoo_shop enable row level security;
alter table public.cremoo_gateway enable row level security;
revoke all on public.cremoo_shop, public.cremoo_gateway from public, anon, authenticated;
grant select, insert, update, delete on public.cremoo_shop, public.cremoo_gateway to service_role;

commit;
