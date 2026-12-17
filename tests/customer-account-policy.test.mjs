import test from "node:test";
import assert from "node:assert/strict";
import {
  CUSTOMER_ACCOUNT_ACTIONS,
  MAX_SAVED_ADDRESSES,
  canAddSavedAddress,
  isCustomerAccountAction,
  isValidCustomerId,
  serializeAddress,
  serializeProfile,
  validateAddressInput,
  validateProfileInput,
} from "../supabase/functions/_shared/customer-account-policy.mjs";

test("profile validation trims input and requires a usable name and phone", () => {
  const ok = validateProfileInput({ full_name: "  Ama   Mensah ", phone: " +233 20 123 4567 " });
  assert.deepEqual(ok, {
    ok: true,
    value: { full_name: "Ama Mensah", phone: "+233 20 123 4567" },
  });

  assert.equal(validateProfileInput({ full_name: "A", phone: "+233 20 123 4567" }).ok, false);
  assert.equal(validateProfileInput({ full_name: "Ama Mensah", phone: "123" }).ok, false);
  assert.equal(validateProfileInput({ full_name: "Ama Mensah", phone: "call me maybe" }).ok, false);
  assert.equal(validateProfileInput(null).ok, false);
  assert.equal(validateProfileInput([]).ok, false);
});

test("profile validation enforces length limits", () => {
  const longName = "A".repeat(121);
  const longPhone = "+233" + "1".repeat(22);
  assert.equal(validateProfileInput({ full_name: longName, phone: "+233 20 123 4567" }).ok, false);
  assert.equal(validateProfileInput({ full_name: "Ama Mensah", phone: longPhone }).ok, false);
});

test("address validation normalizes fields and uppercases digital addresses", () => {
  const result = validateAddressInput({
    label: "  Home ",
    recipient_name: " Kofi  Boateng ",
    recipient_phone: "+233 24 000 0000",
    address_line: "12   Independence Avenue",
    city: " Accra ",
    region: "",
    digital_address: "ga-123-4567",
    is_default: true,
  });

  assert.deepEqual(result, {
    ok: true,
    value: {
      address_id: null,
      label: "Home",
      recipient_name: "Kofi Boateng",
      recipient_phone: "+233 24 000 0000",
      address_line: "12 Independence Avenue",
      city: "Accra",
      region: null,
      digital_address: "GA-123-4567",
      is_default: true,
    },
  });
});

test("address validation rejects invalid labels, lines, cities, and IDs", () => {
  const base = {
    label: "Home",
    address_line: "12 Independence Avenue",
    city: "Accra",
  };
  assert.equal(validateAddressInput({ ...base, label: "" }).ok, false);
  assert.equal(validateAddressInput({ ...base, label: "L".repeat(41) }).ok, false);
  assert.equal(validateAddressInput({ ...base, address_line: "ab" }).ok, false);
  assert.equal(validateAddressInput({ ...base, city: "" }).ok, false);
  assert.equal(validateAddressInput({ ...base, address_id: "not-a-uuid" }).ok, false);
  assert.equal(validateAddressInput(null).ok, false);
});

test("address validation checks optional recipient and digital-address fields", () => {
  const base = {
    label: "Work",
    address_line: "Plot 5, Airport Residential",
    city: "Accra",
  };
  assert.equal(validateAddressInput({ ...base, recipient_name: "K" }).ok, false);
  assert.equal(validateAddressInput({ ...base, recipient_phone: "123" }).ok, false);
  assert.equal(validateAddressInput({ ...base, digital_address: "GA-123-4567<script>" }).ok, false);
  assert.equal(validateAddressInput({ ...base, digital_address: "GA 123 4567" }).ok, true);
  assert.equal(validateAddressInput({ ...base, region: "R".repeat(101) }).ok, false);
});

test("address validation accepts valid UUID addresses for edits", () => {
  const result = validateAddressInput({
    address_id: "c6f0a7ce-9d1f-4a8c-8a7d-2f1f3d4e5f60",
    label: "Home",
    address_line: "12 Independence Avenue",
    city: "Accra",
  });
  assert.equal(result.ok, true);
  assert.equal(result.value.address_id, "c6f0a7ce-9d1f-4a8c-8a7d-2f1f3d4e5f60");
  assert.equal(result.value.is_default, false);
});

test("UUID helper accepts valid v4 identifiers only", () => {
  assert.equal(isValidCustomerId("c6f0a7ce-9d1f-4a8c-8a7d-2f1f3d4e5f60"), true);
  assert.equal(isValidCustomerId("C6F0A7CE-9D1F-4A8C-8A7D-2F1F3D4E5F60"), true);
  assert.equal(isValidCustomerId("c6f0a7ce9d1f4a8c8a7d2f1f3d4e5f60"), false);
  assert.equal(isValidCustomerId(null), false);
  assert.equal(isValidCustomerId(42), false);
});

test("saved address limit allows up to ten addresses per account", () => {
  assert.equal(MAX_SAVED_ADDRESSES, 10);
  assert.equal(canAddSavedAddress(0), true);
  assert.equal(canAddSavedAddress(9), true);
  assert.equal(canAddSavedAddress(10), false);
  assert.equal(canAddSavedAddress(11), false);
  assert.equal(canAddSavedAddress(-1), false);
  assert.equal(canAddSavedAddress("3"), false);
});

test("account actions are an explicit allow-list", () => {
  for (const action of CUSTOMER_ACCOUNT_ACTIONS) {
    assert.equal(isCustomerAccountAction(action), true);
  }
  assert.equal(isCustomerAccountAction("delete_everything"), false);
  assert.equal(isCustomerAccountAction("__proto__"), false);
  assert.equal(isCustomerAccountAction("toString"), false);
  assert.equal(isCustomerAccountAction(""), false);
  assert.equal(isCustomerAccountAction(null), false);
});

test("serializers convert database rows to camelCase API shapes", () => {
  assert.equal(serializeProfile(null, "ama@example.com"), null);
  assert.deepEqual(
    serializeProfile(
      {
        full_name: "Ama Mensah",
        phone: "+233 20 123 4567",
        created_at: "2026-12-17T00:00:00Z",
        updated_at: "2026-12-17T01:00:00Z",
      },
      "ama@example.com",
    ),
    {
      fullName: "Ama Mensah",
      phone: "+233 20 123 4567",
      email: "ama@example.com",
      createdAt: "2026-12-17T00:00:00Z",
      updatedAt: "2026-12-17T01:00:00Z",
    },
  );

  assert.deepEqual(
    serializeAddress({
      id: "c6f0a7ce-9d1f-4a8c-8a7d-2f1f3d4e5f60",
      label: "Home",
      recipient_name: null,
      recipient_phone: null,
      address_line: "12 Independence Avenue",
      city: "Accra",
      region: null,
      digital_address: "GA-123-4567",
      is_default: true,
      created_at: "2026-12-17T00:00:00Z",
      updated_at: "2026-12-17T01:00:00Z",
    }),
    {
      id: "c6f0a7ce-9d1f-4a8c-8a7d-2f1f3d4e5f60",
      label: "Home",
      recipientName: null,
      recipientPhone: null,
      addressLine: "12 Independence Avenue",
      city: "Accra",
      region: null,
      digitalAddress: "GA-123-4567",
      isDefault: true,
      createdAt: "2026-12-17T00:00:00Z",
      updatedAt: "2026-12-17T01:00:00Z",
    },
  );
});
