-- Add the second prime owner email to the admin allow-list.
-- Run this in the Neon SQL Editor on the production branch if you already ran 003.
-- Safe to run more than once. Fresh setups can just run the updated 003 file.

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
