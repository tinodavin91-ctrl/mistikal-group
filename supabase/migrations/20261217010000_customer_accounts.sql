-- Customer accounts: profiles and saved addresses for patients and customers.
-- All customer reads/writes go through the JWT-verified `customer-account` Edge Function,
-- which is scoped to the authenticated user id from Supabase Auth.

create table public.customer_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  phone text not null check (phone ~ '^\+?[0-9\s()-]{7,24}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 40),
  recipient_name text check (
    recipient_name is null or char_length(btrim(recipient_name)) between 2 and 120
  ),
  recipient_phone text check (
    recipient_phone is null or recipient_phone ~ '^\+?[0-9\s()-]{7,24}$'
  ),
  address_line text not null check (char_length(btrim(address_line)) between 3 and 250),
  city text not null check (char_length(btrim(city)) between 2 and 100),
  region text check (region is null or char_length(btrim(region)) between 1 and 100),
  digital_address text check (
    digital_address is null or digital_address ~ '^[A-Z0-9 -]{1,40}$'
  ),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index customer_addresses_user_idx
  on public.customer_addresses (user_id, created_at desc);

-- At most one default address per customer.
create unique index customer_addresses_single_default_idx
  on public.customer_addresses (user_id)
  where is_default;

create or replace function public.set_customer_account_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke all on function public.set_customer_account_updated_at() from public, anon, authenticated;

create trigger customer_profiles_set_updated_at
  before update on public.customer_profiles
  for each row execute function public.set_customer_account_updated_at();

create trigger customer_addresses_set_updated_at
  before update on public.customer_addresses
  for each row execute function public.set_customer_account_updated_at();

-- Defense in depth: cap saved addresses per customer at 10.
create or replace function public.enforce_customer_address_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (
    select count(*)
    from public.customer_addresses
    where user_id = new.user_id
  ) >= 10 then
    raise exception 'A customer account can save at most 10 addresses.';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_customer_address_limit() from public, anon, authenticated;

create trigger customer_addresses_enforce_limit
  before insert on public.customer_addresses
  for each row execute function public.enforce_customer_address_limit();

-- Strict Row Level Security: customers never read or write these tables directly.
-- The service-role Edge Function enforces auth and ownership.
alter table public.customer_profiles enable row level security;
alter table public.customer_addresses enable row level security;

revoke all on public.customer_profiles from anon, authenticated;
revoke all on public.customer_addresses from anon, authenticated;

grant all on public.customer_profiles to service_role;
grant all on public.customer_addresses to service_role;
