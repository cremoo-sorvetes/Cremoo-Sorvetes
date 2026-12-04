begin;

create table public.cremoo_fiscal_receipt_emails (
  order_id text primary key references public.cremoo_fiscal_payments(order_id),
  status text not null default 'pending' check (status in ('pending', 'retry', 'review', 'sent')),
  next_attempt_at timestamptz not null default now(),
  lease_until timestamptz not null default '-infinity',
  lease_id uuid,
  submitted_at timestamptz,
  payload jsonb,
  sent_at timestamptz,
  provider_id text,
  message text
);

create index cremoo_fiscal_receipt_emails_due
on public.cremoo_fiscal_receipt_emails(next_attempt_at) where status in ('pending', 'retry');

alter table public.cremoo_fiscal_receipt_emails enable row level security;
revoke all on public.cremoo_fiscal_receipt_emails from public, anon, authenticated;
grant select, update on public.cremoo_fiscal_receipt_emails to service_role;

create function public.cremoo_queue_fiscal_receipt_email()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.cremoo_fiscal_receipt_emails (order_id) values (new.order_id)
  on conflict (order_id) do nothing;
  return new;
end;
$$;

revoke all on function public.cremoo_queue_fiscal_receipt_email() from public, anon, authenticated;
create trigger cremoo_queue_fiscal_receipt_email
after insert or update of status, environment on public.cremoo_fiscal_payments
for each row when (new.status = 'authorized' and new.channel = 'Delivery' and new.environment = 'production')
execute function public.cremoo_queue_fiscal_receipt_email();

commit;
