import portalGate from './business/portal-access.mjs?v=20261219d';

const BOOKING_STATUSES = ['pending', 'approved', 'sample_collected', 'processing', 'ready', 'completed', 'cancelled'];
const STYLE_ID = 'labLiveStyles';

const state = {
  client: null,
  user: null,
  bookings: [],
  tests: [],
  branches: [],
  profiles: [],
  content: [],
  orderSearch: '',
  testSearch: '',
  patientSearch: '',
  selectedRef: null,
  settingsLoaded: false,
  settings: {
    name: 'MISTIKAL Diagnostics',
    openingDays: [1, 2, 3, 4, 5, 6],
    openingTime: '08:00',
    closingTime: '17:00',
    serviceAreas: '',
    newOrderAlerts: true,
    resultReviewAlerts: false,
  },
};

let toastTimer = 0;

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .lab-live-toast {
      position: fixed; right: 18px; bottom: 18px; z-index: 9500;
      max-width: min(360px, calc(100vw - 36px));
      padding: 12px 16px; border-radius: 10px;
      background: #0b2c59; color: #fff;
      font: 600 12px/1.5 Montserrat, Arial, sans-serif;
      box-shadow: 0 16px 40px rgba(4, 19, 45, .35);
    }
    .lab-live-toast[hidden] { display: none; }
    .lab-live-pill {
      display: inline-flex; align-items: center; padding: 4px 9px;
      border-radius: 999px; background: #eef3f9; color: #0b2c59;
      font: 800 9px/1.2 Montserrat, Arial, sans-serif;
      letter-spacing: .04em; text-transform: uppercase; white-space: nowrap;
    }
    .lab-live-pill.is-pending { background: #fff4da; color: #8a5a08; }
    .lab-live-pill.is-approved, .lab-live-pill.is-processing { background: #e6f0ff; color: #1d4ed8; }
    .lab-live-pill.is-sample_collected { background: #ede9fe; color: #5b21b6; }
    .lab-live-pill.is-ready { background: #e0f5ec; color: #0d7a4c; }
    .lab-live-pill.is-completed { background: #e4f7ee; color: #0d7a4c; }
    .lab-live-pill.is-cancelled { background: #fdecec; color: #b42318; }
    .lab-live-select {
      min-height: 32px; border: 1px solid #d7e2ef; border-radius: 7px;
      background: #fff; color: #0b2c59; padding: 4px 8px;
      font: 600 10px Montserrat, Arial, sans-serif;
    }
    .lab-live-muted { color: #6b7f98; font-size: 11px; line-height: 1.55; }
    .lab-live-toolbar {
      display: flex; flex-wrap: wrap; gap: 10px; align-items: center;
      justify-content: space-between; margin: 12px 0;
    }
    .lab-live-toolbar .lab-search { min-width: min(320px, 100%); }
    .lab-live-toolbar .lab-search input { width: 100%; }
    .lab-live-inline { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .lab-live-small-button {
      border: 1px solid #d7e2ef; border-radius: 7px; background: #fff;
      color: #0b2c59; padding: 5px 10px;
      font: 700 9px Montserrat, Arial, sans-serif; cursor: pointer;
    }
    .lab-live-small-button:hover { border-color: #0b2c59; }
    .lab-live-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    .lab-live-form-grid label { display: grid; gap: 6px; font-size: 11px; font-weight: 700; color: #334155; }
    .lab-live-form-grid label.is-full { grid-column: 1 / -1; }
    .lab-live-form-grid input, .lab-live-form-grid select, .lab-live-form-grid textarea {
      width: 100%; min-height: 38px; border: 1px solid #d7e2ef; border-radius: 8px;
      padding: 8px 10px; background: #fff; color: #0b2c59; font: 500 11px Montserrat, Arial, sans-serif;
    }
    .lab-live-form-grid textarea { min-height: 74px; resize: vertical; }
    .lab-live-bars { display: grid; gap: 8px; padding: 4px 0; }
    .lab-live-bar-row { display: grid; grid-template-columns: 120px 1fr 42px; gap: 10px; align-items: center; font-size: 10px; color: #4b6481; }
    .lab-live-bar-track { height: 10px; border-radius: 999px; background: #eef3f9; overflow: hidden; }
    .lab-live-bar-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, #2c6ccf, #0b2c59); }
    .lab-live-timeline { display: grid; gap: 0; margin: 4px 0 0; padding: 0; list-style: none; }
    .lab-live-timeline li { display: flex; gap: 12px; padding: 10px 0; border-bottom: 1px solid #eef3f9; }
    .lab-live-timeline li:last-child { border-bottom: 0; }
    .lab-live-dot { width: 12px; height: 12px; flex: 0 0 12px; margin-top: 3px; border-radius: 50%; background: #dbe5f1; border: 2px solid #fff; box-shadow: 0 0 0 1px #d7e2ef; }
    .lab-live-timeline li.is-done .lab-live-dot { background: #1f9d63; box-shadow: 0 0 0 1px #1f9d63; }
    .lab-live-timeline strong { display: block; color: #0b2c59; font-size: 11px; }
    .lab-live-timeline small { display: block; margin-top: 2px; color: #6b7f98; font-size: 10px; line-height: 1.45; }
    .lab-live-detail-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; margin: 10px 0 14px; }
    .lab-live-detail-grid div { padding: 9px 11px; border: 1px solid #e7eef7; border-radius: 9px; background: #f8fbff; }
    .lab-live-detail-grid span { display: block; color: #6b7f98; font-size: 9px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; }
    .lab-live-detail-grid strong { display: block; margin-top: 3px; color: #0b2c59; font-size: 11px; line-height: 1.4; }
    .lab-live-detail-grid small { display: block; margin-top: 2px; color: #6b7f98; font-size: 9px; line-height: 1.4; }
    .lab-live-error { color: #b42318 !important; }
    @media (max-width: 700px) {
      .lab-live-form-grid { grid-template-columns: 1fr; }
      .lab-live-bar-row { grid-template-columns: 86px 1fr 36px; }
    }
  `;
  document.head.appendChild(style);
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]));
}

function money(value) {
  return 'GHS ' + Number(value || 0).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function humanize(value) {
  const text = String(value || '').replace(/[_-]+/g, ' ').trim();
  return text ? text.replace(/\b\w/g, (char) => char.toUpperCase()) : '—';
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GH', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
}

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GH', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(date);
}

function formatAppointment(booking) {
  const date = booking.appointment_date ? formatDate(booking.appointment_date + 'T00:00:00') : '—';
  return booking.appointment_time ? `${date} · ${booking.appointment_time}` : date;
}

function showToast(message) {
  let toast = document.getElementById('labLiveToast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'labLiveToast';
    toast.className = 'lab-live-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.hidden = true;
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { toast.hidden = true; }, 3400);
}

function page(name) {
  return document.querySelector(`.lab-page[data-page="${name}"]`);
}

function statusPill(status) {
  const value = String(status || '').toLowerCase();
  return `<span class="lab-live-pill is-${esc(value)}">${esc(humanize(value))}</span>`;
}

function statusSelect(booking) {
  return `<select class="lab-live-select" data-booking-status="${esc(booking.id)}" aria-label="Status for ${esc(booking.reference)}">${BOOKING_STATUSES.map((value) => `<option value="${value}" ${value === booking.status ? 'selected' : ''}>${humanize(value)}</option>`).join('')}</select>`;
}

function todayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function isToday(value) {
  if (!value) return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  return date.getFullYear() === new Date().getFullYear()
    && date.getMonth() === new Date().getMonth()
    && date.getDate() === new Date().getDate();
}

function departmentFor(booking) {
  const match = state.tests.find((test) => test.name === booking.test_name);
  return match ? (match.department || 'General') : 'General';
}

function activeTests() {
  return state.tests.filter((test) => test.is_active);
}

function activeBranches() {
  return state.branches.filter((branch) => branch.is_active);
}

function emptyRow(colspan, icon, title, message) {
  return `<tr><td colspan="${colspan}"><div class="lab-empty-state"><i class="fas ${icon}" aria-hidden="true"></i><strong>${esc(title)}</strong><span>${esc(message)}</span></div></td></tr>`;
}

function statCard(label, value, note, icon = 'fa-flask', tone = 'is-blue') {
  return `<article class="lab-stat"><span class="lab-stat-icon ${tone}"><i class="fas ${icon}" aria-hidden="true"></i></span><div><p>${esc(label)}</p><strong>${esc(value)}</strong><small>${esc(note)}</small></div></article>`;
}

function pageStat(label, value) {
  return `<article class="lab-page-stat"><span>${esc(label)}</span><strong>${esc(value)}</strong></article>`;
}

// ---------------------------------------------------------------------------
// Top bar
// ---------------------------------------------------------------------------
function renderShell() {
  const note = document.querySelector('.lab-connection-note span');
  if (note) {
    note.textContent = 'Live diagnostics workspace connected to Neon. Bookings, tests, branches and settings are stored in Postgres and protected by owner-only access policies.';
  }
  const badge = document.querySelector('.lab-sample-badge');
  if (badge) badge.textContent = 'Live Neon data';
  const topStrong = document.querySelector('.lab-topbar .lab-user strong');
  if (topStrong) topStrong.textContent = state.user?.email ? `Owner · ${state.user.email}` : 'Diagnostics owner workspace';
  const topSub = document.querySelector('.lab-topbar .lab-user div span');
  if (topSub) topSub.textContent = 'MISTIKAL Diagnostics - Laboratory Portal';
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------
function renderDashboard() {
  const section = page('dashboard');
  if (!section) return;
  const bookings = state.bookings;
  const today = bookings.filter((booking) => isToday(booking.created_at));
  const completed = bookings.filter((booking) => booking.status === 'completed');
  const pendingResults = bookings.filter((booking) => ['approved', 'sample_collected', 'processing'].includes(booking.status));
  const homeCollections = bookings.filter((booking) => booking.collection_type === 'home');
  const recent = bookings.slice(0, 6);
  const completionRate = bookings.length ? Math.round((completed.length / bookings.length) * 100) : 0;

  const recentRows = recent.length ? recent.map((booking) => `
    <tr>
      <td><strong>${esc(booking.reference)}</strong></td>
      <td>${esc(booking.patient_name)}</td>
      <td>${esc(booking.test_name)}</td>
      <td>${esc(departmentFor(booking))}</td>
      <td>${esc(booking.collection_type === 'home' ? 'Home collection' : 'Branch visit')}</td>
      <td>${statusSelect(booking)}</td>
      <td>${esc(formatDate(booking.created_at))}</td>
      <td><button class="lab-live-small-button" type="button" data-open-booking="${esc(booking.reference)}">Open</button></td>
    </tr>`).join('') : emptyRow(8, 'fa-inbox', 'No bookings yet', 'Bookings created on the public Diagnostics page will appear here.');

  const statusCounts = BOOKING_STATUSES.map((status) => ({
    status,
    count: bookings.filter((booking) => booking.status === status).length,
  }));
  const maxStatus = Math.max(...statusCounts.map((row) => row.count), 1);

  const branchTotals = activeBranches().map((branch) => ({
    name: branch.name,
    city: branch.city,
    count: bookings.filter((booking) => booking.branch === branch.name).length,
  }));

  const branchHtml = branchTotals.length
    ? `<div class="lab-live-bars">${branchTotals.map((branch) => `
        <div class="lab-live-bar-row">
          <span>${esc(branch.name)}</span>
          <span class="lab-live-bar-track"><span class="lab-live-bar-fill" style="width:${Math.max(2, Math.round((branch.count / Math.max(...branchTotals.map((item) => item.count), 1)) * 100))}%"></span></span>
          <strong>${branch.count}</strong>
        </div>`).join('')}</div>`
    : `<div class="lab-empty-state"><i class="fas fa-hospital" aria-hidden="true"></i><strong>No active branches</strong><span>Add diagnostics branches in the Prime Admin dashboard.</span></div>`;

  const activity = bookings.slice(0, 6);
  const activityHtml = activity.length ? `
    <div class="lab-live-timeline">
      ${activity.map((booking) => `
        <li class="is-done">
          <span class="lab-live-dot"></span>
          <div>
            <strong>${esc(booking.reference)} · ${esc(humanize(booking.status))}</strong>
            <small>${esc(booking.patient_name)} · ${esc(booking.test_name)} · updated ${esc(formatDateTime(booking.updated_at || booking.created_at))}</small>
          </div>
        </li>`).join('')}
    </div>` : `<div class="lab-empty-state"><i class="fas fa-clock-rotate-left" aria-hidden="true"></i><strong>No recent activity</strong><span>Booking updates will appear here once records exist.</span></div>`;

  section.innerHTML = `
    <section class="lab-stats" aria-label="Live laboratory summary">
      ${statCard("Today's Orders", String(today.length), 'Bookings created today', 'fa-flask')}
      ${statCard('Completed Tests', String(completed.length), `${completionRate}% of all bookings`, 'fa-circle-check')}
      ${statCard('Pending Results', String(pendingResults.length), 'Approved, collected or processing', 'fa-clock')}
      ${statCard('Home Collections', String(homeCollections.length), 'Bookings with home collection', 'fa-truck-fast', 'is-violet')}
    </section>
    <div class="lab-content-grid">
      <section class="lab-card lab-orders" aria-labelledby="dashboardOrdersTitle">
        <div class="lab-card-heading">
          <h1 id="dashboardOrdersTitle"><i class="fas fa-chart-column" aria-hidden="true"></i> Recent Laboratory Orders</h1>
          <a class="lab-view-link" href="#lab-orders">View All Orders <i class="fas fa-arrow-right" aria-hidden="true"></i></a>
        </div>
        <div class="lab-table-scroll">
          <table>
            <thead><tr><th>#</th><th>Patient Name</th><th>Test(s)</th><th>Department</th><th>Type</th><th>Status</th><th>Received</th><th>Action</th></tr></thead>
            <tbody>${recentRows}</tbody>
          </table>
        </div>
      </section>
      <section class="lab-card lab-performance" aria-labelledby="performanceTitle">
        <h2 id="performanceTitle"><i class="fas fa-chart-line" aria-hidden="true"></i> Lab Performance</h2>
        <div class="lab-performance-empty" aria-label="Completion rate"><strong>${completionRate}%</strong></div>
        <p><strong>Booking completion rate</strong><span>${completed.length} completed of ${bookings.length} booking(s)</span></p>
        <div class="lab-performance-footer"><span><i class="far fa-clock" aria-hidden="true"></i> Active workload</span><strong>${pendingResults.length}</strong></div>
      </section>
      <section class="lab-card lab-workflow" aria-labelledby="workflowTitle">
        <div class="lab-card-heading"><h2 id="workflowTitle"><i class="fas fa-clipboard-list" aria-hidden="true"></i> Booking Workflow Tracker</h2><a class="lab-view-link" href="#sample-tracking">View All <i class="fas fa-arrow-right" aria-hidden="true"></i></a></div>
        <div class="lab-live-bars">
          ${statusCounts.map((row) => `
            <div class="lab-live-bar-row">
              <span>${esc(humanize(row.status))}</span>
              <span class="lab-live-bar-track"><span class="lab-live-bar-fill" style="width:${Math.round((row.count / maxStatus) * 100)}%"></span></span>
              <strong>${row.count}</strong>
            </div>`).join('')}
        </div>
      </section>
      <section class="lab-card lab-referrals" aria-labelledby="referralsTitle">
        <div class="lab-card-heading"><h2 id="referralsTitle"><i class="fas fa-building" aria-hidden="true"></i> Branch Coverage</h2><a class="lab-view-link" href="#settings">Branches <i class="fas fa-arrow-right" aria-hidden="true"></i></a></div>
        ${branchHtml}
      </section>
      <section class="lab-card lab-activities" aria-labelledby="activitiesTitle">
        <div class="lab-card-heading"><h2 id="activitiesTitle"><i class="fas fa-clipboard-check" aria-hidden="true"></i> Recent Activities</h2><a class="lab-view-link" href="#sample-tracking">View All <i class="fas fa-arrow-right" aria-hidden="true"></i></a></div>
        ${activityHtml}
      </section>
      <section class="lab-card lab-quick-actions" aria-labelledby="quickActionsTitle">
        <h2 id="quickActionsTitle"><i class="fas fa-bolt" aria-hidden="true"></i> Workspace Sections</h2>
        <div class="lab-action-list">
          <a href="#lab-orders"><i class="fas fa-clipboard-list" aria-hidden="true"></i><span>Lab Orders</span></a>
          <a href="#sample-tracking"><i class="fas fa-vial" aria-hidden="true"></i><span>Sample Tracking</span></a>
          <a href="#patient-records"><i class="fas fa-users" aria-hidden="true"></i><span>Patient Records</span></a>
          <a href="#test-catalogue"><i class="fas fa-book-medical" aria-hidden="true"></i><span>Test Catalogue</span></a>
          <a href="#reports"><i class="fas fa-chart-column" aria-hidden="true"></i><span>Reports</span></a>
        </div>
      </section>
      <aside class="lab-update">
        <i class="fas fa-circle-info" aria-hidden="true"></i>
        <div><strong>Live Neon workspace</strong><p>Bookings, tests, branches and portal settings are stored in Neon. Clinical result entry and reagent inventory are not part of the current schema.</p><a href="#settings">Open workspace settings <i class="fas fa-arrow-right" aria-hidden="true"></i></a></div>
      </aside>
    </div>`;
}

// ---------------------------------------------------------------------------
// Lab orders
// ---------------------------------------------------------------------------
function ordersRowsHtml() {
  const query = state.orderSearch.trim().toLowerCase();
  const rows = state.bookings.filter((booking) => {
    if (!query) return true;
    return [booking.reference, booking.patient_name, booking.phone, booking.email, booking.test_name, booking.branch, booking.status]
      .some((value) => String(value || '').toLowerCase().includes(query));
  });
  if (!rows.length) {
    return emptyRow(8, 'fa-inbox', state.bookings.length ? 'No orders match this search' : 'No live orders yet',
      state.bookings.length ? 'Try another reference, patient name or test.' : 'New public bookings will appear here.');
  }
  return rows.map((booking) => `
    <tr>
      <td><strong>${esc(booking.reference)}</strong><br><small class="lab-live-muted">${esc(formatDate(booking.created_at))}</small></td>
      <td>${esc(booking.patient_name)}<br><small class="lab-live-muted">${esc(booking.phone || booking.email || 'No contact')}</small></td>
      <td>${esc(booking.test_name)}<br><small class="lab-live-muted">${esc(departmentFor(booking))}</small></td>
      <td>${esc(booking.branch || '—')}</td>
      <td>${esc(formatAppointment(booking))}</td>
      <td>${esc(booking.collection_type === 'home' ? 'Home collection' : 'Branch visit')}</td>
      <td>${statusSelect(booking)}</td>
      <td><button class="lab-live-small-button" type="button" data-open-booking="${esc(booking.reference)}">Open</button></td>
    </tr>`).join('');
}

function renderLabOrders() {
  const section = page('lab-orders');
  if (!section) return;
  const bookings = state.bookings;
  const inProgress = bookings.filter((booking) => ['pending', 'approved', 'sample_collected', 'processing'].includes(booking.status));
  const completedToday = bookings.filter((booking) => booking.status === 'completed' && isToday(booking.updated_at || booking.created_at));
  const awaiting = bookings.filter((booking) => booking.status === 'pending');
  const testOptions = activeTests().map((test) => `<option value="${esc(test.name)}">${esc(test.name)} · ${esc(test.department)}</option>`).join('');
  const branchOptions = activeBranches().map((branch) => `<option value="${esc(branch.name)}">${esc(branch.name)}${branch.city ? ` · ${esc(branch.city)}` : ''}</option>`).join('');

  section.innerHTML = `
    <div class="lab-page-heading"><div><p class="lab-eyebrow">LAB OPERATIONS</p><h1>Lab Orders</h1><p>Review live booking requests and move each order through the laboratory.</p></div><a class="lab-view-link" href="#sample-tracking">Open Sample Tracking <i class="fas fa-arrow-right" aria-hidden="true"></i></a></div>
    <div class="lab-page-stat-grid">
      ${pageStat('All orders', String(bookings.length))}
      ${pageStat('In progress', String(inProgress.length))}
      ${pageStat('Completed today', String(completedToday.length))}
      ${pageStat('Awaiting collection', String(awaiting.length))}
    </div>
    <section class="lab-card lab-screen-card lab-entry-card" aria-labelledby="orderEntryTitle">
      <div class="lab-card-heading"><div><h2 id="orderEntryTitle">Record a booking</h2><p>Add a phone or walk-in request directly to the Neon bookings table.</p></div><span class="lab-count-badge">Saves to Neon</span></div>
      ${testOptions && branchOptions ? `
      <form class="lab-data-entry-form" id="labManualBookingForm">
        <div class="lab-live-form-grid">
          <label>Patient name<input name="patientName" type="text" minlength="2" maxlength="120" required placeholder="Full name"></label>
          <label>Phone<input name="phone" type="tel" minlength="7" maxlength="30" required placeholder="+233 XX XXX XXXX"></label>
          <label>Email<input name="email" type="email" maxlength="254" placeholder="Optional email"></label>
          <label>Diagnostic test<select name="testName" required>${testOptions}</select></label>
          <label>Branch<select name="branch" required>${branchOptions}</select></label>
          <label>Appointment date<input name="appointmentDate" type="date" required min="${todayKey()}"></label>
          <label>Time slot<input name="appointmentTime" type="text" maxlength="60" placeholder="e.g. 09:30 AM"></label>
          <label>Collection type<select name="collectionType"><option value="branch">Branch visit</option><option value="home">Home collection</option></select></label>
          <label class="is-full">Home collection address<input name="collectionAddress" type="text" maxlength="250" placeholder="Required for home collection"></label>
          <label class="is-full">Notes<textarea name="notes" maxlength="1000" placeholder="Phone request details or notes"></textarea></label>
        </div>
        <div class="lab-data-entry-actions">
          <button class="lab-primary-button" type="submit"><i class="fas fa-floppy-disk" aria-hidden="true"></i> Save booking</button>
          <button class="lab-secondary-button" type="reset"><i class="fas fa-rotate-left" aria-hidden="true"></i> Clear form</button>
          <p id="orderEntryFeedback" role="status" aria-live="polite">Saved bookings receive a reference and appear in the list below.</p>
        </div>
      </form>` : `<div class="lab-empty-state"><i class="fas fa-book-medical" aria-hidden="true"></i><strong>Add tests and branches first</strong><span>Manual booking entry needs at least one active test and branch in the Prime Admin dashboard.</span></div>`}
    </section>
    <section class="lab-card lab-screen-card lab-order-sample-flow" aria-labelledby="orderSampleFlowTitle">
      <div class="lab-card-heading"><div><h2 id="orderSampleFlowTitle">How an order moves through the laboratory</h2><p>Statuses update in Neon and are visible to the customer through booking lookup.</p></div><span class="lab-count-badge">Live workflow</span></div>
      <ol class="lab-workflow-steps">
        <li><span>1</span><div><strong>Review the order</strong><small>Check the requested test, branch and collection details.</small></div></li>
        <li><span>2</span><div><strong>Approve the booking</strong><small>Move the request to approved once confirmed.</small></div></li>
        <li><span>3</span><div><strong>Collect the sample</strong><small>Mark sample collected for branch visits or home collections.</small></div></li>
        <li><span>4</span><div><strong>Process and complete</strong><small>Update processing, ready and completed as work progresses.</small></div></li>
      </ol>
    </section>
    <section class="lab-card lab-screen-card">
      <div class="lab-card-heading"><div><h2>All live orders</h2><p>${state.bookings.length} booking(s) loaded from Neon.</p></div></div>
      <div class="lab-live-toolbar">
        <label class="lab-search"><i class="fas fa-magnifying-glass" aria-hidden="true"></i><input id="labOrdersSearch" type="search" placeholder="Search reference, patient, phone, test or branch" value="${esc(state.orderSearch)}" aria-label="Search live orders"></label>
      </div>
      <div class="lab-table-scroll"><table class="lab-data-table"><thead><tr><th>Order ID</th><th>Patient</th><th>Test</th><th>Branch</th><th>Appointment</th><th>Type</th><th>Status</th><th>View</th></tr></thead><tbody id="labOrdersRows">${ordersRowsHtml()}</tbody></table></div>
    </section>`;
}

// ---------------------------------------------------------------------------
// Prescriptions
// ---------------------------------------------------------------------------
function renderPrescriptions() {
  const section = page('prescriptions');
  if (!section) return;
  section.innerHTML = `
    <div class="lab-page-heading"><div><p class="lab-eyebrow">ORDER INTAKE</p><h1>Prescriptions</h1><p>Review prescription requests for laboratory tests.</p></div></div>
    <section class="lab-card lab-screen-card">
      <div class="lab-card-heading"><div><h2>Prescription queue</h2><p>Prescription intake is not stored in the Neon database yet.</p></div><span class="lab-count-badge">Email intake</span></div>
      <div class="lab-empty-state">
        <i class="fas fa-file-prescription" aria-hidden="true"></i>
        <strong>No live prescription records</strong>
        <span>Customers currently send prescription requests by email from the prescription page. When a prescription table and storage bucket are added, requests will appear here.</span>
      </div>
    </section>`;
}

// ---------------------------------------------------------------------------
// Sample tracking
// ---------------------------------------------------------------------------
function renderSampleTracking() {
  const section = page('sample-tracking');
  if (!section) return;
  const selected = state.selectedRef
    ? state.bookings.find((booking) => booking.reference === state.selectedRef)
    : null;

  const steps = [
    ['pending', 'Request received', 'Booking submitted and waiting for review.'],
    ['approved', 'Booking approved', 'The laboratory has confirmed the appointment.'],
    ['sample_collected', 'Sample collected', 'Specimen collected at the branch or home.'],
    ['processing', 'Processing', 'The sample is undergoing laboratory testing.'],
    ['ready', 'Ready', 'Testing is complete and the report is being prepared.'],
    ['completed', 'Completed', 'Booking finished.'],
  ];
  const order = steps.map(([key]) => key);
  const currentIndex = selected ? order.indexOf(selected.status) : -1;

  const journey = selected ? `
    <div class="lab-live-detail-grid">
      <div><span>Reference</span><strong>${esc(selected.reference)}</strong><small>${esc(formatDateTime(selected.created_at))}</small></div>
      <div><span>Patient</span><strong>${esc(selected.patient_name)}</strong><small>${esc(selected.phone || selected.email || 'No contact')}</small></div>
      <div><span>Test</span><strong>${esc(selected.test_name)}</strong><small>${esc(departmentFor(selected))}</small></div>
      <div><span>Branch</span><strong>${esc(selected.branch || '—')}</strong><small>${esc(formatAppointment(selected))}</small></div>
      <div><span>Collection</span><strong>${esc(selected.collection_type === 'home' ? 'Home collection' : 'Branch visit')}</strong><small>${esc(selected.collection_address || 'Branch address on file')}</small></div>
      <div><span>Status</span><strong>${esc(humanize(selected.status))}</strong><small>Updated ${esc(formatDateTime(selected.updated_at || selected.created_at))}</small></div>
    </div>
    ${selected.notes ? `<p class="lab-inline-note"><i class="fas fa-note-sticky" aria-hidden="true"></i><span>${esc(selected.notes)}</span></p>` : ''}
    <ol class="lab-live-timeline">
      ${steps.map(([key, title, note], index) => {
        const done = selected.status === 'cancelled'
          ? key === 'pending'
          : currentIndex >= index || selected.status === 'completed';
        return `<li class="${done ? 'is-done' : ''}"><span class="lab-live-dot"></span><div><strong>${esc(title)}</strong><small>${esc(note)}</small></div></li>`;
      }).join('')}
      ${selected.status === 'cancelled' ? '<li class="is-done"><span class="lab-live-dot"></span><div><strong>Cancelled</strong><small>This booking was cancelled.</small></div></li>' : ''}
    </ol>
    <form id="labSampleUpdateForm" data-booking-id="${esc(selected.id)}" style="margin-top:16px;">
      <div class="lab-live-form-grid">
        <label>Booking status<select name="status">${BOOKING_STATUSES.map((value) => `<option value="${value}" ${value === selected.status ? 'selected' : ''}>${humanize(value)}</option>`).join('')}</select></label>
        <label>Patient phone<input name="phone" type="tel" maxlength="30" value="${esc(selected.phone || '')}"></label>
        <label class="is-full">Internal notes<textarea name="notes" maxlength="1000" placeholder="Notes visible to the customer on booking lookup">${esc(selected.notes || '')}</textarea></label>
      </div>
      <div class="lab-data-entry-actions">
        <button class="lab-primary-button" type="submit"><i class="fas fa-floppy-disk" aria-hidden="true"></i> Update booking</button>
        <p id="sampleEntryFeedback" role="status" aria-live="polite">Changes save directly to the Neon booking record.</p>
      </div>
    </form>` : `<div class="lab-empty-state"><i class="fas fa-vial" aria-hidden="true"></i><strong>No booking selected</strong><span>Search by reference or choose a booking from the live list below to view its status and update it.</span></div>`;

  const listRows = state.bookings.length ? state.bookings.slice(0, 60).map((booking) => `
    <tr>
      <td><strong>${esc(booking.reference)}</strong></td>
      <td>${esc(booking.patient_name)}<br><small class="lab-live-muted">${esc(booking.phone || '')}</small></td>
      <td>${esc(booking.test_name)}</td>
      <td>${esc(booking.branch || '—')}</td>
      <td>${esc(formatAppointment(booking))}</td>
      <td>${statusPill(booking.status)}</td>
      <td><button class="lab-live-small-button" type="button" data-open-booking="${esc(booking.reference)}">View journey</button></td>
    </tr>`).join('') : emptyRow(7, 'fa-vial', 'No bookings yet', 'Live bookings will appear here once customers book on the Diagnostics page.');

  section.innerHTML = `
    <div class="lab-page-heading"><div><p class="lab-eyebrow">SPECIMEN WORKFLOW</p><h1>Sample Tracking</h1><p>Find a booking and follow its status through the laboratory.</p></div><a class="lab-view-link" href="#lab-orders"><i class="fas fa-arrow-left" aria-hidden="true"></i> Back to Lab Orders</a></div>
    <section class="lab-card lab-screen-card lab-sample-lookup" aria-labelledby="sampleLookupTitle">
      <div class="lab-card-heading"><div><h2 id="sampleLookupTitle">Find a booking</h2><p>Search by booking reference, patient name or phone number.</p></div><span class="lab-count-badge">${state.bookings.length} live booking(s)</span></div>
      <form class="lab-sample-lookup-controls" id="labSampleLookupForm">
        <label class="lab-search"><i class="fas fa-magnifying-glass" aria-hidden="true"></i><input id="sampleLookupInput" type="search" placeholder="Enter booking reference, patient or phone" aria-label="Search booking reference or patient"></label>
        <button class="lab-primary-button" type="submit"><i class="fas fa-vial" aria-hidden="true"></i> Find Booking</button>
      </form>
      <p class="lab-inline-note" id="sampleLookupFeedback"><i class="fas fa-circle-info" aria-hidden="true"></i><span>Search reads the owner-protected live bookings table.</span></p>
    </section>
    <section class="lab-card lab-screen-card lab-sample-journey" aria-labelledby="sampleJourneyTitle">
      <div class="lab-card-heading"><div><h2 id="sampleJourneyTitle">Booking journey</h2><p>${selected ? 'Live status, appointment details and notes for the selected booking.' : 'Select a booking to view and update its live status.'}</p></div></div>
      ${journey}
    </section>
    <section class="lab-card lab-screen-card">
      <div class="lab-card-heading"><div><h2>Live bookings</h2><p>Most recent ${Math.min(state.bookings.length, 60)} of ${state.bookings.length} booking(s).</p></div></div>
      <div class="lab-table-scroll"><table class="lab-data-table"><thead><tr><th>Reference</th><th>Patient</th><th>Test</th><th>Branch</th><th>Appointment</th><th>Status</th><th>Journey</th></tr></thead><tbody>${listRows}</tbody></table></div>
    </section>`;
}

// ---------------------------------------------------------------------------
// Results pages
// ---------------------------------------------------------------------------
function renderResultsManagement() {
  const section = page('results-management');
  if (!section) return;
  const ready = state.bookings.filter((booking) => booking.status === 'ready');
  const completed = state.bookings.filter((booking) => booking.status === 'completed');
  const active = state.bookings.filter((booking) => ['approved', 'sample_collected', 'processing'].includes(booking.status));
  const cancelled = state.bookings.filter((booking) => booking.status === 'cancelled');
  const rows = state.bookings.filter((booking) => ['ready', 'completed', 'processing'].includes(booking.status));
  const body = rows.length ? rows.map((booking) => `
    <tr>
      <td><strong>${esc(booking.reference)}</strong></td>
      <td>${esc(booking.patient_name)}</td>
      <td>${esc(booking.test_name)}</td>
      <td>${esc(departmentFor(booking))}</td>
      <td>${esc(formatDateTime(booking.updated_at || booking.created_at))}</td>
      <td>${statusPill(booking.status)}</td>
      <td><button class="lab-live-small-button" type="button" data-open-booking="${esc(booking.reference)}">Open booking</button></td>
    </tr>`).join('') : emptyRow(7, 'fa-file-medical', 'No bookings in processing or ready', 'Bookings will appear here as they move through the laboratory workflow.');

  section.innerHTML = `
    <div class="lab-page-heading"><div><p class="lab-eyebrow">REPORTING WORKFLOW</p><h1>Results Management</h1><p>Track bookings that are processing, ready or completed.</p></div></div>
    <div class="lab-page-stat-grid">
      ${pageStat('In progress', String(active.length))}
      ${pageStat('Ready', String(ready.length))}
      ${pageStat('Completed', String(completed.length))}
      ${pageStat('Cancelled', String(cancelled.length))}
    </div>
    <section class="lab-card lab-screen-card">
      <div class="lab-card-heading"><div><h2>Workflow queue</h2><p>Clinical result values, verification and PDF reports are not part of the current Neon schema. Booking workflow statuses are live.</p></div><a class="lab-view-link" href="#sample-tracking">Open Sample Tracking <i class="fas fa-arrow-right" aria-hidden="true"></i></a></div>
      <div class="lab-table-scroll"><table class="lab-data-table"><thead><tr><th>Order</th><th>Patient</th><th>Test</th><th>Department</th><th>Updated</th><th>Status</th><th>Next step</th></tr></thead><tbody>${body}</tbody></table></div>
    </section>`;
}

function renderNotConfiguredPage(name, title, eyebrow, description, icon, message, extra = '') {
  const section = page(name);
  if (!section) return;
  section.innerHTML = `
    <div class="lab-page-heading"><div><p class="lab-eyebrow">${esc(eyebrow)}</p><h1>${esc(title)}</h1><p>${esc(description)}</p></div></div>
    <section class="lab-card lab-screen-card">
      <div class="lab-card-heading"><div><h2>${esc(title)}</h2><p>Not configured in the current Neon schema.</p></div><span class="lab-count-badge">Not available</span></div>
      <div class="lab-empty-state">
        <i class="fas ${icon}" aria-hidden="true"></i>
        <strong>${esc(message)}</strong>
        <span>${esc(extra || 'No records are stored for this section yet. Booking workflow statuses, tests, branches and settings remain live in this workspace.')}</span>
      </div>
    </section>`;
}

function renderResultsPages() {
  renderResultsManagement();
  renderNotConfiguredPage(
    'enter-laboratory-results',
    'Enter Laboratory Results',
    'RESULTS MANAGEMENT',
    'Choose an authorized order, then enter and review its results.',
    'fa-flask-vial',
    'Result entry is not configured yet',
    'The Neon schema stores booking requests and workflow statuses but has no clinical result values, reference ranges or verification tables. Do not enter patient results here until a validated results schema is added.'
  );
  renderNotConfiguredPage(
    'pending-verification',
    'Pending Verification',
    'RESULTS MANAGEMENT',
    'Review submitted reports before authorizing release.',
    'fa-user-shield',
    'No verification queue configured',
    'Result verification is not part of the current Neon schema.'
  );
  renderNotConfiguredPage(
    'authorized-results',
    'Authorized Results',
    'RESULTS MANAGEMENT',
    'Reports approved for release to patients.',
    'fa-circle-check',
    'No authorized results configured',
    'Result authorization and clinical sign-off are not part of the current Neon schema.'
  );
  renderNotConfiguredPage(
    'upload-partner-results',
    'Upload Partner Results',
    'RESULTS MANAGEMENT',
    'Attach partner reports to an authorized laboratory order.',
    'fa-file-arrow-up',
    'Partner report uploads are disabled',
    'No file storage bucket or partner report table is configured. Prescription and report files are handled outside this workspace.'
  );
  renderNotConfiguredPage(
    'released-reports',
    'Released Reports',
    'RESULTS MANAGEMENT',
    'View verified reports released to patients.',
    'fa-file-circle-check',
    'No released reports configured',
    'Released clinical reports are not stored in the current Neon schema.'
  );
}

// ---------------------------------------------------------------------------
// Patient records
// ---------------------------------------------------------------------------
function buildPatients() {
  const map = new Map();
  state.bookings.forEach((booking) => {
    const key = (booking.phone || booking.email || booking.patient_name || '').trim().toLowerCase();
    if (!key) return;
    if (!map.has(key)) {
      map.set(key, {
        id: key,
        name: booking.patient_name,
        phone: booking.phone || '',
        email: booking.email || '',
        bookings: [],
        last: booking.created_at,
      });
    }
    const entry = map.get(key);
    entry.bookings.push(booking);
    if (!entry.phone && booking.phone) entry.phone = booking.phone;
    if (!entry.email && booking.email) entry.email = booking.email;
    if (new Date(booking.created_at) > new Date(entry.last)) entry.last = booking.created_at;
  });
  return Array.from(map.values()).sort((a, b) => new Date(b.last) - new Date(a.last));
}

function patientRowsHtml() {
  const query = state.patientSearch.trim().toLowerCase();
  const patients = buildPatients().filter((patient) => {
    if (!query) return true;
    return [patient.name, patient.phone, patient.email, ...patient.bookings.map((booking) => booking.reference)]
      .some((value) => String(value || '').toLowerCase().includes(query));
  });
  if (!patients.length) {
    return emptyRow(6, 'fa-user-lock', state.bookings.length ? 'No patients match this search' : 'No patient records yet',
      state.bookings.length ? 'Try another name, phone or reference.' : 'Patient records are derived from live bookings.');
  }
  return patients.map((patient) => {
    const latest = patient.bookings[0];
    return `<tr>
      <td><strong>${esc(patient.name)}</strong><br><small class="lab-live-muted">${esc(patient.email || 'No email')}</small></td>
      <td>${esc(patient.phone || '—')}</td>
      <td>${esc(latest.test_name)}<br><small class="lab-live-muted">${esc(departmentFor(latest))}</small></td>
      <td>${esc(formatDateTime(patient.last))}</td>
      <td><strong>${esc(latest.reference)}</strong><br><small class="lab-live-muted">${patient.bookings.length} booking(s)</small></td>
      <td><button class="lab-live-small-button" type="button" data-open-booking="${esc(latest.reference)}">Open latest</button></td>
    </tr>`;
  }).join('');
}

function renderPatientRecords() {
  const section = page('patient-records');
  if (!section) return;
  const profileRows = state.profiles.length ? state.profiles.map((profile) => `
    <tr>
      <td><strong>${esc(profile.full_name || 'Customer')}</strong></td>
      <td>${esc(profile.phone || '—')}</td>
      <td>${esc(formatDate(profile.created_at))}</td>
    </tr>`).join('') : emptyRow(3, 'fa-users', 'No registered customer accounts', 'Customer accounts created on the public site will appear here.');

  section.innerHTML = `
    <div class="lab-page-heading"><div><p class="lab-eyebrow">PATIENT SERVICES</p><h1>Patient Records</h1><p>Patient booking history and registered customer accounts from Neon.</p></div></div>
    <section class="lab-card lab-screen-card" style="margin-bottom:16px;">
      <div class="lab-card-heading"><div><h2>Patient directory</h2><p>Derived from live diagnostics bookings.</p></div></div>
      <div class="lab-live-toolbar">
        <label class="lab-search"><i class="fas fa-magnifying-glass" aria-hidden="true"></i><input id="labPatientSearch" type="search" placeholder="Search patient, phone, email or reference" value="${esc(state.patientSearch)}" aria-label="Search patient records"></label>
      </div>
      <div class="lab-table-scroll"><table class="lab-data-table"><thead><tr><th>Patient</th><th>Phone</th><th>Latest test</th><th>Latest activity</th><th>Recent order</th><th>Action</th></tr></thead><tbody id="labPatientRows">${patientRowsHtml()}</tbody></table></div>
    </section>
    <section class="lab-card lab-screen-card">
      <div class="lab-card-heading"><div><h2>Registered customer accounts</h2><p>${state.profiles.length} profile(s) from customer accounts.</p></div></div>
      <div class="lab-table-scroll"><table class="lab-data-table"><thead><tr><th>Name</th><th>Phone</th><th>Joined</th></tr></thead><tbody>${profileRows}</tbody></table></div>
    </section>`;
}

// ---------------------------------------------------------------------------
// Test catalogue
// ---------------------------------------------------------------------------
function testRowsHtml() {
  const query = state.testSearch.trim().toLowerCase();
  const rows = state.tests.filter((test) => {
    if (!query) return true;
    return [test.code, test.name, test.department, test.sample_type, test.turnaround]
      .some((value) => String(value || '').toLowerCase().includes(query));
  });
  if (!rows.length) {
    return emptyRow(7, 'fa-book-medical', state.tests.length ? 'No tests match this search' : 'No tests configured',
      state.tests.length ? 'Try another test name or department.' : 'Add diagnostic tests in the Prime Admin dashboard to publish them on the Diagnostics page.');
  }
  return rows.map((test) => `
    <tr>
      <td><strong>${esc(test.code || '—')}</strong></td>
      <td>${esc(test.name)}<br><small class="lab-live-muted">${esc(test.description || '')}</small></td>
      <td>${esc(test.department || 'General')}</td>
      <td>${esc(test.sample_type || '—')}</td>
      <td>${esc(test.turnaround || '—')}</td>
      <td>${esc(money(test.price))}</td>
      <td><span class="lab-live-pill ${test.is_active ? 'is-ready' : 'is-cancelled'}">${test.is_active ? 'Active' : 'Inactive'}</span></td>
    </tr>`).join('');
}

function renderTestCatalogue() {
  const section = page('test-catalogue');
  if (!section) return;
  const activeCount = activeTests().length;
  const departments = new Set(state.tests.map((test) => test.department || 'General')).size;
  section.innerHTML = `
    <div class="lab-page-heading"><div><p class="lab-eyebrow">LABORATORY SERVICES</p><h1>Test Catalogue</h1><p>Live tests and services configured for the laboratory.</p></div><a class="lab-view-link" href="admin.html">Manage in Prime Admin <i class="fas fa-arrow-right" aria-hidden="true"></i></a></div>
    <div class="lab-page-stat-grid">
      ${pageStat('All tests', String(state.tests.length))}
      ${pageStat('Active tests', String(activeCount))}
      ${pageStat('Departments', String(departments))}
      ${pageStat('Active branches', String(activeBranches().length))}
    </div>
    <section class="lab-card lab-screen-card">
      <div class="lab-card-heading"><div><h2>Diagnostic tests</h2><p>Active rows are published to the public Diagnostics page through the Neon Data API.</p></div></div>
      <div class="lab-live-toolbar">
        <label class="lab-search"><i class="fas fa-magnifying-glass" aria-hidden="true"></i><input id="labTestSearch" type="search" placeholder="Search test code, name, department or sample" value="${esc(state.testSearch)}" aria-label="Search tests"></label>
      </div>
      <div class="lab-table-scroll"><table class="lab-data-table"><thead><tr><th>Test code</th><th>Test name</th><th>Department</th><th>Sample type</th><th>Turnaround</th><th>Price</th><th>Availability</th></tr></thead><tbody id="labTestRows">${testRowsHtml()}</tbody></table></div>
    </section>`;
}

// ---------------------------------------------------------------------------
// Reports & analytics
// ---------------------------------------------------------------------------
function renderReports() {
  const section = page('reports');
  if (!section) return;
  const bookings = state.bookings;
  const completed = bookings.filter((booking) => booking.status === 'completed');
  const active = bookings.filter((booking) => !['completed', 'cancelled'].includes(booking.status));

  const days = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let i = 13; i >= 0; i -= 1) {
    const day = new Date(today);
    day.setDate(today.getDate() - i);
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    days.push({ key, label: new Intl.DateTimeFormat('en-GH', { day: '2-digit', month: 'short' }).format(day), count: 0 });
  }
  bookings.forEach((booking) => {
    const date = new Date(booking.created_at);
    if (Number.isNaN(date.getTime())) return;
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const bucket = days.find((day) => day.key === key);
    if (bucket) bucket.count += 1;
  });
  const maxDay = Math.max(...days.map((day) => day.count), 1);
  const chartHtml = days.some((day) => day.count > 0)
    ? `<div class="lab-live-bars">${days.map((day) => `
        <div class="lab-live-bar-row">
          <span>${esc(day.label)}</span>
          <span class="lab-live-bar-track"><span class="lab-live-bar-fill" style="width:${Math.round((day.count / maxDay) * 100)}%"></span></span>
          <strong>${day.count}</strong>
        </div>`).join('')}</div>`
    : `<div class="lab-empty-chart"><i class="fas fa-chart-column" aria-hidden="true"></i><strong>No bookings in the last 14 days</strong><span>New bookings will appear here as they are created.</span></div>`;

  const departments = new Map();
  bookings.forEach((booking) => {
    const dept = departmentFor(booking);
    departments.set(dept, (departments.get(dept) || 0) + 1);
  });
  const deptRows = Array.from(departments.entries()).sort((a, b) => b[1] - a[1]);
  const maxDept = Math.max(...deptRows.map((row) => row[1]), 1);
  const deptHtml = deptRows.length
    ? `<div class="lab-live-bars">${deptRows.map(([dept, count]) => `
        <div class="lab-live-bar-row">
          <span>${esc(dept)}</span>
          <span class="lab-live-bar-track"><span class="lab-live-bar-fill" style="width:${Math.round((count / maxDept) * 100)}%"></span></span>
          <strong>${count}</strong>
        </div>`).join('')}</div>`
    : `<div class="lab-empty-chart"><i class="fas fa-chart-pie" aria-hidden="true"></i><strong>No department data</strong><span>Department activity appears when bookings exist.</span></div>`;

  section.innerHTML = `
    <div class="lab-page-heading"><div><p class="lab-eyebrow">LAB INSIGHTS</p><h1>Reports &amp; Analytics</h1><p>Operational reports generated from live booking records.</p></div></div>
    <div class="lab-page-stat-grid">
      ${pageStat('Orders this period', String(bookings.length))}
      ${pageStat('Tests completed', String(completed.length))}
      ${pageStat('Active bookings', String(active.length))}
      ${pageStat('Active branches', String(activeBranches().length))}
    </div>
    <div class="lab-page-columns">
      <section class="lab-card lab-screen-card"><div class="lab-card-heading"><div><h2>Bookings over time</h2><p>Bookings created in the last 14 days.</p></div></div>${chartHtml}</section>
      <section class="lab-card lab-screen-card"><div class="lab-card-heading"><div><h2>Department activity</h2><p>Bookings grouped by the test department in the catalogue.</p></div></div>${deptHtml}</section>
    </div>`;
}

// ---------------------------------------------------------------------------
// Inventory & QC (not in schema)
// ---------------------------------------------------------------------------
function renderInventoryAndQc() {
  renderNotConfiguredPage(
    'inventory',
    'Inventory & Reagents',
    'SUPPLY MANAGEMENT',
    'Manage laboratory stock and reagent expiry.',
    'fa-boxes-stacked',
    'No inventory records configured',
    'Reagent stock, lot numbers and expiry tracking are not part of the current Neon schema. Storefront product inventory is managed in the Pharmacy and Retail workspaces.'
  );
  renderNotConfiguredPage(
    'quality-control',
    'Quality Control',
    'QUALITY ASSURANCE',
    'Review recorded quality-control runs.',
    'fa-shield-heart',
    'No quality-control records configured',
    'QC runs, control levels and review statuses are not part of the current Neon schema. This workspace does not display placeholder QC results.'
  );
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
function renderSettings() {
  const section = page('settings');
  if (!section) return;
  const settings = state.settings;
  const branchSummary = activeBranches().map((branch) => branch.name).join(', ') || 'No active branches configured';
  section.innerHTML = `
    <div class="lab-page-heading"><div><p class="lab-eyebrow">WORKSPACE PREFERENCES</p><h1>Settings</h1><p>Manage laboratory profile, opening hours, service areas, and notifications.</p></div></div>
    <section class="lab-card lab-screen-card lab-settings-card">
      <div class="lab-card-heading"><div><h2>Laboratory settings</h2><p>Saved to Neon site_content under diagnostics.portal.settings.</p></div><span class="lab-count-badge">Live Neon settings</span></div>
      <form class="lab-diagnostics-settings-form" id="labWorkspaceSettingsForm">
        <div class="lab-settings-fields lab-settings-name">
          <label for="labSettingsName">Laboratory name<input id="labSettingsName" name="laboratoryName" type="text" maxlength="120" value="${esc(settings.name)}" placeholder="Enter laboratory name"></label>
        </div>
        <fieldset class="lab-opening-days" id="labOpeningDays">
          <legend>Opening days</legend>
          <div class="lab-day-presets">
            <button class="lab-settings-preset" type="button" data-opening-preset="weekdays">Weekdays</button>
            <button class="lab-settings-preset" type="button" data-opening-preset="everyday">Every day</button>
            <button class="lab-settings-preset" type="button" data-opening-preset="clear">Clear</button>
          </div>
          ${[['1', 'Monday'], ['2', 'Tuesday'], ['3', 'Wednesday'], ['4', 'Thursday'], ['5', 'Friday'], ['6', 'Saturday'], ['0', 'Sunday']]
            .map(([value, label]) => `<label class="lab-day-option"><input type="checkbox" name="openingDays" value="${value}" ${settings.openingDays.includes(Number(value)) ? 'checked' : ''}><span>${label}</span></label>`).join('')}
        </fieldset>
        <div class="lab-settings-time-grid">
          <label for="labSettingsOpeningTime">Opening time<input id="labSettingsOpeningTime" name="openingTime" type="time" value="${esc(settings.openingTime)}"></label>
          <label for="labSettingsClosingTime">Closing time<input id="labSettingsClosingTime" name="closingTime" type="time" value="${esc(settings.closingTime)}"></label>
        </div>
        <div class="lab-settings-fields">
          <label for="labSettingsAreas">Service areas<textarea id="labSettingsAreas" name="serviceAreas" rows="3" maxlength="500" placeholder="Add service areas">${esc(settings.serviceAreas)}</textarea></label>
          <label for="labSettingsBranch">Branches (managed in admin)<input id="labSettingsBranch" name="branch" type="text" value="${esc(branchSummary)}" readonly></label>
        </div>
        <fieldset class="lab-notification-preferences">
          <legend>Notification preferences</legend>
          <label><input type="checkbox" name="newOrderAlerts" ${settings.newOrderAlerts ? 'checked' : ''}><span>New order alerts</span></label>
          <label><input type="checkbox" name="resultReviewAlerts" ${settings.resultReviewAlerts ? 'checked' : ''}><span>Results verification alerts</span></label>
        </fieldset>
        <div class="lab-settings-actions">
          <button class="lab-primary-button" type="submit"><i class="fas fa-floppy-disk" aria-hidden="true"></i> Save settings</button>
          <p id="labSettingsFeedback" role="status" aria-live="polite">These preferences are stored in the live Neon database.</p>
        </div>
      </form>
    </section>`;
}

// ---------------------------------------------------------------------------
// Help
// ---------------------------------------------------------------------------
function renderHelp() {
  const section = page('help-support');
  if (!section) return;
  section.innerHTML = `
    <div class="lab-page-heading"><div><p class="lab-eyebrow">SUPPORT CENTRE</p><h1>Help &amp; Support</h1><p>Contact Mistikal Group for workspace assistance.</p></div></div>
    <div class="lab-help-grid">
      <section class="lab-card lab-help-card"><span class="lab-help-icon"><i class="fas fa-headset" aria-hidden="true"></i></span><h2>Contact support</h2><p>Our team can help with diagnostics bookings and workspace access.</p><a class="lab-primary-link" href="contact.html">Contact Mistikal Group <i class="fas fa-arrow-right" aria-hidden="true"></i></a><p class="lab-support-phone">+233 594 381 777</p></section>
      <section class="lab-card lab-help-card"><span class="lab-help-icon"><i class="fas fa-circle-info" aria-hidden="true"></i></span><h2>Live workspace</h2><p>Bookings, tests, branches and settings are stored in Neon and protected by owner-only RLS. Tests, branches and site content can be managed in the prime admin dashboard; diagnostics staff use the scoped staff workspace.</p><a class="lab-primary-link" href="admin.html">Open prime admin <i class="fas fa-arrow-right" aria-hidden="true"></i></a></section>
    </div>`;
}

function renderAll() {
  renderShell();
  renderDashboard();
  renderLabOrders();
  renderPrescriptions();
  renderSampleTracking();
  renderResultsPages();
  renderPatientRecords();
  renderTestCatalogue();
  renderInventoryAndQc();
  renderReports();
  renderSettings();
  renderHelp();
}

// ---------------------------------------------------------------------------
// Data loading & mutations
// ---------------------------------------------------------------------------
async function loadAll() {
  if (!state.client) return;
  const [bookingsRes, testsRes, branchesRes, profilesRes, contentRes] = await Promise.all([
    state.client.from('diagnostics_bookings')
      .select('id, reference, patient_name, phone, email, test_name, branch, appointment_date, appointment_time, collection_type, collection_address, status, notes, created_at, updated_at, user_id')
      .order('created_at', { ascending: false })
      .limit(500),
    state.client.from('diagnostics_tests')
      .select('id, code, name, department, sample_type, turnaround, price, description, is_active, created_at, updated_at')
      .order('name', { ascending: true }),
    state.client.from('diagnostics_branches')
      .select('id, name, city, address, phone, hours, is_active, created_at, updated_at')
      .order('name', { ascending: true }),
    state.client.from('customer_profiles')
      .select('user_id, full_name, phone, created_at, updated_at')
      .order('created_at', { ascending: false })
      .limit(300),
    state.client.from('site_content')
      .select('key, page, label, value')
      .order('key', { ascending: true }),
  ]);
  if (bookingsRes.error) throw new Error(bookingsRes.error.message || 'Bookings could not be loaded.');
  if (testsRes.error) throw new Error(testsRes.error.message || 'Tests could not be loaded.');
  if (branchesRes.error) throw new Error(branchesRes.error.message || 'Branches could not be loaded.');
  state.bookings = bookingsRes.data || [];
  state.tests = testsRes.data || [];
  state.branches = branchesRes.data || [];
  state.profiles = profilesRes.error ? [] : (profilesRes.data || []);
  state.content = contentRes.error ? [] : (contentRes.data || []);

  const savedSettings = state.content.find((row) => row.key === 'diagnostics.portal.settings');
  if (savedSettings && savedSettings.value) {
    try {
      const parsed = JSON.parse(savedSettings.value);
      if (parsed && typeof parsed === 'object') {
        state.settings = {
          name: typeof parsed.name === 'string' && parsed.name ? parsed.name : state.settings.name,
          openingDays: Array.isArray(parsed.openingDays)
            ? parsed.openingDays.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
            : state.settings.openingDays,
          openingTime: typeof parsed.openingTime === 'string' && parsed.openingTime ? parsed.openingTime : state.settings.openingTime,
          closingTime: typeof parsed.closingTime === 'string' && parsed.closingTime ? parsed.closingTime : state.settings.closingTime,
          serviceAreas: typeof parsed.serviceAreas === 'string' ? parsed.serviceAreas : state.settings.serviceAreas,
          newOrderAlerts: parsed.newOrderAlerts !== false,
          resultReviewAlerts: Boolean(parsed.resultReviewAlerts),
        };
      }
    } catch (_) {
      // Keep defaults when saved settings are malformed.
    }
  }
  if (state.selectedRef && !state.bookings.some((booking) => booking.reference === state.selectedRef)) {
    state.selectedRef = null;
  }
  renderAll();
}

function makeReference() {
  const year = new Date().getFullYear();
  const bytes = new Uint8Array(16);
  if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `MDG-${year}-${hex}`;
}

async function updateBookingStatus(id, status) {
  const booking = state.bookings.find((item) => item.id === id);
  if (!booking) return;
  const previous = booking.status;
  booking.status = status;
  const { error } = await state.client
    .from('diagnostics_bookings')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) {
    booking.status = previous;
    showToast(error.message || 'The booking status could not be updated.');
    renderAll();
    return;
  }
  booking.updated_at = new Date().toISOString();
  showToast(`Booking ${booking.reference} marked ${humanize(status).toLowerCase()}.`);
  renderAll();
}

async function handleManualBooking(form) {
  const feedback = form.querySelector('#orderEntryFeedback');
  const data = new FormData(form);
  const patientName = String(data.get('patientName') || '').trim();
  const phone = String(data.get('phone') || '').trim();
  const email = String(data.get('email') || '').trim();
  const testName = String(data.get('testName') || '').trim();
  const branch = String(data.get('branch') || '').trim();
  const appointmentDate = String(data.get('appointmentDate') || '').trim();
  const appointmentTime = String(data.get('appointmentTime') || '').trim();
  const collectionType = String(data.get('collectionType') || 'branch');
  const collectionAddress = String(data.get('collectionAddress') || '').trim();
  const notes = String(data.get('notes') || '').trim();

  const fail = (message) => {
    if (feedback) {
      feedback.textContent = message;
      feedback.classList.add('lab-live-error');
    }
  };
  if (patientName.length < 2) return fail('Enter the patient name.');
  if (phone.length < 7) return fail('Enter a valid phone number.');
  if (!testName || !branch) return fail('Choose a test and a branch.');
  if (!appointmentDate || appointmentDate < todayKey()) return fail('Choose an appointment date from today onward.');
  if (collectionType === 'home' && collectionAddress.length < 3) return fail('Enter the home collection address.');

  const submit = form.querySelector('button[type="submit"]');
  if (submit) submit.disabled = true;
  if (feedback) {
    feedback.classList.remove('lab-live-error');
    feedback.textContent = 'Saving booking to Neon...';
  }
  try {
    const reference = makeReference();
    const { error } = await state.client.from('diagnostics_bookings').insert({
      reference,
      patient_name: patientName,
      phone,
      email: email || '',
      test_name: testName,
      branch,
      appointment_date: appointmentDate,
      appointment_time: appointmentTime,
      collection_type: collectionType,
      collection_address: collectionType === 'home' ? collectionAddress : '',
      status: 'pending',
      notes: notes || '',
    });
    if (error) throw new Error(error.message || 'The booking could not be saved.');
    form.reset();
    showToast(`Booking ${reference} saved to Neon.`);
    await loadAll();
  } catch (error) {
    fail(error.message || 'The booking could not be saved.');
  } finally {
    if (submit) submit.disabled = false;
  }
}

async function handleBookingUpdate(form) {
  const id = form.dataset.bookingId;
  const booking = state.bookings.find((item) => item.id === id);
  const feedback = form.querySelector('#sampleEntryFeedback');
  if (!booking) return;
  const data = new FormData(form);
  const status = String(data.get('status') || booking.status);
  const phone = String(data.get('phone') || '').trim().slice(0, 30);
  const notes = String(data.get('notes') || '').trim().slice(0, 1000);
  const submit = form.querySelector('button[type="submit"]');
  if (submit) submit.disabled = true;
  if (feedback) feedback.textContent = 'Saving changes to Neon...';
  const { error } = await state.client
    .from('diagnostics_bookings')
    .update({ status, phone, notes, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (submit) submit.disabled = false;
  if (error) {
    if (feedback) {
      feedback.textContent = error.message || 'The booking could not be updated.';
      feedback.classList.add('lab-live-error');
    }
    return;
  }
  showToast('Booking updated in Neon.');
  await loadAll();
}

async function handleSettings(form) {
  const feedback = form.querySelector('#labSettingsFeedback');
  const data = new FormData(form);
  const next = {
    name: String(data.get('laboratoryName') || '').trim() || 'MISTIKAL Diagnostics',
    openingDays: Array.from(form.querySelectorAll('input[name="openingDays"]:checked')).map((input) => Number(input.value)),
    openingTime: String(data.get('openingTime') || ''),
    closingTime: String(data.get('closingTime') || ''),
    serviceAreas: String(data.get('serviceAreas') || '').trim(),
    newOrderAlerts: form.querySelector('input[name="newOrderAlerts"]')?.checked ?? true,
    resultReviewAlerts: form.querySelector('input[name="resultReviewAlerts"]')?.checked ?? false,
  };
  const submit = form.querySelector('button[type="submit"]');
  if (submit) submit.disabled = true;
  if (feedback) {
    feedback.classList.remove('lab-live-error');
    feedback.textContent = 'Saving settings to Neon...';
  }
  const { error } = await state.client.from('site_content').upsert({
    key: 'diagnostics.portal.settings',
    page: 'diagnostics',
    label: 'Diagnostics workspace settings',
    value: JSON.stringify(next).slice(0, 4000),
    updated_at: new Date().toISOString(),
  });
  if (submit) submit.disabled = false;
  if (error) {
    if (feedback) {
      feedback.textContent = error.message || 'Settings could not be saved.';
      feedback.classList.add('lab-live-error');
    }
    return;
  }
  state.settings = next;
  showToast('Diagnostics settings saved to Neon.');
  renderSettings();
  const updatedFeedback = document.querySelector('#labSettingsFeedback');
  if (updatedFeedback) updatedFeedback.textContent = 'Settings saved to Neon.';
}

// ---------------------------------------------------------------------------
// Shared event wiring
// ---------------------------------------------------------------------------
document.addEventListener('change', (event) => {
  const select = event.target.closest('select[data-booking-status]');
  if (!select) return;
  updateBookingStatus(select.dataset.bookingStatus, select.value);
});

document.addEventListener('click', (event) => {
  const openButton = event.target.closest('[data-open-booking]');
  if (openButton) {
    state.selectedRef = openButton.dataset.openBooking;
    window.location.hash = '#sample-tracking';
    renderSampleTracking();
    return;
  }
  const preset = event.target.closest('[data-opening-preset]');
  if (preset) {
    const form = preset.closest('form');
    const value = preset.dataset.openingPreset;
    form.querySelectorAll('input[name="openingDays"]').forEach((input) => {
      const day = Number(input.value);
      input.checked = value === 'everyday' || (value === 'weekdays' && day >= 1 && day <= 5);
    });
  }
});

document.addEventListener('input', (event) => {
  const target = event.target;
  if (target.id === 'labOrdersSearch') {
    state.orderSearch = target.value;
    const tbody = document.getElementById('labOrdersRows');
    if (tbody) tbody.innerHTML = ordersRowsHtml();
  } else if (target.id === 'labTestSearch') {
    state.testSearch = target.value;
    const tbody = document.getElementById('labTestRows');
    if (tbody) tbody.innerHTML = testRowsHtml();
  } else if (target.id === 'labPatientSearch') {
    state.patientSearch = target.value;
    const tbody = document.getElementById('labPatientRows');
    if (tbody) tbody.innerHTML = patientRowsHtml();
  }
});

document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (form.id === 'labManualBookingForm') {
    event.preventDefault();
    await handleManualBooking(form);
  } else if (form.id === 'labSampleUpdateForm') {
    event.preventDefault();
    await handleBookingUpdate(form);
  } else if (form.id === 'labWorkspaceSettingsForm') {
    event.preventDefault();
    await handleSettings(form);
  } else if (form.id === 'labSampleLookupForm') {
    event.preventDefault();
    const input = form.querySelector('#sampleLookupInput');
    const feedback = document.getElementById('sampleLookupFeedback');
    const query = String(input?.value || '').trim().toLowerCase();
    if (!query) {
      if (feedback) feedback.innerHTML = '<i class="fas fa-circle-info" aria-hidden="true"></i><span>Enter a booking reference, patient name or phone number.</span>';
      return;
    }
    const match = state.bookings.find((booking) => (
      booking.reference.toLowerCase() === query
      || booking.reference.toLowerCase().includes(query)
      || booking.patient_name.toLowerCase().includes(query)
      || String(booking.phone || '').toLowerCase().includes(query)
    ));
    if (!match) {
      state.selectedRef = null;
      renderSampleTracking();
      const nextFeedback = document.getElementById('sampleLookupFeedback');
      if (nextFeedback) nextFeedback.innerHTML = `<i class="fas fa-circle-info" aria-hidden="true"></i><span>No booking found for "${esc(input.value.trim())}".</span>`;
      return;
    }
    state.selectedRef = match.reference;
    renderSampleTracking();
  }
});

// ---------------------------------------------------------------------------
// Existing navigation drawer behavior
// ---------------------------------------------------------------------------
(function setupDrawer() {
  const drawer = document.querySelector('[data-provider-drawer]');
  const drawerToggle = document.querySelector('[data-provider-nav-toggle]');
  const drawerClose = document.querySelector('[data-provider-nav-close]');
  const drawerBackdrop = document.querySelector('[data-provider-nav-backdrop]');
  if (!drawer || !drawerToggle || !drawerClose || !drawerBackdrop) return;

  const mobileViewport = window.matchMedia('(max-width: 760px)');
  let drawerCloseTimer = 0;

  function closeDrawer(restoreFocus) {
    window.clearTimeout(drawerCloseTimer);
    drawer.classList.remove('is-open');
    drawerToggle.setAttribute('aria-expanded', 'false');
    drawerBackdrop.hidden = true;
    document.body.classList.remove('provider-drawer-open');

    if (mobileViewport.matches) {
      drawerCloseTimer = window.setTimeout(function () {
        if (mobileViewport.matches && !drawer.classList.contains('is-open')) drawer.hidden = true;
      }, 180);
    }

    if (restoreFocus) drawerToggle.focus();
  }

  function syncDrawerViewport() {
    window.clearTimeout(drawerCloseTimer);
    drawer.classList.remove('is-open');
    drawerBackdrop.hidden = true;
    drawerToggle.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('provider-drawer-open');
    drawer.hidden = mobileViewport.matches;
  }

  function drawerFocusables() {
    return Array.from(drawer.querySelectorAll(
      'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter(function (element) {
      return !element.hidden && element.getAttribute('aria-hidden') !== 'true';
    });
  }

  drawerToggle.addEventListener('click', function () {
    if (!mobileViewport.matches) return;
    window.clearTimeout(drawerCloseTimer);
    drawer.hidden = false;
    drawerBackdrop.hidden = false;
    document.body.classList.add('provider-drawer-open');
    drawerToggle.setAttribute('aria-expanded', 'true');
    window.requestAnimationFrame(function () {
      drawer.classList.add('is-open');
      window.requestAnimationFrame(function () {
        drawerClose.focus();
      });
    });
  });

  drawerClose.addEventListener('click', function () {
    closeDrawer(true);
  });

  drawerBackdrop.addEventListener('click', function () {
    closeDrawer(true);
  });

  drawer.addEventListener('click', function (event) {
    if (!mobileViewport.matches || !drawer.classList.contains('is-open')) return;
    const target = event.target.closest('a, button');
    if (!target || target === drawerClose || target.disabled) return;
    closeDrawer(true);
  });

  document.addEventListener('keydown', function (event) {
    if (!drawer.classList.contains('is-open')) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeDrawer(true);
      return;
    }
    if (event.key !== 'Tab') return;

    const items = drawerFocusables();
    if (!items.length) {
      event.preventDefault();
      drawerClose.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && (document.activeElement === first || !drawer.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !drawer.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  });

  if (mobileViewport.addEventListener) mobileViewport.addEventListener('change', syncDrawerViewport);
  else mobileViewport.addListener(syncDrawerViewport);
  window.addEventListener('resize', syncDrawerViewport);
  syncDrawerViewport();
})();

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
injectStyles();
renderShell();

portalGate.whenReady().then(async ({ client, user }) => {
  state.client = client;
  state.user = user;
  renderShell();
  try {
    await loadAll();
  } catch (error) {
    showToast(error.message || 'Live diagnostics data could not be loaded.');
    const main = document.getElementById('workspacePages');
    if (main) {
      const activePage = document.querySelector('.lab-page:not([hidden])') || page('dashboard');
      if (activePage) {
        activePage.innerHTML = `
          <div class="lab-page-heading"><div><p class="lab-eyebrow">LIVE WORKSPACE</p><h1>Diagnostics data</h1><p>The workspace could not load live records from Neon.</p></div></div>
          <section class="lab-card lab-screen-card"><div class="lab-empty-state"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i><strong>Live data unavailable</strong><span>${esc(error.message || 'Please check your connection and try again.')}</span></div></section>`;
      }
    }
  }
}).catch(() => {});
