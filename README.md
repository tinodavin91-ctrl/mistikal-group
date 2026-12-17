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
