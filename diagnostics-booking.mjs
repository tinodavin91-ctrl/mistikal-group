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
  result_pending_review: "Awaiting authorised verification",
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

function resultReviewActions(booking) {
  const actions = document.createElement("div");
  actions.className = "branch-booking-actions";

  const openButton = document.createElement("button");
  openButton.type = "button";
  openButton.className = "map-locate-btn";
  openButton.textContent = "Open report for review";

  const verifyButton = actionButton("Verify and release result", "verify_result", booking.id);
  verifyButton.disabled = true;

  openButton.addEventListener("click", async () => {
    openButton.disabled = true;
    showMessage(branchMessage, "Preparing a secure report link…");
    try {
      const data = await manageBooking(booking.id, "get_pending_result");
      if (!data || typeof data.resultUrl !== "string") {
        throw new Error("The report link was not returned. Please refresh and try again.");
      }

      const reportLink = document.createElement("a");
      reportLink.href = data.resultUrl;
      reportLink.target = "_blank";
      reportLink.rel = "noopener noreferrer";
      reportLink.className = "map-locate-btn";
      reportLink.textContent = "View secure report (expires in 5 minutes)";
      reportLink.addEventListener("click", () => {
        verifyButton.disabled = false;
        showMessage(branchMessage, "Review the report, then confirm verification to release it.");
      }, { once: true });
      actions.insertBefore(reportLink, verifyButton);
      showMessage(branchMessage, "Report access recorded. Open the secure link to review the PDF.");
    } catch (error) {
      showMessage(branchMessage, error.message || "The report could not be opened.");
    } finally {
      openButton.disabled = false;
    }
  });

  actions.append(openButton, verifyButton);
  return actions;
}

function scheduleQueueRefresh() {
  window.clearInterval(queueRefreshTimer);
  queueRefreshTimer = window.setInterval(() => {
    if (document.getElementById("branchStaffPortal").open && !branchWorkspace.hidden) {
      void loadBranchQueue();
    }
  }, 30000);
}

async function submitResult(booking, file, button, action) {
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
    await manageBooking(booking.id, action, path);
    showMessage(branchMessage, "Report submitted for authorised verification. It is not yet available to the patient.");
    await loadBranchQueue();
  } catch (error) {
    showMessage(branchMessage, error.message || "The report could not be submitted for verification.");
    button.disabled = false;
  }
}

function qualityControlForm(booking) {
  const form = document.createElement("form");
  form.className = "branch-booking-actions";

  const status = document.createElement("select");
  status.setAttribute("aria-label", `Quality-control status for ${booking.test_name}`);
  status.required = true;
  status.append(
    new Option("Select QC result", ""),
    new Option("Passed", "passed"),
    new Option("Failed", "failed")
  );

  const instrument = document.createElement("input");
  instrument.type = "text";
  instrument.required = true;
  instrument.maxLength = 120;
  instrument.placeholder = "Instrument/model";
  instrument.setAttribute("aria-label", `Instrument or model for ${booking.test_name}`);

  const controlLot = document.createElement("input");
  controlLot.type = "text";
  controlLot.required = true;
  controlLot.maxLength = 120;
  controlLot.placeholder = "Control lot";
  controlLot.setAttribute("aria-label", `Control lot for ${booking.test_name}`);

  const save = document.createElement("button");
  save.type = "submit";
  save.className = "map-locate-btn";
  save.textContent = "Record QC";
  addText(form, "p", "Manual QC record only; analyser readings are not imported or validated here.");
  form.append(status, instrument, controlLot, save);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    save.disabled = true;
    showMessage(branchMessage, "Recording quality-control result…");
    try {
      const { error } = await supabase.functions.invoke("manage-booking", {
        body: {
          booking_id: booking.id,
          action: "record_qc",
          qc_status: status.value,
          instrument_name: instrument.value.trim(),
          control_lot: controlLot.value.trim()
        }
      });
      if (error) throw new Error(await functionErrorMessage(error));
      showMessage(branchMessage, "Quality-control result recorded. A failed or outdated QC blocks result release.");
      await loadBranchQueue();
    } catch (error) {
      showMessage(branchMessage, error.message || "The quality-control result could not be recorded.");
      save.disabled = false;
    }
  });

  return form;
}

function addQualityControlSummary(card, booking) {
  const qc = booking.latestQc;
  if (!qc) {
    addText(card, "p", "Quality control: no run recorded.");
    return;
  }
  const timestamp = new Date(qc.created_at).toLocaleString();
  addText(card, "p", `Latest QC: ${qc.status} · ${qc.instrument_name} · control lot ${qc.control_lot} · ${timestamp}`);
}

async function loadBranchQueue() {
  if (!supabase) return;
  showMessage(branchMessage, "Loading branch bookings…");
  const { data, error } = await supabase.functions.invoke("manage-booking", {
    body: { action: "load_queue" }
  });
  if (error) {
    branchWorkspace.hidden = true;
    showMessage(branchMessage, await functionErrorMessage(error));
    return;
  }
  if (!data || !Array.isArray(data.bookings) || !Array.isArray(data.roles)) {
    branchWorkspace.hidden = true;
    showMessage(branchMessage, "The branch queue returned an invalid response. Please refresh and try again.");
    return;
  }

  branchName.textContent = `${data.branch || branchNames[data.branchId] || "Assigned branch"} bookings`;
  branchLoginForm.hidden = true;
  branchWorkspace.hidden = false;
  const bookings = data.bookings;
  const roles = data.roles;
  const { data: sessionData } = await supabase.auth.getSession();
  const currentUserId = sessionData.session?.user.id;
  const canApprove = roles.includes("branch_staff") || roles.includes("administrator");
  const canUpload = roles.includes("lab_technician") || roles.includes("administrator");
  const canVerify = roles.includes("result_verifier") || roles.includes("administrator");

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
    addQualityControlSummary(card, booking);

    const actions = document.createElement("div");
    actions.className = "branch-booking-actions";
    if (booking.status === "pending" && canApprove) {
      actions.append(
        actionButton("Approve", "approve", booking.id),
        actionButton("Reject", "reject", booking.id)
      );
    } else if (booking.status === "approved" && canUpload) {
      actions.append(qualityControlForm(booking));
      const fileInput = document.createElement("input");
      fileInput.type = "file";
      fileInput.accept = "application/pdf,.pdf";
      fileInput.setAttribute("aria-label", `PDF result for ${booking.patient_name}`);
      const publishButton = document.createElement("button");
      publishButton.type = "button";
      publishButton.className = "map-locate-btn";
      publishButton.textContent = "Upload for verification";
      publishButton.disabled = booking.latestQc?.status !== "passed";
      publishButton.addEventListener("click", () => {
        void submitResult(booking, fileInput.files[0], publishButton, "submit_result");
      });
      actions.append(fileInput, publishButton);
    } else if (booking.status === "result_pending_review") {
      if (canUpload) {
        actions.append(qualityControlForm(booking));
        const latestQc = booking.latestQc;
        const reportSubmittedAfterQc = latestQc?.status === "passed"
          && booking.result_uploaded_at
          && new Date(booking.result_uploaded_at) >= new Date(latestQc.created_at);
        if (!reportSubmittedAfterQc) {
          const fileInput = document.createElement("input");
          fileInput.type = "file";
          fileInput.accept = "application/pdf,.pdf";
          fileInput.setAttribute("aria-label", `Replacement PDF result for ${booking.patient_name}`);
          const resubmitButton = document.createElement("button");
          resubmitButton.type = "button";
          resubmitButton.className = "map-locate-btn";
          resubmitButton.textContent = "Re-submit report after QC";
          resubmitButton.disabled = latestQc?.status !== "passed";
          resubmitButton.addEventListener("click", () => {
            void submitResult(booking, fileInput.files[0], resubmitButton, "resubmit_result");
          });
          actions.append(fileInput, resubmitButton);
        }
      }

      const latestQc = booking.latestQc;
      const reportSubmittedAfterQc = latestQc?.status === "passed"
        && booking.result_uploaded_at
        && new Date(booking.result_uploaded_at) >= new Date(latestQc.created_at);
      if (canVerify && currentUserId !== booking.result_uploaded_by && reportSubmittedAfterQc) {
        actions.append(resultReviewActions(booking));
      } else if (canVerify && currentUserId !== booking.result_uploaded_by) {
        addText(actions, "p", "A passing QC run and report submission after that run are required before verification.");
      } else {
        addText(actions, "p", "A different authorised verifier must release this result.");
      }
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
