import test from "node:test";
import assert from "node:assert/strict";
import {
  OWNER_EMAIL,
  isOwnerEmail,
  normalizeAccountEmail,
  postAuthDestination,
} from "../owner-access.mjs";

test("owner email is normalised and matched case-insensitively", () => {
  assert.equal(OWNER_EMAIL, "ntiriaddoemmanuel@gmail.com");
  assert.equal(normalizeAccountEmail("  NtiriAddoEmmanuel@Gmail.com "), OWNER_EMAIL);
  assert.equal(isOwnerEmail("NtiriAddoEmmanuel@Gmail.com"), true);
  assert.equal(isOwnerEmail("someone.else@example.com"), false);
  assert.equal(isOwnerEmail(""), false);
  assert.equal(isOwnerEmail(null), false);
});

test("owner sign-in destination is the admin dashboard", () => {
  assert.equal(postAuthDestination({ email: "ntiriaddoemmanuel@gmail.com" }), "admin.html");
  assert.equal(postAuthDestination({ email: "NTIRIADDOEMMANUEL@GMAIL.COM" }), "admin.html");
  assert.equal(postAuthDestination({ email: "patient@example.com" }), "account.html");
  assert.equal(postAuthDestination(null), "account.html");
  assert.equal(postAuthDestination(undefined), "account.html");
});
