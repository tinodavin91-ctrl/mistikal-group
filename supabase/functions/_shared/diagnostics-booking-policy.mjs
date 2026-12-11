const rolesByAction = {
  load_queue: ["branch_staff", "lab_technician", "result_verifier", "administrator"],
  approve: ["branch_staff", "administrator"],
  reject: ["branch_staff", "administrator"],
  record_qc: ["lab_technician", "administrator"],
  submit_result: ["lab_technician", "administrator"],
  resubmit_result: ["lab_technician", "administrator"],
  get_pending_result: ["result_verifier", "administrator"],
  verify_result: ["result_verifier", "administrator"],
};

const transitions = {
  approve: { from: "pending", to: "approved" },
  reject: { from: "pending", to: "rejected" },
  submit_result: { from: "approved", to: "result_pending_review" },
  verify_result: { from: "result_pending_review", to: "results_ready" },
};

export function canManageBookingAction(roles, action) {
  const allowedRoles = Object.prototype.hasOwnProperty.call(rolesByAction, action)
    ? rolesByAction[action]
    : null;
  return Array.isArray(roles) && Boolean(allowedRoles?.some((role) => roles.includes(role)));
}

export function canVerifyBookingResult(roles, actorId, uploaderId) {
  return canManageBookingAction(roles, "verify_result")
    && typeof actorId === "string"
    && (uploaderId == null || (typeof uploaderId === "string" && actorId !== uploaderId));
}

export function getBookingTransition(action) {
  return Object.prototype.hasOwnProperty.call(transitions, action)
    ? transitions[action]
    : null;
}
