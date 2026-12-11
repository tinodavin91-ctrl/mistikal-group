import test from "node:test";
import assert from "node:assert/strict";
import {
  canManageBookingAction,
  canVerifyBookingResult,
  getBookingTransition,
} from "../supabase/functions/_shared/diagnostics-booking-policy.mjs";

test("branch staff can review bookings but cannot upload or release results", () => {
  const roles = ["branch_staff"];

  assert.equal(canManageBookingAction(roles, "approve"), true);
  assert.equal(canManageBookingAction(roles, "reject"), true);
  assert.equal(canManageBookingAction(roles, "record_qc"), false);
  assert.equal(canManageBookingAction(roles, "submit_result"), false);
  assert.equal(canManageBookingAction(roles, "verify_result"), false);
});

test("result upload and verification require distinct least-privilege roles", () => {
  assert.equal(canManageBookingAction(["lab_technician"], "submit_result"), true);
  assert.equal(canManageBookingAction(["lab_technician"], "record_qc"), true);
  assert.equal(canManageBookingAction(["lab_technician"], "resubmit_result"), true);
  assert.equal(canManageBookingAction(["lab_technician"], "verify_result"), false);
  assert.equal(canManageBookingAction(["result_verifier"], "get_pending_result"), true);
  assert.equal(canManageBookingAction(["branch_staff"], "get_pending_result"), false);
  assert.equal(canVerifyBookingResult(["result_verifier"], "reviewer", "uploader"), true);
  assert.equal(canVerifyBookingResult(["result_verifier"], "same-user", "same-user"), false);
  assert.equal(canVerifyBookingResult(["administrator"], "same-user", "same-user"), false);
  assert.equal(canVerifyBookingResult(["result_verifier"], "reviewer", null), true);
});

test("result publication is only the final step after upload review", () => {
  assert.deepEqual(getBookingTransition("submit_result"), {
    from: "approved",
    to: "result_pending_review",
  });
  assert.deepEqual(getBookingTransition("verify_result"), {
    from: "result_pending_review",
    to: "results_ready",
  });
  assert.equal(getBookingTransition("publish_result"), null);
  assert.equal(getBookingTransition("toString"), null);
  assert.equal(canManageBookingAction(["administrator"], "toString"), false);
});
