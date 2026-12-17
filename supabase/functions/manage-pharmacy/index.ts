import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/pharmacy-helpers.ts";

const ORDER_STATUSES = new Set(["pending", "confirmed", "preparing", "dispatched", "completed", "cancelled"]);
const RX_STATUSES = new Set(["pending_review", "verified", "ready_for_dispensing", "dispensed", "rejected"]);

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    return jsonResponse({ error: "Service unavailable." }, 503);
  }

  const authHeader = request.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) {
    return jsonResponse({ error: "Invalid or expired session." }, 401);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: roles } = await admin
    .from("diagnostic_staff_roles")
    .select("role")
    .eq("user_id", userData.user.id);

  const allowed = Array.isArray(roles) && roles.some((r) => r.role === "administrator" || r.role === "branch_staff");
  if (!allowed) {
    return jsonResponse({ error: "You do not have permission to manage pharmacy orders." }, 403);
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON payload." }, 400);
  }

  const action = typeof body.action === "string" ? body.action : "";

  if (action === "list_orders") {
    const channel = typeof body.channel === "string" ? body.channel : "";
    let query = admin
      .from("pharmacy_orders")
      .select("id, channel, customer_name, organization_name, customer_phone, customer_email, delivery_method, delivery_address, delivery_city, items, total_amount, currency, notes, attachment_path, status, created_at, updated_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (channel) query = query.eq("channel", channel);

    const { data, error } = await query;
    if (error) return jsonResponse({ error: "Failed to load orders." }, 500);
    return jsonResponse({ orders: data ?? [] });
  }

  if (action === "update_order_status") {
    const orderId = typeof body.order_id === "string" ? body.order_id : "";
    const status = typeof body.status === "string" ? body.status : "";
    if (!orderId || !ORDER_STATUSES.has(status)) {
      return jsonResponse({ error: "Valid order_id and status are required." }, 400);
    }

    const { error } = await admin
      .from("pharmacy_orders")
      .update({ status })
      .eq("id", orderId);

    if (error) return jsonResponse({ error: "Failed to update order status." }, 500);

    await admin.from("pharmacy_order_audit").insert({
      entity_type: "order",
      entity_id: orderId,
      action: `status:${status}`,
      actor_user_id: userData.user.id,
    });

    return jsonResponse({ ok: true, status });
  }

  if (action === "list_prescriptions") {
    const { data, error } = await admin
      .from("pharmacy_prescriptions")
      .select("id, patient_name, patient_phone, notes, file_name, file_mime, file_size_bytes, status, pharmacist_notes, reviewed_at, created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) return jsonResponse({ error: "Failed to load prescriptions." }, 500);
    return jsonResponse({ prescriptions: data ?? [] });
  }

  if (action === "update_prescription_status") {
    const rxId = typeof body.prescription_id === "string" ? body.prescription_id : "";
    const status = typeof body.status === "string" ? body.status : "";
    const pharmacistNotes = typeof body.pharmacist_notes === "string" ? body.pharmacist_notes.trim().slice(0, 500) : null;
    if (!rxId || !RX_STATUSES.has(status)) {
      return jsonResponse({ error: "Valid prescription_id and status are required." }, 400);
    }

    const { error } = await admin
      .from("pharmacy_prescriptions")
      .update({
        status,
        pharmacist_notes: pharmacistNotes,
        reviewed_by: userData.user.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", rxId);

    if (error) return jsonResponse({ error: "Failed to update prescription." }, 500);

    await admin.from("pharmacy_order_audit").insert({
      entity_type: "prescription",
      entity_id: rxId,
      action: `status:${status}`,
      actor_user_id: userData.user.id,
    });

    return jsonResponse({ ok: true, status });
  }

  if (action === "get_file_url") {
    const entityType = body.entity_type === "order" ? "order" : body.entity_type === "prescription" ? "prescription" : "";
    const entityId = typeof body.entity_id === "string" ? body.entity_id : "";
    if (!entityType || !entityId) return jsonResponse({ error: "entity_type and entity_id are required." }, 400);

    let filePath: string | null = null;
    if (entityType === "prescription") {
      const { data } = await admin.from("pharmacy_prescriptions").select("file_path").eq("id", entityId).maybeSingle();
      filePath = data?.file_path ?? null;
    } else {
      const { data } = await admin.from("pharmacy_orders").select("attachment_path").eq("id", entityId).maybeSingle();
      filePath = data?.attachment_path ?? null;
    }

    if (!filePath) return jsonResponse({ error: "No file attached." }, 404);

    const { data: signed, error: signErr } = await admin.storage
      .from("pharmacy-uploads")
      .createSignedUrl(filePath, 600);

    if (signErr || !signed?.signedUrl) {
      return jsonResponse({ error: "Could not create download link." }, 500);
    }

    await admin.from("pharmacy_order_audit").insert({
      entity_type: entityType,
      entity_id: entityId,
      action: "file_accessed",
      actor_user_id: userData.user.id,
    });

    return jsonResponse({ url: signed.signedUrl, expires_in: 600 });
  }

  return jsonResponse({ error: "Unsupported action." }, 400);
});
