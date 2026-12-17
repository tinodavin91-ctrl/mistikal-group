-- Pharmacy, Retail, Wholesale Orders & Prescription Uploads
create table public.pharmacy_orders (
  id uuid primary key default gen_random_uuid(),
  order_code_hash text not null unique check (order_code_hash ~ '^[0-9a-f]{64}$'),
  channel text not null check (channel in ('retail_pharmacy', 'wholesale', 'retail_store')),
  customer_name text not null check (char_length(customer_name) between 2 and 120),
  organization_name text check (organization_name is null or char_length(organization_name) <= 160),
  customer_phone text not null check (char_length(customer_phone) between 7 and 24),
  customer_email text check (customer_email is null or char_length(customer_email) <= 254),
  delivery_method text not null default 'delivery' check (delivery_method in ('delivery', 'pickup')),
  delivery_address text check (delivery_address is null or char_length(delivery_address) <= 250),
  delivery_city text check (delivery_city is null or char_length(delivery_city) <= 100),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 100),
  total_amount numeric(12, 2) not null check (total_amount >= 0),
  currency text not null default 'GHS' check (currency = 'GHS'),
  notes text check (notes is null or char_length(notes) <= 1000),
  attachment_path text,
  status text not null default 'pending' check (status in (
    'pending',
    'confirmed',
    'preparing',
    'dispatched',
    'completed',
    'cancelled'
  )),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.pharmacy_prescriptions (
  id uuid primary key default gen_random_uuid(),
  rx_code_hash text not null unique check (rx_code_hash ~ '^[0-9a-f]{64}$'),
  patient_name text not null check (char_length(patient_name) between 2 and 120),
  patient_phone text not null check (char_length(patient_phone) between 7 and 24),
  notes text check (notes is null or char_length(notes) <= 1000),
  file_path text not null,
  file_name text not null check (char_length(file_name) between 1 and 255),
  file_mime text not null check (file_mime in ('application/pdf', 'image/jpeg', 'image/png')),
  file_size_bytes integer not null check (file_size_bytes between 1 and 10485760),
  status text not null default 'pending_review' check (status in (
    'pending_review',
    'verified',
    'ready_for_dispensing',
    'dispensed',
    'rejected'
  )),
  pharmacist_notes text check (pharmacist_notes is null or char_length(pharmacist_notes) <= 500),
  reviewed_by uuid references auth.users (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.pharmacy_order_audit (
  id bigint generated always as identity primary key,
  entity_type text not null check (entity_type in ('order', 'prescription')),
  entity_id uuid not null,
  action text not null,
  actor_user_id uuid references auth.users (id),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index idx_pharmacy_orders_channel_status on public.pharmacy_orders (channel, status, created_at desc);
create index idx_pharmacy_prescriptions_status on public.pharmacy_prescriptions (status, created_at desc);
create index idx_pharmacy_order_audit_entity on public.pharmacy_order_audit (entity_type, entity_id, created_at desc);

-- Automatically maintain updated_at
create or replace function public.set_pharmacy_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger trg_pharmacy_orders_updated_at
  before update on public.pharmacy_orders
  for each row execute function public.set_pharmacy_updated_at();

create trigger trg_pharmacy_prescriptions_updated_at
  before update on public.pharmacy_prescriptions
  for each row execute function public.set_pharmacy_updated_at();

-- Strict Row Level Security: public reads/writes go only through Edge Functions
alter table public.pharmacy_orders enable row level security;
alter table public.pharmacy_prescriptions enable row level security;
alter table public.pharmacy_order_audit enable row level security;

revoke all on public.pharmacy_orders from anon, authenticated;
revoke all on public.pharmacy_prescriptions from anon, authenticated;
revoke all on public.pharmacy_order_audit from anon, authenticated;

grant select on public.pharmacy_orders to authenticated;
grant select on public.pharmacy_prescriptions to authenticated;
grant select on public.pharmacy_order_audit to authenticated;

grant all on public.pharmacy_orders to service_role;
grant all on public.pharmacy_prescriptions to service_role;
grant all on public.pharmacy_order_audit to service_role;

create policy "Authenticated pharmacy staff can view orders"
  on public.pharmacy_orders
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.diagnostic_staff_roles r
      where r.user_id = (select auth.uid())
        and r.role in ('administrator', 'branch_staff')
    )
  );

create policy "Authenticated pharmacy staff can view prescriptions"
  on public.pharmacy_prescriptions
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.diagnostic_staff_roles r
      where r.user_id = (select auth.uid())
        and r.role in ('administrator', 'branch_staff')
    )
  );

create policy "Authenticated staff can view pharmacy audit logs"
  on public.pharmacy_order_audit
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.diagnostic_staff_roles r
      where r.user_id = (select auth.uid())
        and r.role in ('administrator', 'branch_staff')
    )
  );

-- Private storage bucket for prescription scans and wholesale order lists
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'pharmacy-uploads',
  'pharmacy-uploads',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 10485760,
      allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png'];
