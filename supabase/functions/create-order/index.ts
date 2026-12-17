import { createClient } from "npm:@supabase/supabase-js@2";
import {
  ALLOWED_UPLOAD_MIMES,
  corsHeaders,
  inferMimeType,
  jsonResponse,
  makeReference,
  sanitizeFilename,
  sha256Hex,
} from "../_shared/pharmacy-helpers.ts";

const CHANNELS = new Set(["retail_pharmacy", "wholesale", "retail_store"]);
const DELIVERY_METHODS = new Set(["delivery", "pickup"]);
const MAX_WHOLESALE_FILE_BYTES = 5 * 1024 * 1024;

interface OrderItemInput {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number | null;
}

function validateItems(raw: unknown): OrderItemInput[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 100) return null;
  const validated: OrderItemInput[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") return null;
    const obj = entry as Record<string, unknown>;
    const id = typeof obj.id === "string" ? obj.id.trim().slice(0, 80) : "";
    const name = typeof obj.name === "string" ? obj.name.trim().slice(0, 160) : "";
    const qty = Number(obj.quantity);
    const unitPrice = obj.unitPrice === null || obj.unitPrice === undefined ? null : Number(obj.unitPrice);

    if (!id || !name || !Number.isInteger(qty) || qty < 1 || qty > 999) return null;
    if (unitPrice !== null && (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 1000000)) {
      return null;
    }
    validated.push({
      id,
      name,
      quantity: qty,
      unitPrice: unitPrice === null ? null : Math.round(unitPrice * 100) / 100,
    });
  }
  return validated;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Online order service is not configured. Please call +233 594 381 777." }, 503);
  }

  let payload: Record<string, unknown> = {};
  let attachmentFile: File | null = null;

  const contentType = request.headers.get("content-type") || "";
  try {
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const rawJson = form.get("payload");
      if (typeof rawJson !== "string") {
        return jsonResponse({ error: "Invalid order payload." }, 400);
      }
      payload = JSON.parse(rawJson);
      const fileEntry = form.get("attachment");
      if (fileEntry instanceof File && fileEntry.size > 0) {
        attachmentFile = fileEntry;
      }
    } else {
      payload = await request.json();
    }
  } catch {
    return jsonResponse({ error: "The order details could not be read." }, 400);
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return jsonResponse({ error: "The order details could not be read." }, 400);
  }

  const channel = typeof payload.channel === "string" ? payload.channel : "";
  const customerName = typeof payload.customer_name === "string" ? payload.customer_name.trim() : "";
  const organizationName = typeof payload.organization_name === "string" ? payload.organization_name.trim() : "";
  const customerPhone = typeof payload.customer_phone === "string" ? payload.customer_phone.trim() : "";
  const customerEmail = typeof payload.customer_email === "string" ? payload.customer_email.trim() : "";
  const deliveryMethod = typeof payload.delivery_method === "string" ? payload.delivery_method : "delivery";
  const deliveryAddress = typeof payload.delivery_address === "string" ? payload.delivery_address.trim() : "";
  const deliveryCity = typeof payload.delivery_city === "string" ? payload.delivery_city.trim() : "";
  const notes = typeof payload.notes === "string" ? payload.notes.trim() : "";
  const items = validateItems(payload.items);

  if (
    !CHANNELS.has(channel) ||
    customerName.length < 2 || customerName.length > 120 ||
    !/^\+?[0-9\s()-]{7,24}$/.test(customerPhone) ||
    (customerEmail && (customerEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail))) ||
    !DELIVERY_METHODS.has(deliveryMethod) ||
    organizationName.length > 160 ||
    deliveryAddress.length > 250 ||
    deliveryCity.length > 100 ||
    notes.length > 1000 ||
    !items
  ) {
    return jsonResponse({ error: "Please check your order and contact details and try again." }, 400);
  }

  if (attachmentFile) {
    const mime = inferMimeType(attachmentFile);
    if (!ALLOWED_UPLOAD_MIMES.has(mime) || attachmentFile.size > MAX_WHOLESALE_FILE_BYTES) {
      return jsonResponse({ error: "Attachment must be a JPG, PNG, or PDF under 5 MB." }, 400);
    }
  }

  // Recompute total server-side
  const totalAmount = Math.round(
    items.reduce((sum, item) => sum + (item.unitPrice ? item.unitPrice * item.quantity : 0), 0) * 100,
  ) / 100;

  const prefix = channel === "wholesale" ? "MWX" : "MPX";
  const reference = makeReference(prefix);
  const codeHash = await sha256Hex(reference);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const orderId = crypto.randomUUID();
  let attachmentPath: string | null = null;

  if (attachmentFile) {
    const mime = inferMimeType(attachmentFile);
    const path = `wholesale/${orderId}/${sanitizeFilename(attachmentFile.name)}`;
    const { error: uploadError } = await admin.storage
      .from("pharmacy-uploads")
      .upload(path, attachmentFile, { contentType: mime, upsert: false });

    if (uploadError) {
      return jsonResponse({ error: "Could not upload the order list attachment. Please try again." }, 500);
    }
    attachmentPath = path;
  }

  const { error: insertError } = await admin.from("pharmacy_orders").insert({
    id: orderId,
    order_code_hash: codeHash,
    channel,
    customer_name: customerName,
    organization_name: organizationName || null,
    customer_phone: customerPhone,
    customer_email: customerEmail || null,
    delivery_method: deliveryMethod,
    delivery_address: deliveryAddress || null,
    delivery_city: deliveryCity || null,
    items,
    total_amount: totalAmount,
    currency: "GHS",
    notes: notes || null,
    attachment_path: attachmentPath,
    status: "pending",
  });

  if (insertError) {
    if (attachmentPath) {
      await admin.storage.from("pharmacy-uploads").remove([attachmentPath]);
    }
    return jsonResponse({ error: "We could not submit your order. Please try again or call +233 594 381 777." }, 500);
  }

  await admin.from("pharmacy_order_audit").insert({
    entity_type: "order",
    entity_id: orderId,
    action: "created",
    details: { channel, item_count: items.length, total_amount: totalAmount },
  });

  return jsonResponse({
    reference,
    status: "pending",
    total_amount: totalAmount,
    currency: "GHS",
  }, 201);
});
