import portalGate from '../portal-access.mjs?v=20261220a';

(function () {
  'use strict';

  let orders = [];
  let inventory = [];
  let liveClient = null;
  let greetingName = 'Owner';
  const statusLabels = {
    pending: 'Pending',
    processing: 'Processing',
    ready: 'Ready for collection',
    dispatched: 'Dispatched',
    completed: 'Completed',
    cancelled: 'Cancelled'
  };
  const statusClasses = {
    pending: 'status-pending',
    processing: 'status-processing',
    ready: 'status-ready',
    dispatched: 'status-dispatched',
    completed: 'status-completed',
    cancelled: 'status-cancelled'
  };
  const typeLabels = {
    retail: 'Retail',
    wholesale: 'Wholesale',
    prescription: 'Prescription'
  };
  const steps = [
    { key: 'received', label: 'Order received' },
    { key: 'processing', label: 'Processing' },
    { key: 'ready', label: 'Ready for collection' },
    { key: 'dispatched', label: 'Dispatched' }
  ];
  const elements = {
    greeting: document.getElementById('greetingLine'),
    date: document.getElementById('liveDate'),
    time: document.getElementById('liveTime'),
    onlineToggle: document.getElementById('onlineToggle'),
    onlineLabel: document.getElementById('onlineLabel'),
    operatingStatus: document.getElementById('operatingStatus'),
    notificationCount: document.getElementById('notificationCount'),
    sidebarPendingCount: document.getElementById('sidebarPendingCount'),
    todayRetailCount: document.getElementById('todayRetailCount'),
    todayWholesaleCount: document.getElementById('todayWholesaleCount'),
    pendingPrescriptionCount: document.getElementById('pendingPrescriptionCount'),
    completedOrderCount: document.getElementById('completedOrderCount'),
    needsAttention: document.getElementById('needsAttentionList'),
    recentOrders: document.getElementById('recentOrdersList'),
    retailTabCount: document.getElementById('retailTabCount'),
    wholesaleTabCount: document.getElementById('wholesaleTabCount'),
    prescriptionTabCount: document.getElementById('prescriptionTabCount'),
    orderList: document.getElementById('orderList'),
    orderListEmpty: document.getElementById('orderListEmpty'),
    orderDetail: document.getElementById('orderDetail'),
    search: document.getElementById('orderSearch'),
    statusFilter: document.getElementById('statusFilter'),
    inventoryAlerts: document.getElementById('inventoryAlerts'),
    retailInventoryBody: document.getElementById('retailInventoryBody'),
    wholesaleInventoryBody: document.getElementById('wholesaleInventoryBody'),
    retailSalesList: document.getElementById('retailSalesList'),
    wholesaleSalesList: document.getElementById('wholesaleSalesList'),
    retailSalesTotal: document.getElementById('retailSalesTotal'),
    wholesaleSalesTotal: document.getElementById('wholesaleSalesTotal'),
    patientSearch: document.getElementById('patientSearch'),
    patientTableBody: document.getElementById('patientTableBody'),
    patientListEmpty: document.getElementById('patientListEmpty'),
    patientDetail: document.getElementById('patientDetail'),
    analyticsDateRange: document.getElementById('analyticsDateRange'),
    analyticsSummary: document.getElementById('analyticsSummary'),
    salesByDayChart: document.getElementById('salesByDayChart'),
    salesSplitChart: document.getElementById('salesSplitChart'),
    topProductsChart: document.getElementById('topProductsChart'),
    settingsForm: document.getElementById('pharmacySettingsForm'),
    settingsPharmacyName: document.getElementById('settingsPharmacyName'),
    settingsOpeningTime: document.getElementById('settingsOpeningTime'),
    settingsClosingTime: document.getElementById('settingsClosingTime'),
    settingsOpeningDays: document.getElementById('settingsOpeningDays'),
    settingsDaysError: document.getElementById('settingsDaysError'),
    settingsTimeError: document.getElementById('settingsTimeError'),
    settingsDeliveryAreas: document.getElementById('settingsDeliveryAreas'),
    settingsFeedback: document.getElementById('settingsFeedback'),
    toast: document.getElementById('pharmacyToast'),
    receipt: document.getElementById('printReceipt')
  };
  let activeType = 'retail';
  let activeView = 'dashboard';
  let selectedOrderId = null;
  let selectedPatientKey = null;
  let toastTimer = 0;
  let isOnline = true;

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
  }

  function formatMoney(value) {
    return 'GHS ' + Number(value || 0).toFixed(2);
  }

  function formatDateTime(value, options) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Time unavailable';
    return new Intl.DateTimeFormat('en-GH', options || {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    }).format(date);
  }

  function formatTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('en-GH', { hour: '2-digit', minute: '2-digit' }).format(date);
  }

  function orderSubtotal(order) {
    if (order.total_amount !== undefined && order.total_amount !== null) return Number(order.total_amount || 0);
    return order.items.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unit_price), 0);
  }

  function orderTax(order) {
    if (order.total_amount !== undefined && order.total_amount !== null) return 0;
    return Math.round((orderTotal(order) - orderSubtotal(order)) * 100) / 100;
  }

  function orderTotal(order) {
    if (order.total_amount !== undefined && order.total_amount !== null) return Number(order.total_amount || 0);
    return Math.round(orderSubtotal(order) * 115) / 100;
  }

  function showToast(message) {
    elements.toast.textContent = message;
    elements.toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      elements.toast.hidden = true;
    }, 3200);
  }

  function updateClock() {
    const now = new Date();
    const hour = now.getHours();
    const greeting = hour < 12 ? 'Good morning' : (hour < 17 ? 'Good afternoon' : 'Good evening');
    elements.greeting.textContent = greeting + ', ' + greetingName;
    elements.date.textContent = new Intl.DateTimeFormat('en-GH', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }).format(now);
    elements.time.textContent = new Intl.DateTimeFormat('en-GH', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).format(now);
  }

  function operatingTimeMinutes(value) {
    if (!/^\d{2}:\d{2}$/.test(value)) return null;
    const [hour, minute] = value.split(':').map(Number);
    if (hour > 23 || minute > 59) return null;
    return hour * 60 + minute;
  }

  function formatOperatingTime(value) {
    const [hour, minute] = value.split(':').map(Number);
    const period = hour >= 12 ? 'PM' : 'AM';
    const displayHour = String(hour % 12 || 12).padStart(2, '0');
    return displayHour + ':' + String(minute).padStart(2, '0') + ' ' + period;
  }

  function updateOperatingStatus() {
    const openingDays = Array.from(elements.settingsOpeningDays.querySelectorAll('input[name="openingDays"]:checked'))
      .map((input) => Number(input.value));
    const openingMinutes = operatingTimeMinutes(elements.settingsOpeningTime.value);
    const closingMinutes = operatingTimeMinutes(elements.settingsClosingTime.value);
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    let status;
    let isOpen = false;

    if (!openingDays.length) {
      status = 'Closed, no opening day set';
    } else if (openingMinutes === null || closingMinutes === null || closingMinutes <= openingMinutes) {
      status = 'Closed, hours need correction';
    } else {
      const currentParts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Africa/Accra',
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
      }).formatToParts(new Date());
      const currentWeekday = currentParts.find((part) => part.type === 'weekday').value;
      const currentDay = dayNames.indexOf(currentWeekday);
      const currentHour = Number(currentParts.find((part) => part.type === 'hour').value);
      const currentMinute = Number(currentParts.find((part) => part.type === 'minute').value);
      const currentMinutes = currentHour * 60 + currentMinute;

      if (openingDays.includes(currentDay) && currentMinutes >= openingMinutes && currentMinutes < closingMinutes) {
        isOpen = true;
        status = 'Open now';
      } else {
        let nextOffset = 0;
        if (!(openingDays.includes(currentDay) && currentMinutes < openingMinutes)) {
          nextOffset = Array.from({ length: 7 }, (_, index) => index + 1)
            .find((offset) => openingDays.includes((currentDay + offset) % 7));
        }
        status = 'Closed, opens ' + dayNames[(currentDay + nextOffset) % 7] + ' ' +
          formatOperatingTime(elements.settingsOpeningTime.value);
      }
    }

    elements.operatingStatus.textContent = status;
    elements.operatingStatus.setAttribute('aria-label', status);
    elements.operatingStatus.classList.toggle('is-open', isOpen);
    elements.operatingStatus.classList.toggle('is-closed', !isOpen);
  }

  function todayOrders(type) {
    const today = new Date();
    return orders.filter((order) => {
      const created = new Date(order.created_at);
      return order.type === type &&
        created.getFullYear() === today.getFullYear() &&
        created.getMonth() === today.getMonth() &&
        created.getDate() === today.getDate();
    });
  }

  function pendingCount() {
    return orders.filter((order) => order.status === 'pending').length;
  }

  function updateCounts() {
    const pending = pendingCount();
    elements.todayRetailCount.textContent = String(todayOrders('retail').length);
    elements.todayWholesaleCount.textContent = String(todayOrders('wholesale').length);
    elements.pendingPrescriptionCount.textContent = String(
      orders.filter((order) => order.type === 'prescription' && order.status === 'pending').length
    );
    elements.completedOrderCount.textContent = String(
      orders.filter((order) => order.status === 'completed').length
    );
    elements.notificationCount.textContent = String(pending);
    elements.notificationCount.hidden = pending === 0;
    elements.sidebarPendingCount.textContent = String(pending);
    elements.sidebarPendingCount.hidden = pending === 0;
    elements.retailTabCount.textContent = String(orders.filter((order) => order.type === 'retail').length);
    elements.wholesaleTabCount.textContent = String(orders.filter((order) => order.type === 'wholesale').length);
    elements.prescriptionTabCount.textContent = String(orders.filter((order) => order.type === 'prescription').length);
    const notificationButton = document.getElementById('notificationsButton');
    notificationButton.setAttribute('aria-label', pending ? 'View ' + pending + ' pending items' : 'No pending items');
  }

  function renderDashboard() {
    elements.needsAttention.replaceChildren();
    const pendingOrders = orders.filter((order) => order.status === 'pending' && order.type !== 'prescription');
    const pendingPrescriptions = orders.filter((order) => order.type === 'prescription' && order.status === 'pending');
    const lowStockItems = inventory.filter((item) => item.stock <= item.low_stock_at);

    function addAttentionItem(iconName, title, detail, onClick) {
      const button = make('button', 'attention-item');
      button.type = 'button';
      const icon = make('span', 'attention-item-icon');
      const iconElement = make('i', iconName);
      iconElement.setAttribute('aria-hidden', 'true');
      icon.append(iconElement);
      const copy = make('span', 'attention-item-copy');
      copy.append(make('strong', '', title), make('small', '', detail));
      const arrow = make('i', 'fa-solid fa-arrow-right attention-item-arrow');
      arrow.setAttribute('aria-hidden', 'true');
      button.append(icon, copy, arrow);
      button.addEventListener('click', onClick);
      elements.needsAttention.append(button);
    }

    pendingOrders.forEach((order) => {
      addAttentionItem(
        'fa-solid fa-receipt',
        'Pending order',
        order.id + ' · ' + order.patient_name,
        () => openOrder(order)
      );
    });
    pendingPrescriptions.forEach((order) => {
      addAttentionItem(
        'fa-solid fa-prescription',
        'Prescription awaiting review',
        order.id + ' · ' + order.patient_name,
        () => openOrder(order)
      );
    });
    lowStockItems.forEach((item) => {
      addAttentionItem(
        'fa-solid fa-triangle-exclamation',
        'Low stock',
        item.name + ' · ' + item.stock + ' left',
        () => {
          showView('inventory');
          document.getElementById('inventoryHeading').focus();
        }
      );
    });
    if (!elements.needsAttention.childElementCount) {
      elements.needsAttention.append(make('p', 'dashboard-list-empty', 'No items need attention.'));
    }

    elements.recentOrders.replaceChildren();
    const recent = orders.slice()
      .sort((left, right) => new Date(right.created_at) - new Date(left.created_at))
      .slice(0, 5);
    recent.forEach((order) => {
      const button = make('button', 'recent-order-item');
      button.type = 'button';
      const heading = make('span', 'recent-order-heading');
      heading.append(make('strong', '', order.id), statusPill(order.status));
      const details = make('span', 'recent-order-details');
      details.append(
        make('span', '', order.patient_name),
        make('span', '', formatDateTime(order.created_at))
      );
      button.append(heading, details);
      button.addEventListener('click', () => openOrder(order));
      elements.recentOrders.append(button);
    });
  }

  function updateStatusFilter() {
    const previous = elements.statusFilter.value;
    const statuses = Array.from(new Set(orders.filter((order) => order.type === activeType).map((order) => order.status)));
    elements.statusFilter.replaceChildren(new Option('All statuses', 'all'));
    statuses.forEach((status) => {
      elements.statusFilter.add(new Option(statusLabels[status] || status, status));
    });
    elements.statusFilter.value = statuses.includes(previous) ? previous : 'all';
  }

  function statusPill(status) {
    return make('span', 'pharmacy-status ' + (statusClasses[status] || ''), statusLabels[status] || status);
  }

  function renderOrderList() {
    const searchText = elements.search.value.trim().toLowerCase();
    const status = elements.statusFilter.value;
    const matching = orders.filter((order) => {
      const hasSearch = !searchText ||
        order.id.toLowerCase().includes(searchText) ||
        order.patient_name.toLowerCase().includes(searchText);
      return order.type === activeType && hasSearch && (status === 'all' || order.status === status);
    });

    elements.orderList.replaceChildren();
    elements.orderListEmpty.hidden = matching.length > 0;
    matching.forEach((order) => {
      const card = make('button', 'pharmacy-order-card' + (order.id === selectedOrderId ? ' is-selected' : ''));
      card.type = 'button';
      card.setAttribute('aria-pressed', String(order.id === selectedOrderId));
      card.setAttribute('aria-label', order.id + ', ' + order.patient_name + ', ' + statusLabels[order.status]);

      const top = make('span', 'order-card-top');
      top.append(make('strong', 'order-card-id', order.id));
      top.append(make('span', 'order-card-type', typeLabels[order.type]));
      const name = make('span', 'order-card-name', order.patient_name);
      const bottom = make('span', 'order-card-bottom');
      bottom.append(make('strong', '', formatMoney(orderTotal(order))));
      bottom.append(make('span', '', formatDateTime(order.created_at)));
      bottom.append(statusPill(order.status));
      card.append(top, name, bottom);
      card.addEventListener('click', () => {
        selectedOrderId = order.id;
        renderOrderList();
        renderOrderDetail();
      });
      elements.orderList.append(card);
    });
  }

  function infoPair(label, value) {
    const wrapper = make('div');
    wrapper.append(make('dt', '', label), make('dd', '', value));
    return wrapper;
  }

  function itemTable(order) {
    const wrapper = make('div', 'table-scroll detail-items-scroll');
    const table = make('table', 'detail-items-table');
    const head = make('thead');
    const headerRow = make('tr');
    ['Item', 'Qty', 'Unit price', 'Line total'].forEach((label) => headerRow.append(make('th', '', label)));
    head.append(headerRow);
    const body = make('tbody');
    order.items.forEach((item) => {
      const row = make('tr');
      row.append(
        make('td', '', item.name),
        make('td', '', item.quantity),
        make('td', '', formatMoney(item.unit_price)),
        make('td', '', formatMoney(Number(item.quantity) * Number(item.unit_price)))
      );
      body.append(row);
    });
    table.append(head, body);
    wrapper.append(table);
    return wrapper;
  }

  function timelineFor(order) {
    const currentStage = order.status === 'completed' ? 3 :
      ({ pending: 0, processing: 1, ready: 2, dispatched: 3, cancelled: 0 }[order.status] || 0);
    const list = make('ol', 'pharmacy-timeline');
    steps.forEach((step, index) => {
      const item = make('li', 'timeline-step' + (index <= currentStage && order.status !== 'cancelled' ? ' is-done' : ''));
      item.append(make('span', '', step.label));
      if (index <= currentStage && order.status !== 'cancelled') {
        const recorded = order.status_history[step.key];
        const fallback = new Date(new Date(order.created_at).getTime() + index * 7 * 60000).toISOString();
        const time = make('time', '', formatTime(recorded || fallback));
        item.append(time);
      }
      list.append(item);
    });
    return list;
  }

  function recordStatus(order, status) {
    order.status = status;
    const historyKey = status === 'ready' ? 'ready' : status;
    order.status_history[historyKey] = new Date().toISOString();
  }

  function actionButton(label, className, onClick) {
    const button = make('button', 'pharmacy-button ' + (className || ''), label);
    button.type = 'button';
    button.addEventListener('click', onClick);
    return button;
  }

  async function setOrderStatus(order, status, message) {
    if (!liveClient || !order.dbId) {
      showToast('Not connected to the live database.');
      return;
    }
    const { error } = await liveClient
      .from('business_orders')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', order.dbId);
    if (error) {
      showToast(error.message || 'The order could not be updated.');
      return;
    }
    recordStatus(order, status);
    updateCounts();
    renderDashboard();
    renderOrderList();
    renderOrderDetail();
    renderSales();
    renderPatientRecords();
    renderAnalytics();
    showToast(message || 'Order status updated.');
  }

  function renderCancelConfirmation(order, host) {
    const box = make('div', 'inline-confirm');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Confirm order cancellation');
    box.append(make('p', '', 'Cancel this order? The customer will see it as cancelled when they check the reference.'));
    const actions = make('div', 'inline-confirm-actions');
    actions.append(
      actionButton('Keep order', '', () => renderOrderDetail()),
      actionButton('Confirm cancellation', 'pharmacy-button-danger', () => setOrderStatus(order, 'cancelled', 'Order cancelled.'))
    );
    box.append(actions);
    host.append(box);
    box.querySelector('button').focus();
  }

  function renderNoteForm(order, host) {
    const form = make('form', 'inline-form');
    const label = make('label', '', 'Add a note to this order');
    const textarea = make('textarea');
    textarea.name = 'orderNote';
    textarea.maxLength = 500;
    textarea.required = true;
    textarea.placeholder = 'Write a short internal note';
    textarea.value = order.note || '';
    label.append(textarea);
    const error = make('p', 'form-error');
    error.hidden = true;
    const actions = make('div', 'inline-form-actions');
    const save = make('button', 'pharmacy-button pharmacy-button-primary', 'Save note');
    save.type = 'submit';
    const cancel = actionButton('Cancel', '', () => renderOrderDetail());
    actions.append(save, cancel);
    form.append(label, error, actions);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const note = textarea.value.trim();
      if (!note) {
        error.textContent = 'Enter a note, or cancel to close this form.';
        error.hidden = false;
        textarea.focus();
        return;
      }
      if (!liveClient || !order.dbId) {
        error.textContent = 'Not connected to the live database.';
        error.hidden = false;
        return;
      }
      const combined = [order.notes, 'Note: ' + note].filter(Boolean).join('\n').slice(0, 1000);
      const { error: updateError } = await liveClient
        .from('business_orders')
        .update({ notes: combined, updated_at: new Date().toISOString() })
        .eq('id', order.dbId);
      if (updateError) {
        error.textContent = updateError.message || 'The note could not be saved.';
        error.hidden = false;
        return;
      }
      order.notes = combined;
      order.note = combined;
      renderOrderDetail();
      showToast('Order note saved.');
    });
    host.append(form);
    textarea.focus();
  }

  function renderOrderDetail() {
    const order = orders.find((item) => item.id === selectedOrderId);
    elements.orderDetail.replaceChildren();
    if (!order) {
      const empty = make('div', 'pharmacy-detail-empty');
      const icon = make('span');
      const iconElement = make('i', 'fa-regular fa-clipboard');
      iconElement.setAttribute('aria-hidden', 'true');
      icon.append(iconElement);
      empty.append(icon, make('h3', '', 'Select an order'), make('p', '', 'Choose an order from the list to view its details and live actions.'));
      elements.orderDetail.append(empty);
      return;
    }

    const heading = make('div', 'detail-heading');
    const title = make('div');
    title.append(make('h3', '', order.id), make('p', '', typeLabels[order.type] + ' order'));
    heading.append(title, statusPill(order.status));

    const meta = make('dl', 'detail-meta-grid');
    meta.append(
      infoPair('Patient / customer', order.patient_name),
      infoPair('Phone', order.phone),
      infoPair('Order time', formatDateTime(order.created_at, { dateStyle: 'medium', timeStyle: 'short' })),
      infoPair('Payment', order.payment),
      infoPair('Branch', order.branch)
    );

    const itemsTitle = make('h4', 'detail-items-heading', 'Items');
    const subtotal = orderSubtotal(order);
    const tax = orderTax(order);
    const totals = make('div', 'detail-totals');
    [
      ['Subtotal', formatMoney(subtotal)],
      ['VAT (15%)', formatMoney(tax)],
      ['Total', formatMoney(orderTotal(order))]
    ].forEach(([label, amount], index) => {
      const row = make('div', index === 2 ? 'total-row' : '');
      row.append(make('span', '', label), make('strong', '', amount));
      totals.append(row);
    });

    const statusBox = make('div', 'detail-status-box');
    statusBox.append(make('strong', '', 'Current status'), statusPill(order.status));
    const timelineHeading = make('h4', 'timeline-heading', 'Order progress');
    const timeline = timelineFor(order);
    const actions = make('div', 'detail-actions');
    const interactive = make('div');

    if (order.status === 'pending') {
      actions.append(actionButton('Confirm order', 'pharmacy-button-primary', () => setOrderStatus(order, 'processing', 'Order moved to processing.')));
    } else if (order.status === 'processing') {
      actions.append(actionButton('Prepare for dispatch', 'pharmacy-button-primary', () => setOrderStatus(order, 'ready', 'Order marked ready for collection.')));
    } else if (order.status === 'ready') {
      actions.append(actionButton('Mark as dispatched', 'pharmacy-button-primary', () => setOrderStatus(order, 'dispatched', 'Order marked as dispatched.')));
    } else if (order.status === 'dispatched') {
      actions.append(actionButton('Mark complete', 'pharmacy-button-primary', () => setOrderStatus(order, 'completed', 'Order marked complete.')));
    }
    if (!['completed', 'cancelled', 'dispatched'].includes(order.status)) {
      actions.append(actionButton('Cancel order', 'pharmacy-button-danger', () => renderCancelConfirmation(order, interactive)));
    }
    actions.append(
      actionButton('Add note', '', () => renderNoteForm(order, interactive)),
      actionButton('Print receipt', '', () => printReceipt(order))
    );

    elements.orderDetail.append(heading, meta, itemsTitle, itemTable(order), totals, statusBox, timelineHeading, timeline, actions, interactive);
    if (order.note) elements.orderDetail.append(make('p', 'order-note', 'Note: ' + order.note));
  }

  function chooseOrderType(type, focusTab) {
    activeType = type;
    document.querySelectorAll('.pharmacy-order-tab').forEach((tab) => {
      const isActive = tab.dataset.orderType === type;
      tab.classList.toggle('is-active', isActive);
      tab.setAttribute('aria-selected', String(isActive));
      if (isActive) {
        document.getElementById('orderList').setAttribute('aria-labelledby', tab.id);
        if (focusTab) tab.focus();
      }
    });
    updateStatusFilter();
    renderOrderList();
    if (!orders.some((order) => order.id === selectedOrderId && order.type === activeType)) selectedOrderId = null;
    renderOrderList();
    renderOrderDetail();
  }

  function showView(view) {
    activeView = view;
    document.querySelectorAll('.pharmacy-view').forEach((section) => {
      const isActive = section.id === 'view-' + activeView;
      section.hidden = !isActive;
      section.classList.toggle('is-active', isActive);
    });
    document.querySelectorAll('.pharmacy-nav-item[data-view]').forEach((button) => {
      const isActive = button.dataset.view === view;
      button.classList.toggle('is-active', isActive);
      if (isActive) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    if (view === 'orders') {
      document.querySelector('.pharmacy-orders-panel').scrollIntoView({ block: 'start', behavior: 'smooth' });
    } else if (view !== 'dashboard') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function openOrder(order) {
    elements.search.value = '';
    selectedOrderId = null;
    showView('orders');
    chooseOrderType(order.type);
    elements.statusFilter.value = 'all';
    selectedOrderId = order.id;
    renderOrderList();
    renderOrderDetail();
    elements.orderList.querySelector('[aria-pressed="true"]')?.focus();
  }

  function renderInventory() {
    elements.retailInventoryBody.replaceChildren();
    elements.wholesaleInventoryBody.replaceChildren();
    elements.inventoryAlerts.replaceChildren();
    const lowStock = inventory.filter((item) => item.stock <= item.low_stock_at);
    if (lowStock.length === 0) {
      const clear = make('p', 'inventory-alert', 'All stock levels are above their low-stock threshold.');
      elements.inventoryAlerts.append(clear);
    } else {
      lowStock.forEach((item) => {
        const alert = make('p', 'inventory-alert');
        const icon = make('i', 'fa-solid fa-triangle-exclamation');
        icon.setAttribute('aria-hidden', 'true');
        alert.append(icon, document.createTextNode(item.name + ': ' + item.stock + ' units remaining (low-stock threshold ' + item.low_stock_at + ').'));
        elements.inventoryAlerts.append(alert);
      });
    }

    inventory.forEach((item) => {
      const retailRow = make('tr');
      retailRow.append(make('td', '', item.name), make('td', '', item.sku));
      retailRow.append(editableCell(item, 'retail_price', 'Retail price for ' + item.name, '0.01'));
      retailRow.append(editableCell(item, 'stock', 'Stock count for ' + item.name, '1'));
      const stockCell = make('td');
      stockCell.append(make('span', 'stock-status' + (item.stock <= item.low_stock_at ? ' is-low' : ''), item.stock <= item.low_stock_at ? 'Low stock' : 'In stock'));
      retailRow.append(stockCell);
      elements.retailInventoryBody.append(retailRow);

      const wholesaleRow = make('tr');
      wholesaleRow.append(
        make('td', '', item.name),
        editableCell(item, 'wholesale_price', 'Wholesale unit price for ' + item.name, '0.01'),
        make('td', '', item.moq + ' units'),
        make('td', '', item.stock + ' units')
      );
      elements.wholesaleInventoryBody.append(wholesaleRow);
    });
  }

  function editableCell(item, property, label, step) {
    const cell = make('td');
    const input = make('input', 'inventory-input');
    input.type = 'number';
    input.min = '0';
    input.step = step;
    input.value = String(item[property]);
    input.setAttribute('aria-label', label);
    input.addEventListener('change', async () => {
      const value = Number(input.value);
      if (!Number.isFinite(value) || value < 0) {
        input.value = String(item[property]);
        showToast('Use a zero or higher number.');
        return;
      }
      const next = property === 'stock' ? Math.floor(value) : Math.round(value * 100) / 100;
      const column = property === 'stock' ? 'stock' : 'price';
      if (!liveClient || !item.dbId) {
        input.value = String(item[property]);
        showToast('Not connected to the live database.');
        return;
      }
      input.disabled = true;
      const { error } = await liveClient
        .from('business_products')
        .update({ [column]: next, updated_at: new Date().toISOString() })
        .eq('id', item.dbId);
      input.disabled = false;
      if (error) {
        input.value = String(item[property]);
        showToast(error.message || 'The product could not be updated.');
        return;
      }
      if (property === 'stock') {
        item.stock = next;
      } else {
        item.retail_price = next;
        item.wholesale_price = next;
      }
      renderInventory();
      renderDashboard();
      showToast('Product updated in Neon.');
    });
    cell.append(input);
    return cell;
  }

  function renderSales() {
    const retailOrders = orders.filter((order) => order.type === 'retail' && order.status === 'completed');
    const wholesaleOrders = orders.filter((order) => order.type === 'wholesale' && order.status === 'completed');
    renderSalesRows(retailOrders, elements.retailSalesList);
    renderSalesRows(wholesaleOrders, elements.wholesaleSalesList);
    elements.retailSalesTotal.textContent = formatMoney(retailOrders.reduce((sum, order) => sum + orderTotal(order), 0));
    elements.wholesaleSalesTotal.textContent = formatMoney(wholesaleOrders.reduce((sum, order) => sum + orderTotal(order), 0));
  }

  function renderSalesRows(sales, container) {
    container.replaceChildren();
    if (!sales.length) {
      container.append(make('p', 'pharmacy-list-empty', 'No completed orders yet.'));
      return;
    }
    sales.forEach((order) => {
      const row = make('div', 'sales-row');
      const label = make('span');
      label.append(make('strong', '', order.id + ' · ' + order.patient_name));
      label.append(make('small', '', formatDateTime(order.created_at)));
      const link = make('button', 'pharmacy-button', 'View order');
      link.type = 'button';
      link.addEventListener('click', () => {
        showView('orders');
        chooseOrderType(order.type);
        selectedOrderId = order.id;
        renderOrderList();
        renderOrderDetail();
        document.getElementById('orderDetail').scrollIntoView({ block: 'start', behavior: 'smooth' });
      });
      row.append(label, make('strong', '', formatMoney(orderTotal(order))), link);
      container.append(row);
    });
  }

  function patientRecords() {
    const records = new Map();
    orders.filter((order) => order.type !== 'wholesale').forEach((order) => {
      const key = order.patient_name + '|' + order.phone;
      if (!records.has(key)) {
        records.set(key, { key, name: order.patient_name, phone: order.phone, orders: [] });
      }
      records.get(key).orders.push(order);
    });
    return Array.from(records.values()).map((patient) => {
      patient.orders.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      patient.lastOrder = patient.orders[0];
      return patient;
    }).sort((a, b) => new Date(b.lastOrder.created_at) - new Date(a.lastOrder.created_at));
  }

  function renderPatientRecords() {
    const query = elements.patientSearch.value.trim().toLowerCase();
    const matching = patientRecords().filter((patient) => {
      return (patient.name + ' ' + patient.phone + ' ' + patient.orders.map((order) => order.id).join(' '))
        .toLowerCase().includes(query);
    });
    if (!matching.some((patient) => patient.key === selectedPatientKey)) {
      selectedPatientKey = matching.length ? matching[0].key : null;
    }

    elements.patientTableBody.replaceChildren();
    matching.forEach((patient) => {
      const row = make('tr', patient.key === selectedPatientKey ? 'is-selected' : '');
      const nameCell = make('td');
      const select = make('button', 'patient-name-button', 'Patient: ' + patient.name);
      select.type = 'button';
      select.setAttribute('aria-pressed', String(patient.key === selectedPatientKey));
      select.addEventListener('click', () => {
        selectedPatientKey = patient.key;
        renderPatientRecords();
      });
      nameCell.append(select);
      row.append(
        nameCell,
        make('td', '', patient.phone),
        make('td', '', patient.lastOrder.id + ' · ' + formatDateTime(patient.lastOrder.created_at)),
        make('td', '', String(patient.orders.length))
      );
      elements.patientTableBody.append(row);
    });
    elements.patientListEmpty.hidden = matching.length > 0;
    renderPatientDetail(matching.find((patient) => patient.key === selectedPatientKey));
  }

  function renderPatientDetail(patient) {
    elements.patientDetail.replaceChildren();
    if (!patient) {
      const empty = make('div', 'pharmacy-detail-empty');
      empty.append(
        make('span', '', '—'),
        make('h3', '', 'No patient selected'),
        make('p', '', 'Search for another patient or clear the search.')
      );
      elements.patientDetail.append(empty);
      return;
    }

    const heading = make('div', 'patient-detail-heading');
    heading.append(
      make('h3', '', 'Patient: ' + patient.name),
      make('p', '', patient.phone + ' · ' + patient.orders.length + ' order(s)')
    );
    const lastOrder = make('p', 'patient-last-order');
    lastOrder.append(
      make('strong', '', 'Last order: '),
      document.createTextNode(patient.lastOrder.id + ' · ' + formatDateTime(patient.lastOrder.created_at))
    );
    const historyHeading = make('h4', '', 'Orders');
    const history = make('div', 'patient-order-history');
    patient.orders.forEach((order) => {
      const card = make('article', 'patient-order-card');
      const title = make('div', 'patient-order-title');
      title.append(make('strong', '', order.id), statusPill(order.status));
      const items = order.items.map((item) => item.quantity + ' × ' + item.name).join(', ');
      card.append(
        title,
        make('p', '', formatDateTime(order.created_at) + ' · ' + typeLabels[order.type]),
        make('p', 'patient-order-items', items),
        make('strong', 'patient-order-total', formatMoney(orderTotal(order)))
      );
      history.append(card);
    });
    elements.patientDetail.append(heading, lastOrder, historyHeading, history);
  }

  function completedSalesInRange() {
    const range = elements.analyticsDateRange.value;
    const cutoff = range === 'all' ? null : new Date();
    if (cutoff) {
      cutoff.setHours(0, 0, 0, 0);
      cutoff.setDate(cutoff.getDate() - Number(range) + 1);
    }
    return orders.filter((order) => {
      if (order.status !== 'completed' || !['retail', 'wholesale'].includes(order.type)) return false;
      return !cutoff || new Date(order.created_at) >= cutoff;
    });
  }

  function renderAnalytics() {
    const sales = completedSalesInRange();
    const retailSales = sales.filter((order) => order.type === 'retail');
    const wholesaleSales = sales.filter((order) => order.type === 'wholesale');
    const total = sales.reduce((sum, order) => sum + orderTotal(order), 0);
    const summaries = [
      ['Completed sales', formatMoney(total)],
      ['Completed orders', String(sales.length)],
      ['Average order value', formatMoney(sales.length ? total / sales.length : 0)],
      ['Retail / wholesale', retailSales.length + ' / ' + wholesaleSales.length]
    ];
    elements.analyticsSummary.replaceChildren();
    summaries.forEach(([label, value]) => {
      const card = make('article', 'analytics-summary-card');
      card.append(make('span', '', label), make('strong', '', value));
      elements.analyticsSummary.append(card);
    });
    renderSalesByDay(sales);
    renderSalesSplit(retailSales, wholesaleSales);
    renderTopProducts(sales);
  }

  function renderSalesByDay(sales) {
    elements.salesByDayChart.replaceChildren();
    const grouped = new Map();
    sales.forEach((order) => {
      const date = new Date(order.created_at);
      const key = [date.getFullYear(), date.getMonth(), date.getDate()].join('-');
      if (!grouped.has(key)) {
        grouped.set(key, {
          date,
          label: formatDateTime(order.created_at, { day: '2-digit', month: 'short' }),
          total: 0
        });
      }
      grouped.get(key).total += orderTotal(order);
    });
    const days = Array.from(grouped.values()).sort((a, b) => a.date - b.date);
    if (!days.length) {
      elements.salesByDayChart.append(make('p', 'pharmacy-list-empty', 'No completed sales in this date range.'));
      return;
    }
    const max = Math.max(...days.map((day) => day.total), 0);
    days.forEach((day) => {
      const column = make('div', 'sales-day-column');
      const track = make('span', 'sales-day-track');
      track.setAttribute('role', 'img');
      track.setAttribute('aria-label', day.label + ': ' + formatMoney(day.total));
      const fill = make('span', 'sales-day-fill');
      fill.style.height = (max ? Math.max(5, day.total / max * 100) : 0) + '%';
      track.append(fill);
      column.append(make('strong', 'sales-day-value', formatMoney(day.total)), track, make('span', 'sales-day-label', day.label));
      elements.salesByDayChart.append(column);
    });
  }

  function renderSalesSplit(retailSales, wholesaleSales) {
    elements.salesSplitChart.replaceChildren();
    const entries = [
      { label: 'Retail', orders: retailSales, total: retailSales.reduce((sum, order) => sum + orderTotal(order), 0) },
      { label: 'Wholesale', orders: wholesaleSales, total: wholesaleSales.reduce((sum, order) => sum + orderTotal(order), 0) }
    ];
    const max = Math.max(...entries.map((entry) => entry.total), 0);
    entries.forEach((entry) => {
      const row = make('div', 'sales-split-row');
      const label = make('div', 'sales-split-label');
      label.append(make('strong', '', entry.label), make('span', '', entry.orders.length + ' completed order(s)'));
      const track = make('span', 'sales-split-track');
      track.setAttribute('role', 'img');
      track.setAttribute('aria-label', entry.label + ': ' + formatMoney(entry.total));
      const fill = make('span', 'sales-split-fill');
      fill.style.width = (max ? entry.total / max * 100 : 0) + '%';
      track.append(fill);
      row.append(label, track, make('strong', 'sales-split-total', formatMoney(entry.total)));
      elements.salesSplitChart.append(row);
    });
  }

  function renderTopProducts(sales) {
    elements.topProductsChart.replaceChildren();
    const products = new Map();
    sales.forEach((order) => {
      order.items.forEach((item) => {
        if (!products.has(item.name)) products.set(item.name, { name: item.name, quantity: 0 });
        products.get(item.name).quantity += Number(item.quantity);
      });
    });
    const topProducts = Array.from(products.values()).sort((a, b) => b.quantity - a.quantity).slice(0, 5);
    if (!topProducts.length) {
      elements.topProductsChart.append(make('li', 'pharmacy-list-empty', 'No completed products in this date range.'));
      return;
    }
    const max = Math.max(...topProducts.map((product) => product.quantity), 0);
    topProducts.forEach((product) => {
      const row = make('li', 'top-product-row');
      const label = make('span', 'top-product-name', product.name);
      const track = make('span', 'top-product-track');
      track.setAttribute('role', 'img');
      track.setAttribute('aria-label', product.name + ': ' + product.quantity + ' units');
      const fill = make('span', 'top-product-fill');
      fill.style.width = (max ? product.quantity / max * 100 : 0) + '%';
      track.append(fill);
      row.append(label, track, make('strong', '', product.quantity + ' units'));
      elements.topProductsChart.append(row);
    });
  }

  function updateClosingTimeValidity() {
    const opening = elements.settingsOpeningTime.value;
    const closing = elements.settingsClosingTime.value;
    const invalid = Boolean(opening && closing && closing <= opening);
    elements.settingsClosingTime.setCustomValidity(
      invalid ? 'Closing time must be later than opening time.' : ''
    );
    elements.settingsTimeError.hidden = !invalid;
    if (invalid) {
      elements.settingsOpeningTime.setAttribute('aria-invalid', 'true');
      elements.settingsClosingTime.setAttribute('aria-invalid', 'true');
    } else {
      if (elements.settingsOpeningTime.checkValidity()) elements.settingsOpeningTime.removeAttribute('aria-invalid');
      if (elements.settingsClosingTime.checkValidity()) elements.settingsClosingTime.removeAttribute('aria-invalid');
    }
    return invalid;
  }

  function updateOpeningDaysValidity(showError) {
    const dayInputs = Array.from(document.querySelectorAll('input[name="openingDays"]'));
    const invalid = !dayInputs.some((input) => input.checked);
    const shouldShowError = invalid && (showError || !elements.settingsDaysError.hidden);
    elements.settingsDaysError.hidden = !shouldShowError;
    if (shouldShowError) elements.settingsOpeningDays.setAttribute('aria-invalid', 'true');
    else if (!invalid) elements.settingsOpeningDays.removeAttribute('aria-invalid');
    return invalid;
  }

  function validateSettings() {
    const daysInvalid = updateOpeningDaysValidity(true);
    const timesInvalid = updateClosingTimeValidity();
    const fields = [
      elements.settingsPharmacyName,
      elements.settingsOpeningTime,
      elements.settingsClosingTime,
      elements.settingsDeliveryAreas
    ];
    fields.forEach((field) => {
      if (field.checkValidity()) field.removeAttribute('aria-invalid');
      else field.setAttribute('aria-invalid', 'true');
    });
    if (daysInvalid) return document.querySelector('input[name="openingDays"]');
    if (timesInvalid) return elements.settingsClosingTime;
    return fields.find((field) => !field.checkValidity());
  }

  function printReceipt(order) {
    elements.receipt.replaceChildren();
    elements.receipt.setAttribute('aria-hidden', 'false');
    const title = make('div', 'print-receipt-title');
    title.append(make('h1', '', 'MISTIKAL Pharmacy'), make('p', '', (order.branch || 'Online store') + ' · Order receipt'));
    const meta = make('div', 'print-receipt-meta');
    [
      ['Order', order.id],
      ['Customer', order.patient_name],
      ['Phone', order.phone],
      ['Date', formatDateTime(order.created_at, { dateStyle: 'long', timeStyle: 'short' })],
      ['Payment', order.payment]
    ].forEach(([label, value]) => {
      const row = make('div', 'print-receipt-row');
      row.append(make('span', '', label), make('strong', '', value));
      meta.append(row);
    });
    const table = itemTable(order);
    const totals = make('div', 'print-receipt-totals');
    [
      ['Subtotal', formatMoney(orderSubtotal(order))],
      ['VAT (15%)', formatMoney(orderTax(order))],
      ['Total', formatMoney(orderTotal(order))]
    ].forEach(([label, amount]) => {
      const row = make('div', 'print-receipt-row');
      row.append(make('span', '', label), make('strong', '', amount));
      totals.append(row);
    });
    elements.receipt.append(title, meta, make('h2', '', 'Items'), table, totals, make('p', '', 'Order receipt generated from the live order record. This is not a proof of payment.'));
    elements.receipt.focus?.();
    window.print();
  }

  function renderAll() {
    updateCounts();
    updateStatusFilter();
    renderOrderList();
    renderOrderDetail();
    renderInventory();
    renderDashboard();
    renderSales();
    renderPatientRecords();
    renderAnalytics();
  }

  document.querySelectorAll('.pharmacy-nav-item[data-view]').forEach((button) => {
    button.addEventListener('click', () => {
      const view = button.dataset.view;
      if (view === 'orders') chooseOrderType(activeType);
      showView(view);
    });
  });

  document.querySelectorAll('.pharmacy-order-tab').forEach((tab) => {
    tab.addEventListener('click', () => chooseOrderType(tab.dataset.orderType));
    tab.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      const tabs = Array.from(document.querySelectorAll('.pharmacy-order-tab'));
      const currentIndex = tabs.indexOf(tab);
      const offset = event.key === 'ArrowRight' ? 1 : -1;
      const target = tabs[(currentIndex + offset + tabs.length) % tabs.length];
      chooseOrderType(target.dataset.orderType, true);
    });
  });

  elements.search.addEventListener('input', renderOrderList);
  elements.statusFilter.addEventListener('change', renderOrderList);
  elements.patientSearch.addEventListener('input', renderPatientRecords);
  elements.analyticsDateRange.addEventListener('change', renderAnalytics);

  const settingsFields = [
    elements.settingsPharmacyName,
    elements.settingsOpeningTime,
    elements.settingsClosingTime,
    elements.settingsDeliveryAreas
  ];
  const openingDayInputs = Array.from(document.querySelectorAll('input[name="openingDays"]'));
  openingDayInputs.forEach((input) => {
    input.addEventListener('change', () => {
      updateOpeningDaysValidity(false);
      updateOperatingStatus();
      elements.settingsFeedback.textContent = '';
    });
  });
  document.querySelectorAll('[data-opening-preset]').forEach((button) => {
    button.addEventListener('click', () => {
      const preset = button.dataset.openingPreset;
      openingDayInputs.forEach((input) => {
        const day = Number(input.value);
        input.checked = preset === 'everyday' ||
          (preset === 'weekdays' && day >= 1 && day <= 5);
      });
      updateOpeningDaysValidity(preset === 'clear');
      updateOperatingStatus();
      elements.settingsFeedback.textContent = '';
    });
  });
  settingsFields.forEach((field) => {
    ['input', 'change'].forEach((eventName) => {
      field.addEventListener(eventName, () => {
        updateClosingTimeValidity();
        if (field === elements.settingsOpeningTime || field === elements.settingsClosingTime) {
          updateOperatingStatus();
        }
        settingsFields.forEach((setting) => {
          if (setting.checkValidity()) setting.removeAttribute('aria-invalid');
          else if (setting.hasAttribute('aria-invalid')) setting.setAttribute('aria-invalid', 'true');
        });
        elements.settingsFeedback.textContent = '';
      });
    });
  });
  elements.settingsForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const invalidField = validateSettings();
    if (invalidField) {
      elements.settingsFeedback.textContent =
        invalidField === openingDayInputs[0] || !elements.settingsTimeError.hidden
          ? ''
          : invalidField.validationMessage || 'Please complete the required settings fields.';
      invalidField.focus();
      return;
    }
    elements.settingsFeedback.textContent = 'Saving settings to Neon...';
    const saved = await saveSiteContent('pharmacy.portal.settings', 'business', 'Pharmacy portal settings', JSON.stringify(collectSettings()));
    elements.settingsFeedback.textContent = saved ? 'Settings saved to Neon.' : 'Settings could not be saved. Please check your connection and try again.';
  });

  elements.onlineToggle.addEventListener('click', async () => {
    isOnline = !isOnline;
    applyOnlineState();
    showToast('Storefront availability is now ' + (isOnline ? 'online' : 'offline') + '.');
    const saved = await saveSiteContent('pharmacy.portal.online', 'business', 'Pharmacy storefront availability', isOnline ? 'online' : 'offline');
    if (!saved) showToast('Availability could not be saved to Neon.');
  });

  document.getElementById('notificationsButton').addEventListener('click', () => {
    const firstPendingPrescription = orders.find((order) => order.type === 'prescription' && order.status === 'pending');
    if (firstPendingPrescription) {
      openOrder(firstPendingPrescription);
    } else {
      showToast(pendingCount() ? pendingCount() + ' order(s) are pending.' : 'There are no pending items.');
    }
  });

  document.getElementById('supportButton').addEventListener('click', () => {
    showToast('Need help? Call +233 594 381 777 or use the Contact page.');
  });

  document.querySelectorAll('[data-quick-action]').forEach((button) => {
    button.addEventListener('click', () => {
      if (button.dataset.quickAction === 'inventory') {
        showView('inventory');
        document.getElementById('inventoryHeading').focus?.();
      } else {
        const pending = orders.find((order) => order.type === 'prescription' && order.status === 'pending');
        if (pending) openOrder(pending);
        else {
          showView('orders');
          chooseOrderType('prescription', true);
        }
      }
    });
  });

  window.addEventListener('afterprint', () => {
    elements.receipt.setAttribute('aria-hidden', 'true');
  });

  updateClock();
  updateOperatingStatus();
  window.setInterval(updateClock, 1000);
  window.setInterval(updateOperatingStatus, 60000);

  function applyOnlineState() {
    elements.onlineToggle.classList.toggle('is-online', isOnline);
    elements.onlineToggle.classList.toggle('is-offline', !isOnline);
    elements.onlineToggle.setAttribute('aria-pressed', String(isOnline));
    elements.onlineLabel.textContent = isOnline ? 'Online' : 'Offline';
  }

  function collectSettings() {
    return {
      name: elements.settingsPharmacyName.value.trim(),
      openingDays: Array.from(document.querySelectorAll('input[name="openingDays"]:checked')).map((input) => Number(input.value)),
      openingTime: elements.settingsOpeningTime.value,
      closingTime: elements.settingsClosingTime.value,
      deliveryAreas: elements.settingsDeliveryAreas.value.trim()
    };
  }

  async function saveSiteContent(key, page, label, value) {
    if (!liveClient) return false;
    const { error } = await liveClient
      .from('site_content')
      .upsert({ key, page, label, value: String(value).slice(0, 4000), updated_at: new Date().toISOString() });
    return !error;
  }

  async function loadPortalSettings() {
    try {
      const [settingsResult, onlineResult] = await Promise.all([
        liveClient.from('site_content').select('key,value').eq('key', 'pharmacy.portal.settings').maybeSingle(),
        liveClient.from('site_content').select('key,value').eq('key', 'pharmacy.portal.online').maybeSingle()
      ]);
      if (settingsResult && !settingsResult.error && settingsResult.data && settingsResult.data.value) {
        const saved = JSON.parse(settingsResult.data.value);
        if (saved && typeof saved === 'object') {
          if (typeof saved.name === 'string' && saved.name) elements.settingsPharmacyName.value = saved.name;
          if (Array.isArray(saved.openingDays)) {
            document.querySelectorAll('input[name="openingDays"]').forEach((input) => {
              input.checked = saved.openingDays.includes(Number(input.value));
            });
          }
          if (typeof saved.openingTime === 'string' && saved.openingTime) elements.settingsOpeningTime.value = saved.openingTime;
          if (typeof saved.closingTime === 'string' && saved.closingTime) elements.settingsClosingTime.value = saved.closingTime;
          if (typeof saved.deliveryAreas === 'string' && saved.deliveryAreas) elements.settingsDeliveryAreas.value = saved.deliveryAreas;
        }
      }
      if (onlineResult && !onlineResult.error && onlineResult.data && onlineResult.data.value) {
        isOnline = onlineResult.data.value !== 'offline';
      }
      applyOnlineState();
      updateOperatingStatus();
    } catch (_) {
      // Keep defaults when saved settings are missing or invalid.
    }
  }

  function mapItems(summary, total) {
    const parts = String(summary || '').split(/,\s*/).map((part) => part.trim()).filter(Boolean);
    if (!parts.length) {
      return [{ id: 'order-items', name: 'Order items', quantity: 1, unit_price: Number(total || 0) }];
    }
    const parsed = parts.map((part, index) => {
      const match = part.match(/^\s*(\d+)\s*x\s*(.+)$/i);
      return {
        id: 'item-' + index,
        name: match ? match[2].trim() : part,
        quantity: match ? Number(match[1]) : 1,
        unit_price: 0
      };
    });
    const totalQuantity = parsed.reduce((sum, item) => sum + Number(item.quantity || 0), 0) || 1;
    const unitPrice = Math.round((Number(total || 0) / totalQuantity) * 100) / 100;
    parsed.forEach((item) => { item.unit_price = unitPrice; });
    return parsed;
  }

  function mapOrder(row) {
    const total = Number(row.total_amount || 0);
    return {
      id: row.order_code || String(row.id || '').slice(0, 8).toUpperCase(),
      dbId: row.id,
      type: row.channel === 'wholesale' ? 'wholesale' : 'retail',
      channel: row.channel || 'pharmacy',
      status: row.status || 'pending',
      patient_name: row.customer_name || 'Customer',
      phone: row.customer_phone || '',
      email: row.customer_email || '',
      total_amount: total,
      created_at: row.created_at,
      payment: (row.payment_status || 'unpaid') + ' \u00B7 ' + (row.channel || 'pharmacy'),
      branch: row.branch || 'Online store',
      notes: row.notes || '',
      note: row.notes || '',
      items: mapItems(row.items_summary, total),
      status_history: { received: row.created_at }
    };
  }

  function mapInventory(row) {
    return {
      id: row.id,
      dbId: row.id,
      business: row.business,
      name: row.name,
      sku: row.category || 'General',
      retail_price: Number(row.price || 0),
      wholesale_price: Number(row.price || 0),
      moq: 1,
      stock: Number(row.stock || 0),
      low_stock_at: 10
    };
  }

  async function loadLiveData() {
    if (!liveClient) return;
    const [ordersResult, productsResult] = await Promise.all([
      liveClient
        .from('business_orders')
        .select('id, order_code, channel, customer_name, customer_phone, customer_email, items_summary, total_amount, currency, status, payment_status, branch, notes, created_at, updated_at')
        .order('created_at', { ascending: false })
        .limit(400),
      liveClient
        .from('business_products')
        .select('id, business, name, category, description, price, stock, is_active, created_at, updated_at')
        .order('name', { ascending: true })
    ]);
    if (ordersResult.error) throw new Error(ordersResult.error.message || 'Orders could not be loaded.');
    if (productsResult.error) throw new Error(productsResult.error.message || 'Inventory could not be loaded.');
    orders = (ordersResult.data || [])
      .filter((row) => row.channel === 'pharmacy' || row.channel === 'wholesale')
      .map(mapOrder);
    inventory = (productsResult.data || [])
      .filter((row) => row.business === 'pharmacy' || row.business === 'wholesale')
      .map(mapInventory);
    if (!orders.some((order) => order.id === selectedOrderId)) selectedOrderId = null;
    renderAll();
  }

  portalGate.whenReady().then(async ({ client, user }) => {
    liveClient = client;
    const source = (user && (user.name || user.email)) ? String(user.name || user.email) : 'Owner';
    const first = source.split(/[\s@._-]+/).filter(Boolean)[0] || 'Owner';
    greetingName = first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
    updateClock();
    try {
      await loadPortalSettings();
      await loadLiveData();
    } catch (error) {
      showToast(error.message || 'Live data could not be loaded.');
      renderAll();
    }
  }).catch(() => {});
})();
