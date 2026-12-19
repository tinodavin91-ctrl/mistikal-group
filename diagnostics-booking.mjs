import accountApi from "./customer-account.mjs?v=20261219d";
import {
  checkStaffAccess,
  getStaffScope,
  staffCanWrite,
} from "./staff-access.mjs?v=20261219d";
import {
  createBooking,
  escapeHtml,
  listBranches,
  listTests,
  lookupBooking,
} from "./storefront-api.mjs?v=20261219d";

const branchNames = {
  accra: "Accra — Main Laboratory",
  kumasi: "Kumasi — Ashanti Branch",
  tema: "Tema — Harbour Diagnostics",
  takoradi: "Takoradi — Western Branch",
  tamale: "Tamale — Northern Branch",
};

const appointmentStatuses = {
  pending: "Awaiting branch approval",
  approved: "Approved",
  sample_collected: "Sample collected",
  processing: "Processing",
  ready: "Results ready",
  completed: "Completed",
  cancelled: "Cancelled",
};

const testImages = [
  [/blood count|cbc|haemat|hemat/i, "assets/test-cbc-analyzer.png"],
  [/malaria|parasit/i, "assets/test-malaria-smear.jpg"],
  [/diabet|glucose|hba1c|endocrin/i, "assets/test-diabetes-meter.jpg"],
  [/kidney|renal/i, "assets/test-kidney-anatomy.png"],
  [/urinal|urine/i, "assets/test-urinalysis-strips.jpg"],
  [/stool/i, "assets/test-stool-microscopy.jpg"],
  [/pregnan|serolog|immun/i, "assets/test-pregnancy-positive.jpg"],
  [/blood group|transfus/i, "assets/test-blood-group.jpg"],
];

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
const branchNameHeading = document.getElementById("branchStaffBranchName");
const branchPortal = document.getElementById("branchStaffPortal");
const diagGrid = document.getElementById("popularDiagGrid");

let liveTests = [];
let liveBranches = [];

function showMessage(element, message) {
  if (element) element.textContent = message;
}

function setBookingSystemUnavailable() {
  const message = "Online booking is not active yet. Please call +233 594 381 777.";
  showMessage(bookingMessage, message);
  showMessage(homeBookingMessage, message);
  showMessage(branchMessage, "Branch staff access is not configured yet.");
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

// ---------------------------------------------------------------------------
// Live catalogue: tests + branches from Neon
// ---------------------------------------------------------------------------
function testImageFor(test) {
  const haystack = `${test.department || ""} ${test.name || ""}`;
  const match = testImages.find(([pattern]) => pattern.test(haystack));
  return match ? match[1] : "assets/lab-wellness.jpg";
}

function renderTestCards(tests) {
  if (!diagGrid) return;
  diagGrid.replaceChildren();

  if (!tests.length) {
    diagGrid.innerHTML =
      '<div class="diag-test-item" style="grid-column:1/-1;text-align:center;padding:28px">' +
      "<div><h3>No diagnostic tests are available yet</h3>" +
      '<p style="color:#64748b;margin-top:6px">Please call +233 594 381 777 or check back soon.</p></div></div>';
    window.MistikalDiagnosticsUi?.refreshTestItems?.();
    window.MistikalDiagnosticsUi?.applyAllFilters?.();
    return;
  }

  tests.forEach((test) => {
    const article = document.createElement("article");
    article.className = "diag-test-item";
    article.dataset.dept = test.department || "General";
    article.dataset.price = String(Number(test.price || 0));
    article.dataset.sample = test.sampleType || "Blood";
    article.dataset.turnaround = test.turnaround || "Same Day";
    article.dataset.name = test.name;

    const description = test.description || `${test.department || "Diagnostic"} test at Mistikal Diagnostics.`;
    const price = Number(test.price || 0).toFixed(2);
    const image = testImageFor(test);

    article.innerHTML =
      '<div class="test-item-top">' +
        `<img src="${escapeHtml(image)}" alt="${escapeHtml(test.name)}" loading="lazy" width="360" height="254">` +
        "<div>" +
          `<h3>${escapeHtml(test.name)}</h3>` +
          `<strong class="test-price">GHS ${escapeHtml(price)}</strong>` +
          '<div class="test-meta">' +
            `<span><i class="fas fa-droplet"></i> ${escapeHtml(test.sampleType || "Sample")}</span>` +
            `<span><i class="far fa-clock"></i> ${escapeHtml(test.turnaround || "Same Day")}</span>` +
          "</div>" +
        "</div>" +
      "</div>" +
      '<div class="test-item-actions">' +
        `<button type="button" class="btn-view-details" data-desc="${escapeHtml(description)}">View Details</button>` +
        `<button type="button" class="btn-book-item" data-appt="${escapeHtml(test.name)}">Request Test</button>` +
      "</div>";

    diagGrid.appendChild(article);
  });

  window.MistikalDiagnosticsUi?.refreshTestItems?.();
  window.MistikalDiagnosticsUi?.applyAllFilters?.();
}

function renderDepartmentControls(tests) {
  const departments = Array.from(
    new Set(tests.map((test) => test.department).filter(Boolean))
  ).sort();

  const deptSelect = document.getElementById("filterDept");
  if (deptSelect) {
    const current = deptSelect.value;
    deptSelect.innerHTML = '<option value="">Department (All)</option>' +
      departments.map((dept) => `<option value="${escapeHtml(dept)}">${escapeHtml(dept)}</option>`).join("");
    deptSelect.value = departments.includes(current) ? current : "";
  }

  const tiles = document.getElementById("deptTilesGrid");
  if (tiles && departments.length) {
    tiles.innerHTML = departments
      .map((dept) => {
        const key = dept.toLowerCase();
        const icon = key.includes("haem") || key.includes("hem") ? "fa-droplet"
          : key.includes("micro") ? "fa-bacterium"
          : key.includes("sero") || key.includes("immun") ? "fa-shield-virus"
          : key.includes("parasit") ? "fa-mosquito"
          : key.includes("histo") ? "fa-microscope"
          : key.includes("endocrin") ? "fa-atom"
          : key.includes("urin") ? "fa-vial"
          : key.includes("blood bank") ? "fa-hand-holding-droplet"
          : key.includes("molecul") || key.includes("dna") ? "fa-dna"
          : "fa-flask-vial";
        return `<button type="button" class="dept-tile" data-dept="${escapeHtml(dept)}">
          <span class="tile-icon"><i class="fas ${icon}"></i></span>
          <span>${escapeHtml(dept)}</span>
        </button>`;
      })
      .join("");
  }

  const sampleSelect = document.getElementById("filterSample");
  const samples = Array.from(new Set(tests.map((test) => test.sampleType).filter(Boolean))).sort();
  if (sampleSelect && samples.length) {
    const current = sampleSelect.value;
    sampleSelect.innerHTML = '<option value="">Sample Type (All)</option>' +
      samples.map((sample) => `<option value="${escapeHtml(sample)}">${escapeHtml(sample)}</option>`).join("");
    sampleSelect.value = samples.includes(current) ? current : "";
  }

  const turnaroundSelect = document.getElementById("filterTurnaround");
  const turnarounds = Array.from(new Set(tests.map((test) => test.turnaround).filter(Boolean))).sort();
  if (turnaroundSelect && turnarounds.length) {
    const current = turnaroundSelect.value;
    turnaroundSelect.innerHTML = '<option value="">Turnaround Time (All)</option>' +
      turnarounds.map((item) => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join("");
    turnaroundSelect.value = turnarounds.includes(current) ? current : "";
  }
}

function populateTestSelect(tests) {
  const select = document.getElementById("apptTest");
  if (!select) return;
  select.replaceChildren();
  if (!tests.length) {
    select.appendChild(new Option("No tests available yet", ""));
    return;
  }
  const groups = new Map();
  tests.forEach((test) => {
    const dept = test.department || "General";
    if (!groups.has(dept)) groups.set(dept, []);
    groups.get(dept).push(test);
  });
  groups.forEach((items, dept) => {
    const group = document.createElement("optgroup");
    group.label = dept;
    items.forEach((test) => {
      group.appendChild(new Option(`${test.name} — GHS ${Number(test.price || 0).toFixed(2)}`, test.name));
    });
    select.appendChild(group);
  });
}

function populateBranchSelects(branches) {
  const options = branches.length
    ? branches.map((branch) => {
        const label = [branch.name, branch.city].filter(Boolean).join(" — ");
        return { value: branch.name, label };
      })
    : [{ value: "", label: "No branches accepting bookings yet" }];

  ["apptBranch", "homeBranch"].forEach((id) => {
    const select = document.getElementById(id);
    if (!select) return;
    const current = select.value;
    select.innerHTML = options
      .map((option) => `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)}</option>`)
      .join("");
    if (options.some((option) => option.value === current)) select.value = current;
  });

  const branchFilter = document.getElementById("filterBranch");
  if (branchFilter && branches.length) {
    branchFilter.innerHTML = '<option value="">Branch (All Ghana)</option>' +
      branches.map((branch) => {
        const label = [branch.name, branch.city].filter(Boolean).join(" — ");
        return `<option value="${escapeHtml(branch.name)}">${escapeHtml(label)}</option>`;
      }).join("");
  }
}

async function loadLiveCatalog() {
  const [testsResult, branchesResult] = await Promise.all([
    listTests().catch(() => ({ data: null, error: "unreachable" })),
    listBranches().catch(() => ({ data: null, error: "unreachable" })),
  ]);

  if (testsResult && !testsResult.error && Array.isArray(testsResult.data)) {
    liveTests = testsResult.data;
    renderDepartmentControls(liveTests);
    populateTestSelect(liveTests);
    renderTestCards(liveTests);
  }

  if (branchesResult && !branchesResult.error && Array.isArray(branchesResult.data)) {
    liveBranches = branchesResult.data;
    populateBranchSelects(liveBranches);
  }
}

// ---------------------------------------------------------------------------
// Booking creation
// ---------------------------------------------------------------------------
async function createBookingFromForm(payload, form, messageElement) {
  const submitButton = form.querySelector('button[type="submit"]');
  if (submitButton) submitButton.disabled = true;
  showMessage(messageElement, "Submitting your booking to the selected branch...");

  try {
    if (!payload.test_name) {
      throw new Error("Choose a diagnostic test.");
    }
    if (!payload.branch) {
      throw new Error("Choose an available diagnostics branch.");
    }
    const result = await createBooking(payload);
    if (result.error) throw new Error(result.error);
    const data = result.data;

    bookingReference.textContent = data.reference;
    bookingSummary.textContent =
      `${data.testName} at ${data.branch} on ${data.appointmentDate} ` +
      `(${data.appointmentTime})` +
      (data.collectionType === "home" ? ` — home collection: ${data.collectionAddress}` : "") + ".";
    bookingConfirmation.hidden = false;
    document.getElementById("confirmBookingStatus").textContent = "Status: Awaiting branch approval.";
    if (form === appointmentForm) appointmentForm.hidden = true;
    if (form === homeBookingForm) {
      document.getElementById("bookingModal").hidden = true;
      document.getElementById("appointmentFormCard").scrollIntoView({ behavior: "smooth", block: "center" });
    }
    showMessage(messageElement, "");
  } catch (error) {
    showMessage(messageElement, error.message || "Your booking could not be submitted. Please try again.");
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
}

appointmentForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const payload = {
    patientName: document.getElementById("apptName").value.trim(),
    patientPhone: document.getElementById("apptPhone").value.trim(),
    patientEmail: document.getElementById("apptEmail").value.trim(),
    testName: document.getElementById("apptTest").value,
    branch: document.getElementById("apptBranch").value,
    appointmentDate: document.getElementById("apptDate").value,
    appointmentTime: document.getElementById("apptTime").value,
    collectionType: "branch",
    collectionAddress: "",
    notes: "",
  };
  void createBookingFromForm(payload, appointmentForm, bookingMessage);
});

homeBookingForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const payload = {
    patientName: document.getElementById("patientName").value.trim(),
    patientPhone: document.getElementById("patientPhone").value.trim(),
    patientEmail: "",
    testName: document.getElementById("homeBookingTest").value.trim(),
    branch: document.getElementById("homeBranch").value,
    appointmentDate: document.getElementById("homeDate").value,
    appointmentTime: document.getElementById("homeTime").value,
    collectionType: "home",
    collectionAddress: document.getElementById("patientCity").value.trim(),
    notes: "",
  };
  void createBookingFromForm(payload, homeBookingForm, homeBookingMessage);
});

// ---------------------------------------------------------------------------
// Confirmation controls
// ---------------------------------------------------------------------------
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

// ---------------------------------------------------------------------------
// Public booking lookup (status by reference)
// ---------------------------------------------------------------------------
portalInput.addEventListener("input", () => {
  portalInput.value = portalInput.value.toUpperCase();
  portalInput.setCustomValidity("");
  portalResult.hidden = true;
});

portalForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const reference = portalInput.value.trim().toUpperCase();
  if (reference.length < 4) {
    portalInput.setCustomValidity("Enter the booking code shown when you booked.");
    portalInput.reportValidity();
    return;
  }
  portalInput.setCustomValidity("");
  portalResult.hidden = false;
  portalResult.textContent = "Checking your booking...";

  const submitButton = portalForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    const result = await lookupBooking(reference);
    if (result.error) throw new Error(result.error);
    const data = result.data;
    if (!data) {
      portalResult.textContent = "No booking was found for that code. Check the code and try again.";
      return;
    }
    const status = appointmentStatuses[data.status] || data.status || "Status unavailable";
    const appointment = [data.appointmentDate, data.appointmentTime].filter(Boolean).join(" ");
    portalResult.textContent =
      `Status: ${status}. Test: ${data.testName}. Branch: ${data.branch}.` +
      (appointment ? ` Appointment: ${appointment}.` : "") +
      (data.collectionType === "home" ? ` Home collection: ${data.collectionAddress}.` : "") +
      " Contact the laboratory if you need help with your report.";
  } catch (error) {
    portalResult.textContent = error.message || "Booking status could not be checked right now.";
  } finally {
    submitButton.disabled = false;
  }
});

// ---------------------------------------------------------------------------
// Branch booking queue (signed-in owner/staff account, Neon Data API + RLS)
// ---------------------------------------------------------------------------
function addText(parent, tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  parent.append(element);
  return element;
}

async function canUseBranchQueue(user) {
  if (!user?.email) return false;
  const access = await checkStaffAccess(accountApi, user);
  if (access.isOwner) return true;
  if (!access.member) return false;
  return staffCanWrite(getStaffScope(access.member.role), "diagnostics");
}

async function loadBranchQueue() {
  const client = accountApi.getClient();
  if (!client) {
    showMessage(branchMessage, "Online accounts are not active yet.");
    return;
  }
  showMessage(branchMessage, "Loading bookings...");
  const { data, error } = await client
    .from("diagnostics_bookings")
    .select("id, reference, patient_name, phone, email, test_name, branch, appointment_date, appointment_time, collection_type, collection_address, status, notes, created_at")
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    branchWorkspace.hidden = true;
    showMessage(branchMessage, error.message || "Bookings could not be loaded for this account.");
    return;
  }

  branchNameHeading.textContent = "Live diagnostics bookings";
  branchLoginForm.hidden = true;
  branchWorkspace.hidden = false;
  branchQueue.replaceChildren();

  if (!data || !data.length) {
    addText(branchQueue, "p", "There are no bookings yet.");
    showMessage(branchMessage, "");
    return;
  }

  data.forEach((booking) => {
    const card = document.createElement("article");
    card.className = "branch-booking-row";
    addText(card, "h4", `${booking.test_name} — ${appointmentStatuses[booking.status] || booking.status}`);
    addText(card, "p", `Reference: ${booking.reference}`);
    addText(card, "p", `Patient: ${booking.patient_name}`);
    addText(card, "p", `Phone: ${booking.phone}${booking.email ? ` · Email: ${booking.email}` : ""}`);
    addText(card, "p", `Branch: ${booking.branch || branchNames[booking.branch] || "Not selected"}`);
    addText(card, "p", `Appointment: ${booking.appointment_date || "—"}${booking.appointment_time ? ` (${booking.appointment_time})` : ""}`);
    addText(card, "p", booking.collection_type === "home"
      ? `Home collection: ${booking.collection_address}`
      : "Collection at branch");
    if (booking.notes) addText(card, "p", `Notes: ${booking.notes}`);
    addText(card, "p", `Received: ${new Date(booking.created_at).toLocaleString()}`);

    const actions = document.createElement("div");
    actions.className = "branch-booking-actions";
    const select = document.createElement("select");
    select.setAttribute("aria-label", `Status for ${booking.reference}`);
    Object.entries(appointmentStatuses).forEach(([value, label]) => {
      select.appendChild(new Option(label, value, false, value === booking.status));
    });
    const save = document.createElement("button");
    save.type = "button";
    save.className = "map-locate-btn";
    save.textContent = "Update status";
    save.addEventListener("click", async () => {
      save.disabled = true;
      showMessage(branchMessage, "Updating booking status...");
      const { error: updateError } = await client
        .from("diagnostics_bookings")
        .update({ status: select.value })
        .eq("id", booking.id);
      if (updateError) {
        showMessage(branchMessage, updateError.message || "The booking could not be updated.");
        save.disabled = false;
        return;
      }
      showMessage(branchMessage, "Booking status updated.");
      await loadBranchQueue();
    });
    actions.append(select, save);
    card.append(actions);
    branchQueue.append(card);
  });
  showMessage(branchMessage, "");
}

branchLoginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = branchLoginForm.querySelector('button[type="submit"]');
  button.disabled = true;
  showMessage(branchMessage, "Signing in...");
  try {
    const result = await accountApi.signIn(
      document.getElementById("branchStaffEmail").value.trim(),
      document.getElementById("branchStaffPassword").value
    );
    if (result?.error) throw new Error(result.error.message || "Sign-in failed.");
    const sessionResult = await accountApi.getSession();
    const user = sessionResult?.data?.session?.user || sessionResult?.data?.user;
    if (!user) throw new Error("Sign-in failed. Please try again.");
    if (!(await canUseBranchQueue(user))) {
      await accountApi.signOut();
      throw new Error("Only an authorised owner or diagnostics staff account can access the booking queue.");
    }
    document.getElementById("branchStaffPassword").value = "";
    await loadBranchQueue();
  } catch (error) {
    showMessage(branchMessage, error.message || "Sign-in failed.");
  } finally {
    button.disabled = false;
  }
});

document.getElementById("branchStaffSignOut").addEventListener("click", async () => {
  const { error } = await accountApi.signOut();
  if (error) {
    showMessage(branchMessage, error.message || "Could not sign out. Please try again.");
    return;
  }
  branchWorkspace.hidden = true;
  branchLoginForm.hidden = false;
  showMessage(branchMessage, "Signed out.");
});

document.getElementById("branchRefreshQueue").addEventListener("click", () => {
  void loadBranchQueue();
});

if (branchPortal) {
  branchPortal.addEventListener("toggle", async (event) => {
    if (!event.currentTarget.open) return;
    const { data } = await accountApi.getSession();
    const session = data?.session || null;
    const user = data?.user || session?.user || null;
    if (session && user && (await canUseBranchQueue(user))) {
      await loadBranchQueue();
    }
  });
}

// ---------------------------------------------------------------------------
// Initialise live data
// ---------------------------------------------------------------------------
if (!window.MistikalStorefront?.isConfigured?.()) {
  setBookingSystemUnavailable();
}
void loadLiveCatalog();
