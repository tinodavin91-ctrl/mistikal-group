import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, jsonResponse, sha256Hex } from "../_shared/pharmacy-helpers.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Order lookup is not configured. Please call +233 594 381 777." }, 503);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid lookup request." }, 400);
  }

  const ref = body && typeof body === "object" && typeof (body as Record<string, unknown>).reference === "string"
    ? (body as Record<string, unknown>).reference as string
    : "";
  const normalized = ref.trim().toUpperCase();

  if (!/^(MPX|MWX|MRX)-\d{4}-[0-9A-F]{12}$/.test(normalized)) {
    return jsonResponse({ error: "Enter a valid reference code (e.g. MPX-2026-..., MWX-2026-..., or MRX-2026-...)." }, 400);
  }

  const codeHash = await sha256Hex(normalized);
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  if (normalized.startsWith("MRX-")) {
    const { data, error } = await admin
      .from("pharmacy_prescriptions")
      .select("id, status, pharmacist_notes, created_at, updated_at")
      .eq("rx_code_hash", codeHash)
      .maybeSingle();

    if (error || !data) {
      return jsonResponse({ error: "No prescription found for that reference." }, 404);
    }

    return jsonResponse({
      type: "prescription",
      reference: normalized,
      status: data.status,
      pharmacist_notes: data.pharmacist_notes,
      created_at: data.created_at,
      updated_at: data.updated_at,
    });
  }

  const { data, error } = await admin
    .from("pharmacy_orders")
    .select("id, channel, status, delivery_method, total_amount, currency, items, created_at, updated_at")
    .eq("order_code_hash", codeHash)
    .maybeSingle();

  if (error || !data) {
    return jsonResponse({ error: "No order found for that reference." }, 404);
  }

  return jsonResponse({
    type: "order",
    reference: normalized,
    channel: data.channel,
    status: data.status,
    delivery_method: data.delivery_method,
    item_count: Array.isArray(data.items) ? data.items.length : 0,
    total_amount: data.total_amount,
    currency: data.currency,
    created_at: data.created_at,
    updated_at: data.updated_at,
  });
});
