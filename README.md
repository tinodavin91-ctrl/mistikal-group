# Mistikal Group

## Diagnostics bookings and patient results

Diagnostics bookings are stored in Supabase, not sent to the corporate email inbox. Each booking is routed to its selected branch with a `pending` status. Staff with the appropriate branch role can approve or reject it. A lab technician records a QC pass/fail, instrument and control lot, then uploads a PDF for review. The latest QC run must be a pass and precede the upload; a later QC failure or newer QC pass blocks release until the report is re-submitted. A different authorised result verifier must open and release the report before the patient can retrieve it with the booking code. Queue reads, QC runs, booking status transitions and result access are recorded in the booking audit table.

The patient sees the booking code once after successful submission. The code is a private access token: patients should save it and not share it. The database stores only its SHA-256 hash. Result links expire after ten minutes.

Applying the result-review migration moves previously published, unverified booking PDFs back to `result_pending_review`. Those files are withheld from patients until a different authorised verifier reviews and releases them.

### Supabase setup

1. Create a Supabase project and install the Supabase CLI.
2. Link this repository to the project, then apply the schema:
   ```sh
   supabase link --project-ref YOUR_PROJECT_REF
   supabase db push
   ```
3. Deploy the public booking and lookup functions, and the authenticated staff function:
   ```sh
   supabase functions deploy create-booking --no-verify-jwt
   supabase functions deploy lookup-booking --no-verify-jwt
   supabase functions deploy manage-booking
   ```
   The functions use the project-provided service-role secret on the server. Never place the service-role key in website files.
4. Set `url` and the project's **publishable/anon key** in `diagnostics-config.js`. That key is intended for browser use; Row Level Security and the Edge Functions enforce access.
5. Create individual staff users in Supabase Authentication. Disable public sign-up. Assign each staff user's Auth UUID to exactly one branch in the SQL editor. Existing branch assignments are backfilled with the `branch_staff` role by the result-review migration:
   ```sql
   insert into public.diagnostic_branch_staff (user_id, branch_id)
   values ('AUTH_USER_UUID', 'accra')
   on conflict (user_id) do update set branch_id = excluded.branch_id;

   insert into public.diagnostic_staff_roles (user_id, role, branch_id)
   values
     ('AUTH_USER_UUID', 'branch_staff', 'accra'),
     ('TECHNICIAN_USER_UUID', 'lab_technician', 'accra'),
     ('VERIFIER_USER_UUID', 'result_verifier', 'accra')
   on conflict (user_id, role, branch_id) do nothing;
   ```
   Branch IDs are `accra`, `kumasi`, `tema`, `takoradi`, and `tamale`. Assign only the roles each account needs. A verifier must be a different user from the person who uploaded that report. Repeat branch and role assignments for each staff account.
6. Publish the site over HTTPS. Staff sign in through the “Laboratory branch staff” panel on the Diagnostics page.

Until Supabase is configured and the migration and functions are deployed, booking, results lookup, and branch staff sign-in remain unavailable and display a support message. Booking codes are shown on-screen only; patients must save the code themselves.

The provider diagnostics dashboard is not connected to this booking workflow and intentionally displays no sample records. Its lab orders, prescriptions, patient records, inventory, partner results, and analytics views remain unavailable until their live data sources are implemented. The branch booking portal supports the booking, manual QC, secure report upload, and separate-verifier release workflow described above, but requires Supabase configuration and deployment before staff can use it. Analyser-specific QC validation, reagent inventory deductions, and real-time notifications have not yet been implemented or deployed. Do not treat this booking flow as a production laboratory information system.


## Pharmacy, Retail & Wholesale Orders + Prescriptions

Pharmacy orders (`retail_pharmacy`, `wholesale`, `retail_store`) and prescription uploads use the same Supabase project configured in `diagnostics-config.js`:

- Migration: `supabase/migrations/20261217000000_pharmacy_retail_orders.sql` (`pharmacy_orders`, `pharmacy_prescriptions`, `pharmacy_order_audit`, and private `pharmacy-uploads` storage bucket)
- Edge Functions:
  ```sh
  supabase functions deploy create-order --no-verify-jwt
  supabase functions deploy submit-prescription --no-verify-jwt
  supabase functions deploy lookup-order --no-verify-jwt
  supabase functions deploy manage-pharmacy
  ```
- Client helper: `pharmacy-orders.js`, wired into `retail-pharmacy.html`, `wholesale.html`, and `prescription-pharmacy.html`.

## Patient & customer accounts

Customers and patients can create an email/password account, keep a profile, and save up to 10 delivery addresses. This first version stores the profile and saved addresses; diagnostics bookings, pharmacy, retail, and wholesale orders are still tracked with their booking or order reference codes until those records are linked to customer accounts.

### Files

- Neon schema: `neon/001_customer_accounts.sql` (`customer_profiles`, `customer_addresses`)
- Neon RLS policies: `neon/002_data_api_policies.sql` (signed-in users can only access rows where the JWT `sub` claim matches `user_id`)
- Client: `account.html` (access options gate + signed-in dashboard), `login.html` / `signup.html` (dedicated auth pages), shared `auth-pages.mjs`, `account.css`, `account.mjs`, gateway sign-up modal on `index.html` (`gateway-signup.mjs`), and the reusable `customer-account.mjs` helper (Neon Managed Better Auth email/password + Neon Data API)
- Configuration: `window.MISTIKAL_NEON_CONFIG` in `diagnostics-config.js` (`authUrl` and `dataApiUrl`)
- Policy rules: `supabase/functions/_shared/customer-account-policy.mjs`
- Tests: `tests/customer-account-policy.test.mjs`, `tests/owner-access.test.mjs` (`node --test tests/*.test.mjs`)
- Owner admin: `neon/003_admin_dashboard.sql`, `neon/004_add_second_owner.sql`, `neon/005_fix_data_api_rls.sql`, `admin.html`, `admin.css`, `admin.mjs`, and shared owner routing helpers in `owner-access.mjs`

### Setup (Neon)

1. In the Neon project, enable **Managed Better Auth** with **Sign-in with Email** enabled.
2. In the Neon SQL Editor on the production branch, run the SQL files in order: `neon/001_customer_accounts.sql`, `neon/002_data_api_policies.sql`, `neon/003_admin_dashboard.sql`, `neon/005_fix_data_api_rls.sql` (and `neon/004_add_second_owner.sql` only if you ran an older version of `003` before the second owner email was added).
3. Enable the **Data API** for the branch with Neon Auth as the JWT provider and public schema access granted.
4. In the Neon Console under **Auth → Configuration → Domains**, add the site origin (for example `https://tinodavin91-ctrl.github.io`). Sign-up and sign-in requests from origins not on this list are rejected with `INVALID_ORIGIN`.
5. Copy the Auth URL (ending in `/auth`) and Data API URL (ending in `/rest/v1`) from the Neon Console into `window.MISTIKAL_NEON_CONFIG` in `diagnostics-config.js`. These are public client endpoints; no database password or secret key is ever placed in website files.
6. In **Settings → Better Auth**, leave **Verify at Sign-up** OFF if you want people signed in immediately after creating an account. If you turn it on, the shared Neon email provider sends a 6-digit code (not a link); verification links require a custom SMTP provider, and the site needs a code-entry step to complete verification.

### Access model

- Both customer tables have Row Level Security enabled. Authenticated users may only read and write rows where `user_id` equals the JWT `sub` claim, read through `public.request_jwt_claims()`; anonymous requests have no access. This reads the request claims directly because Neon's internal `auth` schema is not readable by the `authenticated` API role.
- The browser calls the Neon Data API directly with the signed-in user's token, so no separate account server or service-role secret exists.
- Every account keeps at most one default address (unique partial index), and a database trigger enforces the 10-address limit.
- The client still validates profile and address input with the shared policy module, and always scopes queries to the signed-in user id; it never accepts a user id from the request body.
- If `diagnostics-config.js` is missing the Neon URLs, the account pages show a support message and disable sign-up/sign-in until setup is complete.
- Signed-out visitors to `account.html` first see access options: sign in, create an account, or continue without an account (diagnostics booking/result lookup and pharmacy, prescription, and wholesale order pages). The dashboard only appears after authentication.

## Prime owner admin dashboard

The owner accounts for `ntiriaddoemmanuel@gmail.com` and `tinodavin91@gmail.com` are sent to `admin.html` after sign-in or sign-up instead of the customer dashboard. Other customer accounts are sent to `account.html`, and any signed-in non-owner who opens `admin.html` directly is redirected away.

1. In the Neon SQL Editor on the production branch, run `neon/003_admin_dashboard.sql` after `001` and `002`, then run `neon/005_fix_data_api_rls.sql`. This adds owner-only RLS policies for all customer profiles and saved addresses, the owner-only `admin_customers` directory view, and the admin-managed tables for products, orders, diagnostics branches/tests/bookings, and site content. It also seeds starter catalogue, orders, bookings, branches, tests, and website copy when each table is empty. If you already ran `003`, just run `neon/005_fix_data_api_rls.sql` — it switches the customer and owner policies to direct JWT claims so the Data API role no longer needs access to Neon's internal `auth` schema. If you already ran an earlier version of `003` before `tinodavin91@gmail.com` was added, also run `neon/004_add_second_owner.sql`.
2. Sign in at `login.html` (or create the account at `signup.html`) using either owner email. The browser redirects to `admin.html`.
3. Use the sidebar to manage patients and their saved addresses, orders, products, diagnostics bookings/tests/branches, and website content. If the page shows a "Database setup needed" banner, run `neon/003_admin_dashboard.sql` and `neon/005_fix_data_api_rls.sql` in the Neon SQL Editor, then press **Refresh**.

Owner access is enforced by Neon RLS, not just by the page redirect: every owner policy checks the verified Better Auth JWT email claim through `public.is_owner_admin()`. A different signed-in user receives no admin rows from the Data API even if they open `admin.html` manually.

The admin tables are the live source for the dashboard. The public pharmacy, retail, and diagnostics pages still use their existing sample/static content until those pages are wired to read from these tables.
