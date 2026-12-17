import { createClient } from "npm:@supabase/supabase-js@2";
import {
  MAX_SAVED_ADDRESSES,
  canAddSavedAddress,
  isCustomerAccountAction,
  isValidCustomerId,
  serializeAddress,
  serializeProfile,
  validateAddressInput,
  validateProfileInput,
} from "../_shared/customer-account-policy.mjs";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const PROFILE_COLUMNS = "full_name, phone, created_at, updated_at";
const ADDRESS_COLUMNS =
  "id, label, recipient_name, recipient_phone, address_line, city, region, digital_address, is_default, created_at, updated_at";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Cache-Control": "no-store",
      "Content-Type": "application/json",
    },
  });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    return jsonResponse(
      { error: "Customer accounts are not configured yet. Please call +233 594 381 777." },
      503,
    );
  }

  const authHeader = request.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return jsonResponse({ error: "Please sign in to continue." }, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData?.user) {
    return jsonResponse({ error: "Your session has expired. Please sign in again." }, 401);
  }
  const user = userData.user;

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse({ error: "The account request could not be read." }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "The account request could not be read." }, 400);
  }

  const action = typeof body.action === "string" ? body.action : "";
  if (!isCustomerAccountAction(action)) {
    return jsonResponse({ error: "Choose a valid account action." }, 400);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  async function loadAccount() {
    const [profileResult, addressesResult] = await Promise.all([
      admin
        .from("customer_profiles")
        .select(PROFILE_COLUMNS)
        .eq("user_id", user.id)
        .maybeSingle(),
      admin
        .from("customer_addresses")
        .select(ADDRESS_COLUMNS)
        .eq("user_id", user.id)
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: false }),
    ]);

    if (profileResult.error || addressesResult.error) {
      console.error("Could not load customer account.", profileResult.error, addressesResult.error);
      return null;
    }

    return {
      profile: serializeProfile(profileResult.data, user.email ?? null),
      addresses: (addressesResult.data || []).map(serializeAddress),
    };
  }

  if (action === "get_account") {
    const account = await loadAccount();
    if (!account) {
      return jsonResponse({ error: "Your account could not be loaded. Please try again." }, 500);
    }
    return jsonResponse(account);
  }

  if (action === "update_profile") {
    const validated = validateProfileInput(body);
    if (!validated.ok) return jsonResponse({ error: validated.error }, 400);
    const profile = validated.value;

    const { data, error } = await admin
      .from("customer_profiles")
      .upsert(
        { user_id: user.id, full_name: profile.full_name, phone: profile.phone },
        { onConflict: "user_id" },
      )
      .select(PROFILE_COLUMNS)
      .single();

    if (error || !data) {
      console.error("Could not save customer profile.", error);
      return jsonResponse({ error: "Your profile could not be saved. Please try again." }, 500);
    }

    return jsonResponse({ profile: serializeProfile(data, user.email ?? null) });
  }

  if (action === "save_address") {
    const validated = validateAddressInput(body);
    if (!validated.ok) return jsonResponse({ error: validated.error }, 400);
    const address = validated.value;
    const addressId = address.address_id;

    const { data: existingRows, error: listError } = await admin
      .from("customer_addresses")
      .select("id, is_default")
      .eq("user_id", user.id);
    if (listError) {
      console.error("Could not load saved addresses.", listError);
      return jsonResponse({ error: "Your address could not be saved. Please try again." }, 500);
    }
    const rows = existingRows || [];

    let existing: { id: string; is_default: boolean } | null = null;
    if (addressId) {
      existing = rows.find((row) => row.id === addressId) || null;
      if (!existing) return jsonResponse({ error: "That saved address was not found." }, 404);
    } else if (!canAddSavedAddress(rows.length)) {
      return jsonResponse(
        { error: `You can save up to ${MAX_SAVED_ADDRESSES} addresses. Delete one before adding another.` },
        409,
      );
    }

    const requestedDefault = address.is_default;
    // The only address (or the address with no existing default) stays default;
    // removing default status from the current default requires choosing another default first.
    const makeDefault = requestedDefault
      || Boolean(existing?.is_default)
      || (!addressId && !rows.some((row) => row.is_default));

    if (makeDefault && rows.some((row) => row.is_default && row.id !== addressId)) {
      const { error: clearError } = await admin
        .from("customer_addresses")
        .update({ is_default: false })
        .eq("user_id", user.id)
        .eq("is_default", true);
      if (clearError) {
        console.error("Could not clear previous default address.", clearError);
        return jsonResponse({ error: "Your address could not be saved. Please try again." }, 500);
      }
    }

    const record = {
      label: address.label,
      recipient_name: address.recipient_name,
      recipient_phone: address.recipient_phone,
      address_line: address.address_line,
      city: address.city,
      region: address.region,
      digital_address: address.digital_address,
      is_default: makeDefault,
    };

    let saved: Record<string, unknown> | null = null;
    let saveError: unknown = null;
    if (addressId) {
      const result = await admin
        .from("customer_addresses")
        .update(record)
        .eq("id", addressId)
        .eq("user_id", user.id)
        .select(ADDRESS_COLUMNS)
        .single();
      saved = result.data;
      saveError = result.error;
    } else {
      const result = await admin
        .from("customer_addresses")
        .insert({ ...record, user_id: user.id })
        .select(ADDRESS_COLUMNS)
        .single();
      saved = result.data;
      saveError = result.error;
    }

    if (saveError || !saved) {
      console.error("Could not save customer address.", saveError);
      return jsonResponse({ error: "Your address could not be saved. Please try again." }, 500);
    }

    return jsonResponse({ address: serializeAddress(saved) });
  }

  if (action === "delete_address") {
    const addressId = body.address_id;
    if (!isValidCustomerId(addressId)) {
      return jsonResponse({ error: "The address identifier is invalid." }, 400);
    }

    const { data: deleted, error: deleteError } = await admin
      .from("customer_addresses")
      .delete()
      .eq("id", addressId)
      .eq("user_id", user.id)
      .select("id, is_default")
      .maybeSingle();

    if (deleteError) {
      console.error("Could not delete customer address.", deleteError);
      return jsonResponse({ error: "Your address could not be deleted. Please try again." }, 500);
    }
    if (!deleted) return jsonResponse({ error: "That saved address was not found." }, 404);

    if (deleted.is_default) {
      const { data: nextDefault, error: nextError } = await admin
        .from("customer_addresses")
        .select("id")
        .eq("user_id", user.id)
        .order("updated_at", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (nextError) {
        console.error("Could not pick a replacement default address.", nextError);
      } else if (nextDefault) {
        const { error: promoteError } = await admin
          .from("customer_addresses")
          .update({ is_default: true })
          .eq("id", nextDefault.id)
          .eq("user_id", user.id);
        if (promoteError) console.error("Could not promote replacement default address.", promoteError);
      }
    }

    return jsonResponse({ deleted: true, id: addressId });
  }

  if (action === "set_default_address") {
    const addressId = body.address_id;
    if (!isValidCustomerId(addressId)) {
      return jsonResponse({ error: "The address identifier is invalid." }, 400);
    }

    const { data: target, error: targetError } = await admin
      .from("customer_addresses")
      .select("id")
      .eq("id", addressId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (targetError) {
      console.error("Could not load address for default update.", targetError);
      return jsonResponse({ error: "Your default address could not be updated. Please try again." }, 500);
    }
    if (!target) return jsonResponse({ error: "That saved address was not found." }, 404);

    const { error: clearError } = await admin
      .from("customer_addresses")
      .update({ is_default: false })
      .eq("user_id", user.id)
      .eq("is_default", true)
      .neq("id", addressId);
    if (clearError) {
      console.error("Could not clear previous default address.", clearError);
      return jsonResponse({ error: "Your default address could not be updated. Please try again." }, 500);
    }

    const { data: updated, error: setError } = await admin
      .from("customer_addresses")
      .update({ is_default: true })
      .eq("id", addressId)
      .eq("user_id", user.id)
      .select(ADDRESS_COLUMNS)
      .single();
    if (setError || !updated) {
      console.error("Could not set default address.", setError);
      return jsonResponse({ error: "Your default address could not be updated. Please try again." }, 500);
    }

    return jsonResponse({ address: serializeAddress(updated) });
  }

  return jsonResponse({ error: "Choose a valid account action." }, 400);
});
