-- Customer accounts for Neon (Managed Better Auth)
-- Run in the Neon SQL Editor on the production branch.
-- user_id is the Managed Better Auth user id (text), not a Supabase UUID.

create table if not exists public.customer_profiles (
  user_id text primary key check (char_length(user_id) between 1 and 255),
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  phone text not null check (phone ~ '^\+?[0-9\s()-]{7,24}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id text not null check (char_length(user_id) between 1 and 255),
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

create index if not exists customer_addresses_user_idx
  on public.customer_addresses (user_id, created_at desc);

-- At most one default address per customer.
create unique index if not exists customer_addresses_single_default_idx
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

drop trigger if exists customer_profiles_set_updated_at on public.customer_profiles;
create trigger customer_profiles_set_updated_at
  before update on public.customer_profiles
  for each row execute function public.set_customer_account_updated_at();

drop trigger if exists customer_addresses_set_updated_at on public.customer_addresses;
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

drop trigger if exists customer_addresses_enforce_limit on public.customer_addresses;
create trigger customer_addresses_enforce_limit
  before insert on public.customer_addresses
  for each row execute function public.enforce_customer_address_limit();

-- No direct client access. Only the account function (database owner) reads/writes.
alter table public.customer_profiles enable row level security;
alter table public.customer_addresses enable row level security;
