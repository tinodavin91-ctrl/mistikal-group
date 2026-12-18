-- Data API access for customer accounts (Neon Managed Better Auth + RLS)
-- Run in the Neon SQL Editor on the production branch, after 001_customer_accounts.sql.
-- Signed-in users may only read and write rows where user_id matches their auth id.

grant usage on schema public to authenticated;

grant select, insert, update, delete
  on public.customer_profiles, public.customer_addresses
  to authenticated;

drop policy if exists customer_profiles_own on public.customer_profiles;
create policy customer_profiles_own
  on public.customer_profiles
  for all
  to authenticated
  using (auth.user_id() = user_id)
  with check (auth.user_id() = user_id);

drop policy if exists customer_addresses_own on public.customer_addresses;
create policy customer_addresses_own
  on public.customer_addresses
  for all
  to authenticated
  using (auth.user_id() = user_id)
  with check (auth.user_id() = user_id);
