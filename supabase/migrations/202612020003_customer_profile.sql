begin;

create table if not exists public.cremoo_customer_codes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code integer generated always as identity (start with 1 minvalue 0 maxvalue 9999 no cycle),
  unique (code),
  check (code between 0 and 9999)
);

alter table public.cremoo_customer_codes enable row level security;
revoke all on public.cremoo_customer_codes from public, anon, authenticated;
grant select on public.cremoo_customer_codes to service_role;

create or replace function public.cremoo_assign_customer_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.cremoo_customer_codes (user_id) values (new.id);
  return new;
end;
$$;
revoke all on function public.cremoo_assign_customer_code() from public, anon, authenticated;

drop trigger if exists cremoo_assign_customer_code on auth.users;
create trigger cremoo_assign_customer_code
after insert on auth.users
for each row execute function public.cremoo_assign_customer_code();

insert into public.cremoo_customer_codes (user_id)
select users.id from auth.users as users
where not exists (
  select 1 from public.cremoo_customer_codes as codes where codes.user_id = users.id
)
order by users.created_at, users.id;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cremoo-avatars', 'cremoo-avatars', false, 524288, array['image/jpeg'])
on conflict (id) do nothing;

drop policy if exists "Cremoo read own avatar" on storage.objects;
create policy "Cremoo read own avatar" on storage.objects
for select to authenticated
using (bucket_id = 'cremoo-avatars' and name = (select auth.uid())::text || '/avatar.jpg');

drop policy if exists "Cremoo upload own avatar" on storage.objects;
create policy "Cremoo upload own avatar" on storage.objects
for insert to authenticated
with check (bucket_id = 'cremoo-avatars' and name = (select auth.uid())::text || '/avatar.jpg');

drop policy if exists "Cremoo replace own avatar" on storage.objects;
create policy "Cremoo replace own avatar" on storage.objects
for update to authenticated
using (bucket_id = 'cremoo-avatars' and name = (select auth.uid())::text || '/avatar.jpg')
with check (bucket_id = 'cremoo-avatars' and name = (select auth.uid())::text || '/avatar.jpg');

commit;
