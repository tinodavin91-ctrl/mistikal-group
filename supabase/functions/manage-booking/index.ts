import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const branches = new Set(["accra", "kumasi", "tema", "takoradi", "tamale"]);

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Cache-Control": "no-store", "Content-Type": "application/json" },
  });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const authorization = request.headers.get("Authorization");
  if (!supabaseUrl || !serviceRoleKey || !anonKey || !authorization) {
    return response({ error: "Branch staff access is not configured." }, 401);
  }

  const token = authorization.replace(/^Bearer\s+/i, "");
  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) return response({ error: "Please sign in again." }, 401);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: staff, error: staffError } = await admin
    .from("diagnostic_branch_staff")
    .select("branch_id")
    .eq("user_id", authData.user.id)
    .maybeSingle();
  if (staffError) return response({ error: "Your branch access could not be verified." }, 500);
  if (!staff || !branches.has(staff.branch_id)) return response({ error: "No laboratory branch is assigned to this account." }, 403);

  let parsedBody: unknown;
  try {
    parsedBody = await request.json();
  } catch {
    return response({ error: "The requested booking action is invalid." }, 400);
  }
  if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
    return response({ error: "The requested booking action is invalid." }, 400);
  }
  const body = parsedBody as Record<string, unknown>;

  const bookingId = typeof body.booking_id === "string" ? body.booking_id : "";
  const action = typeof body.action === "string" ? body.action : "";
  if (!/^[0-9a-f-]{36}$/i.test(bookingId)) return response({ error: "The booking identifier is invalid." }, 400);
  if (!["approve", "reject", "publish_result"].includes(action)) {
    return response({ error: "Choose a valid booking action." }, 400);
  }

  const { data: booking, error: bookingError } = await admin
    .from("diagnostic_bookings")
    .select("id, branch_id, status")
    .eq("id", bookingId)
    .maybeSingle();
  if (bookingError) return response({ error: "The booking could not be loaded." }, 500);
  if (!booking || booking.branch_id !== staff.branch_id) {
    return response({ error: "This booking is not assigned to your branch." }, 404);
  }

  let nextStatus: string;
  const update: Record<string, string> = {};
  if (action === "approve" || action === "reject") {
    if (booking.status !== "pending") return response({ error: "This booking has already been reviewed." }, 409);
    nextStatus = action === "approve" ? "approved" : "rejected";
  } else {
    if (booking.status !== "approved") {
      return response({ error: "Only an approved booking can have a result published." }, 409);
    }
    const resultPath = typeof body.result_path === "string" ? body.result_path : "";
    const expectedPath = `${staff.branch_id}/${booking.id}/report.pdf`;
    if (resultPath !== expectedPath) return response({ error: "The report path is invalid." }, 400);

    const { data: files, error: fileError } = await admin.storage
      .from("diagnostic-results")
      .list(`${staff.branch_id}/${booking.id}`, { limit: 20 });
    if (fileError) return response({ error: "The uploaded report could not be verified." }, 500);
    if (!files.some((file) => file.name === "report.pdf")) {
      return response({ error: "Upload the PDF report before publishing it." }, 400);
    }

    nextStatus = "results_ready";
    update.result_path = resultPath;
  }

  update.status = nextStatus;
  const { data: updated, error: updateError } = await admin
    .from("diagnostic_bookings")
    .update(update)
    .eq("id", booking.id)
    .eq("branch_id", staff.branch_id)
    .eq("status", booking.status)
    .select("id")
    .maybeSingle();
  if (updateError) return response({ error: "The booking could not be updated. Please refresh and try again." }, 500);
  if (!updated) return response({ error: "This booking changed while you were reviewing it. Refresh the queue." }, 409);

  return response({ status: nextStatus });
});
