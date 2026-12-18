-- Data API access for customer accounts (Neon Managed Better Auth + RLS)
-- Run in the Neon SQL Editor on the production branch, after 001_customer_accounts.sql.
-- Signed-in users may only read and write rows where user_id matches their auth id.

grant usage on schema public to authenticated;

-- Neon's internal auth schema is not readable by the API role, so read the
-- PostgREST-compatible JWT claims that the Data API exposes to Postgres.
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

grant select, insert, update, delete
  on public.customer_profiles, public.customer_addresses
  to authenticated;

drop policy if exists customer_profiles_own on public.customer_profiles;
create policy customer_profiles_own
  on public.customer_profiles
  for all
  to authenticated
  using ((public.request_jwt_claims() ->> 'sub') = user_id)
  with check ((public.request_jwt_claims() ->> 'sub') = user_id);

drop policy if exists customer_addresses_own on public.customer_addresses;
create policy customer_addresses_own
  on public.customer_addresses
  for all
  to authenticated
  using ((public.request_jwt_claims() ->> 'sub') = user_id)
  with check ((public.request_jwt_claims() ->> 'sub') = user_id);
