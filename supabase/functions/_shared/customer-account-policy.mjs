export const MAX_SAVED_ADDRESSES = 10;

export const CUSTOMER_ACCOUNT_ACTIONS = [
  "get_account",
  "update_profile",
  "save_address",
  "delete_address",
  "set_default_address",
];

const PHONE_PATTERN = /^\+?[0-9\s()-]{7,24}$/;
const DIGITAL_ADDRESS_PATTERN = /^[A-Z0-9 -]{1,40}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function cleanText(value) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

function optionalText(value) {
  const text = cleanText(value);
  return text || null;
}

export function isCustomerAccountAction(action) {
  return typeof action === "string" && CUSTOMER_ACCOUNT_ACTIONS.includes(action);
}

export function isValidCustomerId(value) {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function canAddSavedAddress(existingCount) {
  return Number.isInteger(existingCount)
    && existingCount >= 0
    && existingCount < MAX_SAVED_ADDRESSES;
}

export function validateProfileInput(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Enter your full name and phone number." };
  }

  const fullName = cleanText(raw.full_name);
  const phone = cleanText(raw.phone);

  if (fullName.length < 2 || fullName.length > 120) {
    return { ok: false, error: "Enter your full name (2 to 120 characters)." };
  }
  if (phone.length < 7 || phone.length > 24 || !PHONE_PATTERN.test(phone)) {
    return { ok: false, error: "Enter a valid phone number, for example +233 20 123 4567." };
  }

  return { ok: true, value: { full_name: fullName, phone } };
}

export function validateAddressInput(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Check the address details and try again." };
  }

  const rawId = raw.address_id;
  const addressId = rawId === undefined || rawId === null || rawId === "" ? null : rawId;
  if (addressId !== null && !isValidCustomerId(addressId)) {
    return { ok: false, error: "The address identifier is invalid." };
  }

  const label = cleanText(raw.label);
  const recipientName = optionalText(raw.recipient_name);
  const recipientPhone = optionalText(raw.recipient_phone);
  const addressLine = cleanText(raw.address_line);
  const city = cleanText(raw.city);
  const region = optionalText(raw.region);
  const digitalAddress = optionalText(raw.digital_address);
  const normalizedDigitalAddress = digitalAddress ? digitalAddress.toUpperCase() : null;
  const isDefault = raw.is_default === true;

  if (label.length < 1 || label.length > 40) {
    return { ok: false, error: "Give this address a short label (1 to 40 characters), such as Home or Work." };
  }
  if (recipientName !== null && (recipientName.length < 2 || recipientName.length > 120)) {
    return { ok: false, error: "Recipient name must be between 2 and 120 characters." };
  }
  if (
    recipientPhone !== null
    && (recipientPhone.length < 7 || recipientPhone.length > 24 || !PHONE_PATTERN.test(recipientPhone))
  ) {
    return { ok: false, error: "Enter a valid recipient phone number, or leave it blank." };
  }
  if (addressLine.length < 3 || addressLine.length > 250) {
    return { ok: false, error: "Enter the street address, landmark, or house details (3 to 250 characters)." };
  }
  if (city.length < 2 || city.length > 100) {
    return { ok: false, error: "Enter your city or town (2 to 100 characters)." };
  }
  if (region !== null && region.length > 100) {
    return { ok: false, error: "Region must be 100 characters or fewer." };
  }
  if (normalizedDigitalAddress !== null) {
    if (normalizedDigitalAddress.length > 40 || !DIGITAL_ADDRESS_PATTERN.test(normalizedDigitalAddress)) {
      return { ok: false, error: "Enter a valid digital address, such as GA-123-4567, or leave it blank." };
    }
  }

  return {
    ok: true,
    value: {
      address_id: addressId,
      label,
      recipient_name: recipientName,
      recipient_phone: recipientPhone,
      address_line: addressLine,
      city,
      region,
      digital_address: normalizedDigitalAddress,
      is_default: isDefault,
    },
  };
}

export function serializeProfile(row, email) {
  if (!row) return null;
  return {
    fullName: row.full_name,
    phone: row.phone,
    email: typeof email === "string" && email ? email : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function serializeAddress(row) {
  return {
    id: row.id,
    label: row.label,
    recipientName: row.recipient_name,
    recipientPhone: row.recipient_phone,
    addressLine: row.address_line,
    city: row.city,
    region: row.region,
    digitalAddress: row.digital_address,
    isDefault: Boolean(row.is_default),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
