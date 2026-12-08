import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const branches = new Set(["accra", "kumasi", "tema", "takoradi", "tamale"]);
const appointmentTimes = new Set([
  "08:00 AM – 10:00 AM",
  "10:00 AM – 12:00 PM",
  "12:00 PM – 02:00 PM",
  "02:00 PM – 04:00 PM",
]);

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

function makeReference() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const token = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `MDG-${new Date().getUTCFullYear()}-${token}`;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);

  let parsedBody: unknown;
  try {
    parsedBody = await request.json();
  } catch {
    return response({ error: "The booking details could not be read." }, 400);
  }
  if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
    return response({ error: "The booking details could not be read." }, 400);
  }
  const booking = parsedBody as Record<string, unknown>;

  const patientName = typeof booking.patient_name === "string" ? booking.patient_name.trim() : "";
  const patientPhone = typeof booking.patient_phone === "string" ? booking.patient_phone.trim() : "";
  const patientEmail = typeof booking.patient_email === "string" ? booking.patient_email.trim() : "";
  const testName = typeof booking.test_name === "string" ? booking.test_name.trim() : "";
  const branchId = typeof booking.branch_id === "string" ? booking.branch_id : "";
  const appointmentDate = typeof booking.appointment_date === "string" ? booking.appointment_date : "";
  const appointmentTime = typeof booking.appointment_time === "string" ? booking.appointment_time : "";
  const collectionType = booking.collection_type === "home"
    ? "home"
    : booking.collection_type === undefined || booking.collection_type === "branch"
    ? "branch"
    : "";
  const collectionAddress = typeof booking.collection_address === "string"
    ? booking.collection_address.trim()
    : "";
  const today = new Date().toISOString().slice(0, 10);
  const parsedDate = new Date(`${appointmentDate}T00:00:00Z`);
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(appointmentDate)
    && !Number.isNaN(parsedDate.getTime())
    && parsedDate.toISOString().slice(0, 10) === appointmentDate
    && appointmentDate >= today;

  if (
    patientName.length < 2 || patientName.length > 120
    || !/^\+?[0-9\s()-]{7,24}$/.test(patientPhone)
    || (patientEmail && (patientEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patientEmail)))
    || testName.length < 2 || testName.length > 180
    || !branches.has(branchId)
    || !validDate
    || !appointmentTimes.has(appointmentTime)
    || !collectionType
    || (collectionType === "home" && (collectionAddress.length < 3 || collectionAddress.length > 250))
  ) {
    return response({ error: "Check the booking details and try again." }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return response({ error: "Online booking is not configured. Please call +233 594 381 777." }, 503);
  }

  const reference = makeReference();
  const codeHash = await sha256(reference);
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { error } = await admin.from("diagnostic_bookings").insert({
    booking_code_hash: codeHash,
    patient_name: patientName,
    patient_phone: patientPhone,
    patient_email: patientEmail || null,
    test_name: testName,
    branch_id: branchId,
    appointment_date: appointmentDate,
    appointment_time: appointmentTime,
    collection_type: collectionType,
    collection_address: collectionType === "home" ? collectionAddress : null,
    status: "pending",
  });

  if (error) {
    return response({ error: "We could not submit your booking. Please try again or call +233 594 381 777." }, 500);
  }

  return response({ reference, status: "pending" }, 201);
});
