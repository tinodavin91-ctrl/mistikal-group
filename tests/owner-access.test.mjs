import test from "node:test";
import assert from "node:assert/strict";
import {
  OWNER_EMAIL,
  OWNER_EMAILS,
  isOwnerEmail,
  normalizeAccountEmail,
  postAuthDestination,
} from "../owner-access.mjs";

test("owner emails are normalised and matched case-insensitively", () => {
  assert.equal(OWNER_EMAIL, "ntiriaddoemmanuel@gmail.com");
  assert.deepEqual(OWNER_EMAILS, [
    "ntiriaddoemmanuel@gmail.com",
    "tinodavin91@gmail.com",
  ]);
  assert.equal(normalizeAccountEmail("  NtiriAddoEmmanuel@Gmail.com "), "ntiriaddoemmanuel@gmail.com");
  assert.equal(isOwnerEmail("NtiriAddoEmmanuel@Gmail.com"), true);
  assert.equal(isOwnerEmail("tinodavin91@gmail.com"), true);
  assert.equal(isOwnerEmail("  TinoDavin91@Gmail.com "), true);
  assert.equal(isOwnerEmail("someone.else@example.com"), false);
  assert.equal(isOwnerEmail(""), false);
  assert.equal(isOwnerEmail(null), false);
});

test("owner emails are sent to the prime admin dashboard", () => {
  assert.equal(postAuthDestination({ email: "ntiriaddoemmanuel@gmail.com" }), "staff.html");
  assert.equal(postAuthDestination({ email: "NTIRIADDOEMMANUEL@GMAIL.COM" }), "staff.html");
  assert.equal(postAuthDestination({ email: "tinodavin91@gmail.com" }), "staff.html");
  assert.equal(postAuthDestination({ email: "TINODAVIN91@GMAIL.COM" }), "staff.html");
  assert.equal(postAuthDestination({ email: "patient@example.com" }), "account.html");
  assert.equal(postAuthDestination(null), "account.html");
  assert.equal(postAuthDestination(undefined), "account.html");
});

test("approved staff sign-in routes to the scoped staff workspace", () => {
  assert.equal(postAuthDestination({ email: "staff@example.com" }, { staff: true }), "admin.html");
  assert.equal(postAuthDestination({ email: "staff@example.com" }, { staff: false }), "account.html");
  assert.equal(postAuthDestination({ email: "ntiriaddoemmanuel@gmail.com" }, { staff: true }), "staff.html");
});
