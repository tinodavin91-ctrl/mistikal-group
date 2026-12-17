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

const MAX_RX_FILE_BYTES = 10 * 1024 * 1024;

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Prescription upload service is not configured. Please call +233 594 381 777." }, 503);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonResponse({ error: "Could not read prescription upload data." }, 400);
  }

  const patientName = String(form.get("patient_name") ?? "").trim();
  const patientPhone = String(form.get("patient_phone") ?? "").trim();
  const notes = String(form.get("notes") ?? "").trim();
  const confirmed = form.get("confirmed") === "true";
  const file = form.get("file");

  if (
    !confirmed ||
    patientName.length < 2 || patientName.length > 120 ||
    !/^\+?[0-9\s()-]{7,24}$/.test(patientPhone) ||
    notes.length > 1000 ||
    !(file instanceof File)
  ) {
    return jsonResponse({ error: "Please provide patient details, confirm the prescription, and attach a valid file." }, 400);
  }

  const mime = inferMimeType(file);
  if (!ALLOWED_UPLOAD_MIMES.has(mime) || file.size < 1 || file.size > MAX_RX_FILE_BYTES) {
    return jsonResponse({ error: "Prescription file must be a PDF, JPG, or PNG up to 10 MB." }, 400);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const rxId = crypto.randomUUID();
  const safeName = sanitizeFilename(file.name);
  const storagePath = `prescriptions/${rxId}/${safeName}`;

  const { error: uploadError } = await admin.storage
    .from("pharmacy-uploads")
    .upload(storagePath, file, { contentType: mime, upsert: false });

  if (uploadError) {
    return jsonResponse({ error: "Failed to upload prescription file. Please try again." }, 500);
  }

  const reference = makeReference("MRX");
  const codeHash = await sha256Hex(reference);

  const { error: insertError } = await admin.from("pharmacy_prescriptions").insert({
    id: rxId,
    rx_code_hash: codeHash,
    patient_name: patientName,
    patient_phone: patientPhone,
    notes: notes || null,
    file_path: storagePath,
    file_name: safeName,
    file_mime: mime,
    file_size_bytes: file.size,
    status: "pending_review",
  });

  if (insertError) {
    await admin.storage.from("pharmacy-uploads").remove([storagePath]);
    return jsonResponse({ error: "Could not save prescription record. Please call +233 594 381 777." }, 500);
  }

  await admin.from("pharmacy_order_audit").insert({
    entity_type: "prescription",
    entity_id: rxId,
    action: "uploaded",
    details: { file_mime: mime, file_size_bytes: file.size },
  });

  return jsonResponse({
    reference,
    status: "pending_review",
  }, 201);
});
