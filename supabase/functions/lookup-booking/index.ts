import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const branchNames: Record<string, string> = {
  accra: "Accra — Main Laboratory",
  kumasi: "Kumasi — Ashanti Branch",
  tema: "Tema — Harbour Diagnostics",
  takoradi: "Takoradi — Western Branch",
  tamale: "Tamale — Northern Branch",
};

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Cache-Control": "no-store", "Content-Type": "application/json" },
  });
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);

  let parsedBody: unknown;
  try {
    parsedBody = await request.json();
  } catch {
    return response({ error: "Enter a valid booking code." }, 400);
  }
  if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
    return response({ error: "Enter a valid booking code." }, 400);
  }
  const body = parsedBody as Record<string, unknown>;

  const reference = typeof body.reference === "string" ? body.reference.trim().toUpperCase() : "";
  if (!/^MDG-\d{4}-[A-F0-9]{32}$/.test(reference)) {
    return response({ error: "Enter the full booking code shown when you booked." }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return response({ error: "Results lookup is not configured yet. Please call +233 594 381 777." }, 503);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: booking, error } = await admin
    .from("diagnostic_bookings")
    .select("id, test_name, branch_id, appointment_date, appointment_time, status, result_path")
    .eq("booking_code_hash", await sha256(reference))
    .maybeSingle();

  if (error) return response({ error: "We could not check this booking right now. Please try again." }, 500);
  if (!booking) return response({ error: "No booking was found for that code." }, 404);

  const { error: auditError } = await admin.from("diagnostic_booking_audit_events").insert({
    booking_id: booking.id,
    actor_type: "patient",
    action: booking.status === "results_ready" ? "patient_result_access" : "patient_booking_lookup",
    from_status: booking.status,
    to_status: booking.status,
  });
  if (auditError) return response({ error: "We could not securely record this access. Please try again later." }, 500);

  let resultUrl: string | null = null;
  if (booking.status === "results_ready" && booking.result_path) {
    const { data: signedResult, error: signedUrlError } = await admin.storage
      .from("diagnostic-results")
      .createSignedUrl(booking.result_path, 600);
    if (signedUrlError) {
      return response({ error: "Your result is ready, but could not be opened. Please call your branch." }, 500);
    }
    resultUrl = signedResult.signedUrl;
  }

  return response({
    test: booking.test_name,
    branch: branchNames[booking.branch_id],
    appointmentDate: booking.appointment_date,
    appointmentTime: booking.appointment_time,
    status: booking.status,
    resultUrl,
  });
});
