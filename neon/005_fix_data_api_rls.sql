-- Fix Data API RLS for customer and owner access.
-- Run in the Neon SQL Editor on the production branch after 001-004.
-- Safe to run more than once.
--
-- Neon's internal `auth` schema is owned by the platform and is not readable by
-- the `authenticated` API role, so policies must not call auth.user_id()/auth.session().
-- Instead we read the JWT claims that the Data API exposes to Postgres.

create or replace function public.request_jwt_claims()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when nullif(current_setting('request.jwt.claims', true), '') is not null
      then current_setting('request.jwt.claims', true)::jsonb
    else jsonb_strip_nulls(jsonb_build_object(
      'sub', nullif(current_setting('request.jwt.claim.sub', true), ''),
      'email', nullif(current_setting('request.jwt.claim.email', true), '')
    ))
  end;
$$;

grant execute on function public.request_jwt_claims() to authenticated;

create or replace function public.is_owner_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select lower(coalesce(public.request_jwt_claims() ->> 'email', '')) in (
    'ntiriaddoemmanuel@gmail.com',
    'tinodavin91@gmail.com'
  );
$$;

grant execute on function public.is_owner_admin() to authenticated;

-- Customers may only read and write their own profile.
drop policy if exists customer_profiles_own on public.customer_profiles;
create policy customer_profiles_own
  on public.customer_profiles
  for all
  to authenticated
  using ((public.request_jwt_claims() ->> 'sub') = user_id)
  with check ((public.request_jwt_claims() ->> 'sub') = user_id);

-- Customers may only read and write their own saved addresses.
drop policy if exists customer_addresses_own on public.customer_addresses;
create policy customer_addresses_own
  on public.customer_addresses
  for all
  to authenticated
  using ((public.request_jwt_claims() ->> 'sub') = user_id)
  with check ((public.request_jwt_claims() ->> 'sub') = user_id);
