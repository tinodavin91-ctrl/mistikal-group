import { createClient } from "npm:@supabase/supabase-js@2";
import {
  canManageBookingAction,
  canVerifyBookingResult,
  getBookingTransition,
} from "../_shared/diagnostics-booking-policy.mjs";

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

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);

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
  const action = typeof body.action === "string" ? body.action : "";
  const validActions = [
    "load_queue",
    "approve",
    "reject",
    "record_qc",
    "submit_result",
    "resubmit_result",
    "get_pending_result",
    "verify_result",
  ];
  if (!validActions.includes(action)) return response({ error: "Choose a valid booking action." }, 400);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const authorization = request.headers.get("Authorization");
  const bearer = authorization?.match(/^Bearer\s+(.+)$/i);
  if (!supabaseUrl || !serviceRoleKey || !anonKey || !bearer) {
    return response({ error: "Branch staff access is not configured." }, 401);
  }

  const token = bearer[1];
  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) return response({ error: "Please sign in again." }, 401);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: assignment, error: assignmentError } = await admin
    .from("diagnostic_branch_staff")
    .select("branch_id")
    .eq("user_id", authData.user.id)
    .maybeSingle();
  if (assignmentError) return response({ error: "Your branch access could not be verified." }, 500);
  if (!assignment || !branchNames[assignment.branch_id]) {
    return response({ error: "No laboratory branch is assigned to this account." }, 403);
  }

  const { data: roleRows, error: roleError } = await admin
    .from("diagnostic_staff_roles")
    .select("role")
    .eq("user_id", authData.user.id)
    .eq("branch_id", assignment.branch_id);
  if (roleError) return response({ error: "Your laboratory permissions could not be verified." }, 500);
  const roles = (roleRows || []).map((row) => row.role);
  if (!canManageBookingAction(roles, action)) {
    return response({ error: "Your account is not permitted to perform this action." }, 403);
  }

  if (action === "load_queue") {
    const { data: bookings, error: queueError } = await admin
      .from("diagnostic_bookings")
      .select("id, patient_name, patient_phone, patient_email, test_name, branch_id, appointment_date, appointment_time, collection_type, collection_address, status, created_at, result_uploaded_by, result_uploaded_at")
      .eq("branch_id", assignment.branch_id)
      .order("created_at", { ascending: false })
      .limit(100);
    if (queueError || !bookings) {
      return response({ error: "The branch queue could not be loaded. Please refresh and try again." }, 500);
    }

    if (bookings.length) {
      const { error: auditError } = await admin.from("diagnostic_booking_audit_events").insert(
        bookings.map((booking) => ({
          booking_id: booking.id,
          actor_user_id: authData.user.id,
          actor_type: "staff",
          action: "staff_view",
          from_status: booking.status,
          to_status: booking.status,
          metadata: { branch_id: assignment.branch_id },
        })),
      );
      if (auditError) return response({ error: "Patient access could not be recorded; the queue was not displayed." }, 500);
    }

    let qualityRuns: Record<string, unknown>[] = [];
    if (bookings.length) {
      const { data: qcRuns, error: qcError } = await admin
        .from("diagnostic_booking_qc_runs")
        .select("id, booking_id, status, instrument_name, control_lot, created_at")
        .in("booking_id", bookings.map((booking) => booking.id))
        .order("created_at", { ascending: false });
      if (qcError) return response({ error: "Quality-control records could not be loaded." }, 500);
      qualityRuns = qcRuns || [];
    }

    const latestQcByBooking = new Map<string, Record<string, unknown>>();
    qualityRuns.forEach((run) => {
      if (typeof run.booking_id === "string" && !latestQcByBooking.has(run.booking_id)) {
        latestQcByBooking.set(run.booking_id, run);
      }
    });

    return response({
      branchId: assignment.branch_id,
      branch: branchNames[assignment.branch_id],
      roles,
      bookings: bookings.map((booking) => ({
        ...booking,
        latestQc: latestQcByBooking.get(booking.id) || null,
      })),
    });
  }

  const bookingId = typeof body.booking_id === "string" ? body.booking_id : "";
  if (!/^[0-9a-f-]{36}$/i.test(bookingId)) return response({ error: "The booking identifier is invalid." }, 400);

  const { data: booking, error: bookingError } = await admin
    .from("diagnostic_bookings")
    .select("id, branch_id, status, pending_result_path, result_uploaded_by, result_uploaded_at")
    .eq("id", bookingId)
    .maybeSingle();
  if (bookingError) return response({ error: "The booking could not be loaded." }, 500);
  if (!booking || booking.branch_id !== assignment.branch_id) {
    return response({ error: "This booking is not assigned to your branch." }, 404);
  }

  if (action === "record_qc") {
    const qcStatus = typeof body.qc_status === "string" ? body.qc_status : "";
    const instrumentName = typeof body.instrument_name === "string" ? body.instrument_name.trim() : "";
    const controlLot = typeof body.control_lot === "string" ? body.control_lot.trim() : "";
    const { data: qcRunId, error: qcError } = await admin.rpc("record_diagnostic_booking_qc", {
      p_booking_id: booking.id,
      p_branch_id: assignment.branch_id,
      p_status: qcStatus,
      p_instrument_name: instrumentName,
      p_control_lot: controlLot,
      p_actor_user_id: authData.user.id,
    });
    if (qcError) {
      console.error("Could not record diagnostic booking QC.", qcError);
      const status = qcError.message?.includes("not eligible") ? 409 : 400;
      return response({ error: status === 409
        ? "This booking is not eligible for a quality-control run."
        : "Check the quality-control details and try again." }, status);
    }
    return response({ qcRunId });
  }

  if (action === "get_pending_result") {
    if (booking.status !== "result_pending_review" || !booking.pending_result_path) {
      return response({ error: "This booking has no report awaiting verification." }, 409);
    }
    if (!canVerifyBookingResult(roles, authData.user.id, booking.result_uploaded_by)) {
      return response({ error: "A different authorised result verifier must review this report." }, 403);
    }
    const { data: signedResult, error: signedUrlError } = await admin.storage
      .from("diagnostic-results")
      .createSignedUrl(booking.pending_result_path, 300);
    if (signedUrlError) return response({ error: "The report could not be opened securely." }, 500);

    const { error: auditError } = await admin.from("diagnostic_booking_audit_events").insert({
      booking_id: booking.id,
      actor_user_id: authData.user.id,
      actor_type: "staff",
      action: "pending_result_view",
      from_status: booking.status,
      to_status: booking.status,
    });
    if (auditError) return response({ error: "Report access could not be recorded." }, 500);
    return response({ resultUrl: signedResult.signedUrl });
  }

  const transition = action === "resubmit_result"
    ? { from: "result_pending_review", to: "result_pending_review" }
    : getBookingTransition(action);
  if (!transition || booking.status !== transition.from) {
    return response({ error: "This booking is not eligible for that action." }, 409);
  }

  let resultPath: string | null = null;
  if (action === "submit_result" || action === "resubmit_result") {
    resultPath = typeof body.result_path === "string" ? body.result_path : "";
    const expectedPath = `${assignment.branch_id}/${booking.id}/report.pdf`;
    if (resultPath !== expectedPath) return response({ error: "The report path is invalid." }, 400);
  } else if (action === "verify_result") {
    if (!booking.pending_result_path) {
      return response({ error: "This booking has no report awaiting verification." }, 409);
    }
    if (!canVerifyBookingResult(roles, authData.user.id, booking.result_uploaded_by)) {
      return response({ error: "A different authorised result verifier must review this report." }, 403);
    }
    if (!booking.result_uploaded_at) {
      return response({ error: "The report must be re-submitted after a passing quality-control run." }, 409);
    }
    const minimumViewTime = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const { data: views, error: viewError } = await admin
      .from("diagnostic_booking_audit_events")
      .select("id")
      .eq("booking_id", booking.id)
      .eq("actor_user_id", authData.user.id)
      .eq("action", "pending_result_view")
      .gte("created_at", minimumViewTime)
      .gte("created_at", booking.result_uploaded_at)
      .limit(1);
    if (viewError) return response({ error: "The report review could not be verified." }, 500);
    if (!views?.length) return response({ error: "Open the report for review before releasing it." }, 409);
    resultPath = booking.pending_result_path;
  }

  if (action === "submit_result" || action === "resubmit_result" || action === "verify_result") {
    const { data: files, error: fileError } = await admin.storage
      .from("diagnostic-results")
      .list(`${assignment.branch_id}/${booking.id}`, { limit: 20 });
    if (fileError) return response({ error: "The uploaded report could not be verified." }, 500);
    if (!files?.some((file) => file.name === "report.pdf")) {
      return response({ error: "Upload the PDF report before it can be reviewed." }, 400);
    }
  }

  const { data: nextStatus, error: transitionError } = await admin.rpc("transition_diagnostic_booking", {
    p_booking_id: booking.id,
    p_branch_id: assignment.branch_id,
    p_action: action,
    p_actor_user_id: authData.user.id,
    p_result_path: resultPath,
  });
  if (transitionError) {
    const message = transitionError.message || "";
    const conflict = message.includes("changed or is not eligible")
      || message.includes("quality-control");
    if (!conflict) console.error("Could not transition diagnostic booking.", transitionError);
    return response({
      error: conflict
        ? "This booking or its quality-control state changed. Refresh the queue and try again."
        : "The booking could not be updated. Please refresh and try again.",
    }, conflict ? 409 : 500);
  }

  return response({ status: nextStatus });
});
