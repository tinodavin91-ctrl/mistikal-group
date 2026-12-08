import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const config = window.MISTIKAL_SUPABASE_CONFIG || {};
const branchNames = {
  accra: "Accra — Main Laboratory",
  kumasi: "Kumasi — Ashanti Branch",
  tema: "Tema — Harbour Diagnostics",
  takoradi: "Takoradi — Western Branch",
  tamale: "Tamale — Northern Branch"
};
const appointmentStatuses = {
  pending: "Awaiting branch approval",
  approved: "Approved",
  rejected: "Not approved",
  results_ready: "Results ready"
};
const supabase = config.url && config.anonKey
  ? createClient(config.url, config.anonKey)
  : null;

const appointmentForm = document.getElementById("appointmentBookingForm");
const homeBookingForm = document.getElementById("homeBookingForm");
const bookingConfirmation = document.getElementById("bookingConfirmationBox");
const bookingMessage = document.getElementById("bookingSystemMessage");
const homeBookingMessage = document.getElementById("homeBookingMessage");
const branchMessage = document.getElementById("branchStaffMessage");
const bookingReference = document.getElementById("confirmRefCode");
const bookingSummary = document.getElementById("confirmSummaryText");
const portalForm = document.getElementById("portalLookupForm");
const portalInput = document.getElementById("portalRefInput");
const portalResult = document.getElementById("portalLookupResult");
const branchLoginForm = document.getElementById("branchStaffLoginForm");
const branchWorkspace = document.getElementById("branchStaffWorkspace");
const branchQueue = document.getElementById("branchStaffQueue");
const branchName = document.getElementById("branchStaffBranchName");
let queueRefreshTimer;

function showMessage(element, message) {
  if (element) element.textContent = message;
}

function setBookingSystemUnavailable() {
  const message = "Online booking is not active yet. Please call +233 594 381 777.";
  showMessage(bookingMessage, message);
  showMessage(homeBookingMessage, message);
  showMessage(branchMessage, "Branch staff access is not configured yet.");
}

async function functionErrorMessage(error) {
  if (error && error.context instanceof Response) {
    try {
      const body = await error.context.clone().json();
      if (typeof body.error === "string") return body.error;
    } catch {
      return error.message || "The request failed. Please try again.";
    }
  }
  return error && error.message ? error.message : "The request failed. Please try again.";
}

function getLocalDate() {
  const now = new Date();
  const localOffset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - localOffset).toISOString().slice(0, 10);
}

const today = getLocalDate();
["apptDate", "homeDate"].forEach((id) => {
  const input = document.getElementById(id);
  if (input) {
    input.min = today;
    if (!input.value) input.value = today;
  }
});

async function createBooking(payload, form, messageElement) {
  if (!supabase) {
    setBookingSystemUnavailable();
    return;
  }

  const submitButton = form.querySelector('button[type="submit"]');
  if (submitButton) submitButton.disabled = true;
  showMessage(messageElement, "Submitting your booking to the selected branch…");

  try {
    const { data, error } = await supabase.functions.invoke("create-booking", { body: payload });
    if (error) throw new Error(await functionErrorMessage(error));
    if (!data || typeof data.reference !== "string") {
      throw new Error("The branch did not confirm the booking. Please try again.");
    }

    bookingReference.textContent = data.reference;
    bookingSummary.textContent =
      `${payload.test_name} at ${branchNames[payload.branch_id]} on ${payload.appointment_date} ` +
      `(${payload.appointment_time})${payload.collection_type === "home" ? ` — home collection: ${payload.collection_address}` : ""}.`;
    bookingConfirmation.hidden = false;
    if (form === appointmentForm) appointmentForm.hidden = true;
    if (form === homeBookingForm) {
      document.getElementById("bookingModal").hidden = true;
      document.getElementById("appointmentFormCard").scrollIntoView({ behavior: "smooth", block: "center" });
    }
    showMessage(messageElement, "");
  } catch (error) {
    showMessage(messageElement, error.message);
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
}

appointmentForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const payload = {
    patient_name: document.getElementById("apptName").value.trim(),
    patient_phone: document.getElementById("apptPhone").value.trim(),
    patient_email: document.getElementById("apptEmail").value.trim(),
    test_name: document.getElementById("apptTest").value,
    branch_id: document.getElementById("apptBranch").value,
    appointment_date: document.getElementById("apptDate").value,
    appointment_time: document.getElementById("apptTime").value,
    collection_type: "branch"
  };
  void createBooking(payload, appointmentForm, bookingMessage);
});

homeBookingForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const payload = {
    patient_name: document.getElementById("patientName").value.trim(),
    patient_phone: document.getElementById("patientPhone").value.trim(),
    patient_email: "",
    test_name: document.getElementById("homeBookingTest").value.trim(),
    branch_id: document.getElementById("homeBranch").value,
    appointment_date: document.getElementById("homeDate").value,
    appointment_time: document.getElementById("homeTime").value,
    collection_type: "home",
    collection_address: document.getElementById("patientCity").value.trim()
  };
  void createBooking(payload, homeBookingForm, homeBookingMessage);
});

document.getElementById("copyBookingRefBtn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(bookingReference.textContent);
    showMessage(document.getElementById("bookingCopyMessage"), "Booking code copied. Keep it private for status and result access.");
  } catch {
    showMessage(document.getElementById("bookingCopyMessage"), "Copy was unavailable. Please select and copy the booking code above.");
  }
});

document.getElementById("checkBookingStatusLink").addEventListener("click", () => {
  portalInput.value = bookingReference.textContent;
  portalInput.focus();
});

document.getElementById("resetBookingBtn").addEventListener("click", () => {
  appointmentForm.reset();
  homeBookingForm.reset();
  document.getElementById("apptDate").value = today;
  document.getElementById("homeDate").value = today;
  bookingConfirmation.hidden = true;
  appointmentForm.hidden = false;
  showMessage(bookingMessage, "");
  showMessage(homeBookingMessage, "");
  showMessage(document.getElementById("bookingCopyMessage"), "");
});

portalInput.addEventListener("input", () => {
  portalInput.value = portalInput.value.toUpperCase();
  portalInput.setCustomValidity("");
  portalResult.hidden = true;
});

portalForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const reference = portalInput.value.trim().toUpperCase();
  if (!/^MDG-\d{4}-[A-F0-9]{32}$/.test(reference)) {
    portalInput.setCustomValidity("Enter the full booking code shown when you booked.");
    portalInput.reportValidity();
    return;
  }
  portalInput.setCustomValidity("");
  portalResult.hidden = false;
  portalResult.textContent = "Checking your booking…";
  if (!supabase) {
    portalResult.textContent = "Online status lookup is not active yet. Please call +233 594 381 777.";
    return;
  }

  const submitButton = portalForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    const { data, error } = await supabase.functions.invoke("lookup-booking", {
      body: { reference }
    });
    if (error) throw new Error(await functionErrorMessage(error));
    const status = appointmentStatuses[data.status] || "Status unavailable";
    portalResult.textContent =
      `Status: ${status}. Test: ${data.test}. Branch: ${data.branch}. ` +
      `Appointment: ${data.appointmentDate} (${data.appointmentTime}).`;
    if (data.resultUrl) {
      const link = document.createElement("a");
      link.href = data.resultUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = " Open your PDF result (link expires in 10 minutes).";
      portalResult.append(" ", link);
    }
  } catch (error) {
    portalResult.textContent = error.message;
  } finally {
    submitButton.disabled = false;
  }
});

function addText(parent, tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  parent.append(element);
  return element;
}

async function manageBooking(bookingId, action, resultPath) {
  const body = { booking_id: bookingId, action };
  if (resultPath) body.result_path = resultPath;
  const { data, error } = await supabase.functions.invoke("manage-booking", { body });
  if (error) throw new Error(await functionErrorMessage(error));
  return data;
}

function actionButton(label, action, bookingId) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "map-locate-btn";
  button.textContent = label;
  button.addEventListener("click", async () => {
    button.disabled = true;
    showMessage(branchMessage, "Updating booking…");
    try {
      await manageBooking(bookingId, action);
      showMessage(branchMessage, "Booking updated.");
      await loadBranchQueue();
    } catch (error) {
      showMessage(branchMessage, error.message);
      button.disabled = false;
    }
  });
  return button;
}

function scheduleQueueRefresh() {
  window.clearInterval(queueRefreshTimer);
  queueRefreshTimer = window.setInterval(() => {
    if (document.getElementById("branchStaffPortal").open && !branchWorkspace.hidden) {
      void loadBranchQueue();
    }
  }, 30000);
}

async function publishResult(booking, file, button) {
  if (!file || file.type !== "application/pdf" || file.size > 10 * 1024 * 1024) {
    showMessage(branchMessage, "Choose a PDF report smaller than 10 MB.");
    return;
  }

  button.disabled = true;
  showMessage(branchMessage, "Uploading the report securely…");
  const path = `${booking.branch_id}/${booking.id}/report.pdf`;
  try {
    const { error: uploadError } = await supabase.storage
      .from("diagnostic-results")
      .upload(path, file, { upsert: true, contentType: "application/pdf" });
    if (uploadError) throw uploadError;
    await manageBooking(booking.id, "publish_result", path);
    showMessage(branchMessage, "Result published. The patient can now use their booking code to access it.");
    await loadBranchQueue();
  } catch (error) {
    showMessage(branchMessage, error.message || "The report could not be published.");
    button.disabled = false;
  }
}

async function loadBranchQueue() {
  if (!supabase) return;
  showMessage(branchMessage, "Loading branch bookings…");
  const { data: staff, error: staffError } = await supabase
    .from("diagnostic_branch_staff")
    .select("branch_id")
    .maybeSingle();
  if (staffError) {
    branchWorkspace.hidden = true;
    showMessage(branchMessage, "Your branch assignment could not be loaded.");
    return;
  }
  if (!staff) {
    branchWorkspace.hidden = true;
    showMessage(branchMessage, "This account has no assigned branch. Ask the diagnostics administrator to grant access.");
    return;
  }

  branchName.textContent = `${branchNames[staff.branch_id] || "Assigned branch"} bookings`;
  branchLoginForm.hidden = true;
  branchWorkspace.hidden = false;
  const { data: bookings, error } = await supabase
    .from("diagnostic_bookings")
    .select("id, patient_name, patient_phone, patient_email, test_name, branch_id, appointment_date, appointment_time, collection_type, collection_address, status, created_at")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    showMessage(branchMessage, "The branch queue could not be loaded. Please refresh and try again.");
    return;
  }

  branchQueue.replaceChildren();
  if (!bookings.length) {
    addText(branchQueue, "p", "There are no bookings for this branch yet.");
  }
  bookings.forEach((booking) => {
    const card = document.createElement("article");
    card.className = "branch-booking-row";
    addText(card, "h4", `${booking.test_name} — ${appointmentStatuses[booking.status]}`);
    addText(card, "p", `Patient: ${booking.patient_name}`);
    addText(card, "p", `Phone: ${booking.patient_phone}${booking.patient_email ? ` · Email: ${booking.patient_email}` : ""}`);
    addText(card, "p", `Appointment: ${booking.appointment_date} (${booking.appointment_time})`);
    addText(card, "p", booking.collection_type === "home"
      ? `Home collection: ${booking.collection_address}`
      : "Collection at branch");
    addText(card, "p", `Booking received: ${new Date(booking.created_at).toLocaleString()}`);

    const actions = document.createElement("div");
    actions.className = "branch-booking-actions";
    if (booking.status === "pending") {
      actions.append(
        actionButton("Approve", "approve", booking.id),
        actionButton("Reject", "reject", booking.id)
      );
    } else if (booking.status === "approved") {
      const fileInput = document.createElement("input");
      fileInput.type = "file";
      fileInput.accept = "application/pdf,.pdf";
      fileInput.setAttribute("aria-label", `PDF result for ${booking.patient_name}`);
      const publishButton = document.createElement("button");
      publishButton.type = "button";
      publishButton.className = "map-locate-btn";
      publishButton.textContent = "Upload and publish result";
      publishButton.addEventListener("click", () => {
        void publishResult(booking, fileInput.files[0], publishButton);
      });
      actions.append(fileInput, publishButton);
    }
    card.append(actions);
    branchQueue.append(card);
  });
  showMessage(branchMessage, "");
  scheduleQueueRefresh();
}

branchLoginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabase) {
    setBookingSystemUnavailable();
    return;
  }
  const button = branchLoginForm.querySelector('button[type="submit"]');
  button.disabled = true;
  showMessage(branchMessage, "Signing in…");
  try {
    const { error } = await supabase.auth.signInWithPassword({
      email: document.getElementById("branchStaffEmail").value.trim(),
      password: document.getElementById("branchStaffPassword").value
    });
    if (error) throw error;
    await loadBranchQueue();
  } catch (error) {
    showMessage(branchMessage, error.message || "Sign-in failed.");
  } finally {
    button.disabled = false;
  }
});

document.getElementById("branchStaffSignOut").addEventListener("click", async () => {
  const { error } = await supabase.auth.signOut();
  if (error) {
    showMessage(branchMessage, "Could not sign out. Please try again.");
    return;
  }
  window.clearInterval(queueRefreshTimer);
  branchWorkspace.hidden = true;
  branchLoginForm.hidden = false;
  showMessage(branchMessage, "Signed out.");
});

document.getElementById("branchRefreshQueue").addEventListener("click", () => {
  void loadBranchQueue();
});

document.getElementById("branchStaffPortal").addEventListener("toggle", async (event) => {
  if (!event.currentTarget.open || !supabase) return;
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    showMessage(branchMessage, "Your staff session could not be checked. Please sign in again.");
    return;
  }
  if (data.session) {
    await loadBranchQueue();
  }
});

if (!supabase) {
  setBookingSystemUnavailable();
} else {
  supabase.auth.onAuthStateChange((_event, session) => {
    if (session && document.getElementById("branchStaffPortal").open) {
      window.setTimeout(() => void loadBranchQueue(), 0);
    }
  });
}
