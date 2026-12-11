(function () {
  'use strict';

  const orderTable = document.getElementById('labOrdersTable');
  const notificationButton = document.getElementById('labNotificationsButton');
  const notificationPanel = document.getElementById('labNotifications');
  const toast = document.getElementById('labToast');
  let toastTimer = 0;
  let pendingOrderId = '';

  if (!orderTable || !notificationButton || !notificationPanel || !toast) {
    throw new Error('Diagnostics preview controls are missing.');
  }

  const drawer = document.querySelector('[data-provider-drawer]');
  const drawerToggle = document.querySelector('[data-provider-nav-toggle]');
  const drawerClose = document.querySelector('[data-provider-nav-close]');
  const drawerBackdrop = document.querySelector('[data-provider-nav-backdrop]');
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

  if (mobileViewport.addEventListener) {
    mobileViewport.addEventListener('change', syncDrawerViewport);
  } else {
    mobileViewport.addListener(syncDrawerViewport);
  }
  window.addEventListener('resize', syncDrawerViewport);
  syncDrawerViewport();

  const orderStatuses = ['Pending', 'Collected', 'Processing', 'Dispatched', 'Completed'];
  const statusClasses = {
    Pending: 'is-pending',
    Collected: 'is-collected',
    Processing: 'is-processing',
    Dispatched: 'is-dispatched',
    Completed: 'is-completed',
    'Needs review': 'is-pending',
    'In review': 'is-processing',
    Processed: 'is-completed',
    'Awaiting review': 'is-pending',
    Reviewed: 'is-completed',
    'In progress': 'is-processing',
    Ready: 'is-completed',
    Released: 'is-completed',
    'Review required': 'is-pending',
    Review: 'is-pending',
    Passed: 'is-completed'
  };
  const tableTitles = {
    labOrdersTable: 'Sample order',
    prescriptionsTable: 'Sample prescription',
    resultsTable: 'Sample result',
    patientsTable: 'Sample patient',
    catalogueTable: 'Sample test',
    inventoryTable: 'Sample inventory item',
    qualityTable: 'Sample quality-control run'
  };

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
  }

  function showToast(message) {
    toast.textContent = message;
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toast.hidden = true;
    }, 3200);
  }

  function cellText(row, index) {
    return row.cells[index] ? row.cells[index].textContent.trim() : '';
  }

  function statusPill(row, index) {
    return row.cells[index] && row.cells[index].querySelector('.lab-status');
  }

  function setStatus(row, index, status) {
    const pill = statusPill(row, index);
    if (!pill) return;
    pill.textContent = status;
    pill.className = 'lab-status ' + (statusClasses[status] || 'is-pending');
  }

  function nextOrderStatus(status) {
    const currentIndex = orderStatuses.indexOf(status);
    return currentIndex >= 0 && currentIndex < orderStatuses.length - 1
      ? orderStatuses[currentIndex + 1]
      : '';
  }

  function addActionColumn(table, label) {
    const header = make('th', '', 'Action');
    header.scope = 'col';
    table.tHead.rows[0].append(header);
    Array.from(table.tBodies[0].rows).forEach(function (row) {
      const cell = row.insertCell();
      const button = make('button', 'lab-record-action', label);
      button.type = 'button';
      button.dataset.recordAction = 'select';
      cell.append(button);
    });
  }

  function makeDetailPanel(table) {
    const panel = make('section', 'lab-detail-panel');
    panel.hidden = true;
    panel.tabIndex = -1;
    panel.setAttribute('aria-live', 'polite');
    panel.setAttribute('aria-label', tableTitles[table.id] + ' details');
    table.closest('.lab-screen-card').append(panel);
    return panel;
  }

  function addDetailFields(table, row, panel) {
    const headers = Array.from(table.tHead.rows[0].cells);
    const fields = make('dl', 'lab-detail-grid');
    headers.forEach(function (header, index) {
      if (
        header.textContent.trim().toLowerCase() === 'action' ||
        !row.cells[index] ||
        row.cells[index].querySelector('a, button')
      ) return;
      const wrapper = make('div');
      wrapper.append(
        make('dt', '', header.textContent.trim()),
        make('dd', '', row.cells[index].textContent.trim())
      );
      fields.append(wrapper);
    });
    panel.append(fields);
  }

  function makeAction(panel, label, callback, secondary) {
    const button = make('button', 'lab-detail-action' + (secondary ? ' is-secondary' : ''), label);
    button.type = 'button';
    button.addEventListener('click', callback);
    panel.querySelector('.lab-detail-actions').append(button);
    return button;
  }

  function updateOrderSummary(orderId, status) {
    const dashboardRows = document.querySelectorAll('.lab-orders tbody tr');
    dashboardRows.forEach(function (row) {
      if (!cellText(row, 1).includes(orderId)) return;
      setStatus(row, 5, status);
    });

    document.querySelectorAll('.lab-tracking-card').forEach(function (card) {
      if (card.querySelector('.lab-record-id').textContent.trim() !== orderId) return;
      const cardPill = card.querySelector('.lab-status');
      if (cardPill) {
        cardPill.textContent = status;
        cardPill.className = 'lab-status ' + (statusClasses[status] || 'is-pending');
      }
      const currentIndex = orderStatuses.indexOf(status);
      card.querySelectorAll('.lab-tracking-steps li').forEach(function (step, index) {
        step.classList.toggle('is-done', currentIndex > index);
        step.classList.toggle('is-current', currentIndex === index);
      });
      const action = card.querySelector('[data-track-order]');
      if (action) action.disabled = !nextOrderStatus(status);
    });
    updateNotifications();
    applyTableFilters();
  }

  function openOrder(orderId) {
    if (!orderId) return;
    const search = document.querySelector('[data-table-search="labOrdersTable"]');
    const filter = document.getElementById('labOrderStatusFilter');
    if (search) search.value = '';
    if (filter) filter.value = 'all';
    applyTableFilters();
    const row = Array.from(orderTable.tBodies[0].rows).find(function (candidate) {
      return cellText(candidate, 0) === orderId;
    });
    if (row) showRecord(orderTable, row);
  }

  function showRecord(table, row) {
    table.tBodies[0].querySelectorAll('tr').forEach(function (item) {
      item.classList.toggle('is-selected', item === row);
    });
    const panel = table._labDetailPanel;
    panel.replaceChildren();
    panel.hidden = false;
    const firstValue = cellText(row, 0);
    const secondValue = cellText(row, 1);
    panel.append(make('h3', '', tableTitles[table.id] + ': ' + (firstValue || secondValue)));
    panel.append(make('p', '', 'Sample information only. Actions in this preview are temporary and do not update a laboratory system.'));
    addDetailFields(table, row, panel);
    panel.append(make('div', 'lab-detail-actions'));

    if (table.id === 'labOrdersTable') {
      const current = cellText(row, 5);
      const next = nextOrderStatus(current);
      if (next) {
        makeAction(panel, 'Move to ' + next, function () {
          setStatus(row, 5, next);
          updateOrderSummary(cellText(row, 0), next);
          showRecord(table, row);
          showToast('Sample order moved to ' + next.toLowerCase() + '.');
        });
      } else {
        panel.querySelector('.lab-detail-actions').append(make('span', 'lab-inline-note', 'This sample order is complete.'));
      }
    } else if (table.id === 'prescriptionsTable') {
      const current = cellText(row, 5);
      const next = current === 'Needs review' ? 'In review' : (current === 'In review' ? 'Processed' : '');
      if (next) {
        makeAction(panel, current === 'Needs review' ? 'Start review' : 'Complete review', function () {
          setStatus(row, 5, next);
          showRecord(table, row);
          showToast('Sample prescription marked ' + next.toLowerCase() + '.');
        });
      }
    } else if (table.id === 'resultsTable') {
      const current = cellText(row, 5);
      const next = {
        'Awaiting review': 'Reviewed',
        'In progress': 'Ready',
        Ready: 'Released'
      }[current];
      if (next) {
        makeAction(panel, next === 'Released' ? 'Release sample result' : 'Mark ' + next.toLowerCase(), function () {
          setStatus(row, 5, next);
          showRecord(table, row);
          showToast('Sample result marked ' + next.toLowerCase() + '.');
        });
      }
    } else if (table.id === 'patientsTable') {
      makeAction(panel, 'View related order', function () {
        pendingOrderId = cellText(row, 5);
        window.location.hash = 'lab-orders';
        if (window.location.hash === '#lab-orders') {
          openOrder(pendingOrderId);
          pendingOrderId = '';
        }
      });
    } else if (table.id === 'inventoryTable') {
      makeAction(panel, 'Use 1 unit', function () {
        adjustStock(row, -1);
        showRecord(table, row);
      }, true);
      makeAction(panel, 'Restock +5 units', function () {
        adjustStock(row, 5);
        showRecord(table, row);
      });
    } else if (table.id === 'qualityTable') {
      const reviewStatus = cellText(row, 5);
      if (reviewStatus === 'Review') {
        makeAction(panel, 'Mark as reviewed', function () {
          setStatus(row, 5, 'Reviewed');
          showRecord(table, row);
          showToast('Sample QC run marked as reviewed.');
        });
      }
    } else if (table.id === 'catalogueTable') {
      const isFavorite = row.dataset.favorite === 'true';
      makeAction(panel, isFavorite ? 'Remove favourite' : 'Add to favourites', function () {
        row.dataset.favorite = String(!isFavorite);
        showRecord(table, row);
        showToast(isFavorite ? 'Removed from sample favourites.' : 'Added to sample favourites.');
      }, true);
    }

    if (!panel.querySelector('.lab-detail-actions').children.length) {
      panel.querySelector('.lab-detail-actions').append(make('span', '', 'No sample actions are available for this item.'));
    }
    panel.focus({ preventScroll: true });
  }

  function configureTable(tableId, actionLabel) {
    const table = document.getElementById(tableId);
    if (!table || !table.tBodies[0] || !table.tBodies[0].rows.length) return null;
    table._labDetailPanel = makeDetailPanel(table);
    if (actionLabel) addActionColumn(table, actionLabel);
    table.addEventListener('click', function (event) {
      const link = event.target.closest('a');
      const action = event.target.closest('[data-record-action="select"]');
      if (!link && !action) return;
      const row = event.target.closest('tr');
      if (!row) return;
      event.preventDefault();
      showRecord(table, row);
    });
    return table;
  }

  function applyTableFilters() {
    const search = document.querySelector('[data-table-search="labOrdersTable"]');
    const filter = document.getElementById('labOrderStatusFilter');
    const empty = orderTable.closest('.lab-screen-card').querySelector('.lab-table-empty');
    if (!search || !filter || !empty) return;
    const query = search.value.trim().toLowerCase();
    let visible = 0;
    Array.from(orderTable.tBodies[0].rows).forEach(function (row) {
      const matchesSearch = row.textContent.toLowerCase().includes(query);
      const matchesStatus = filter.value === 'all' || cellText(row, 5) === filter.value;
      row.hidden = !(matchesSearch && matchesStatus);
      if (!row.hidden) visible += 1;
    });
    empty.hidden = visible > 0;
  }

  function addOrderStatusFilter() {
    const search = document.querySelector('[data-table-search="labOrdersTable"]');
    if (!search) return;
    const controls = make('div', 'lab-table-controls');
    const searchLabel = search.closest('.lab-search');
    searchLabel.parentNode.insertBefore(controls, searchLabel);
    controls.append(searchLabel);
    const label = make('label', 'lab-filter-label', 'Filter by status');
    const select = make('select');
    select.id = 'labOrderStatusFilter';
    select.setAttribute('aria-label', 'Filter sample orders by status');
    const allOption = make('option', '', 'All statuses');
    allOption.value = 'all';
    select.append(allOption);
    const statuses = Array.from(new Set(Array.from(orderTable.tBodies[0].rows).map(function (row) {
      return cellText(row, 5);
    })));
    statuses.forEach(function (status) {
      const option = make('option', '', status);
      option.value = status;
      select.append(option);
    });
    label.append(select);
    controls.append(label);
    select.addEventListener('change', applyTableFilters);
    search.addEventListener('input', applyTableFilters);
  }

  function adjustStock(row, change) {
    const stockCell = row.cells[3];
    const reorderPoint = Number(cellText(row, 4).match(/\d+/)?.[0] || 0);
    const match = stockCell.textContent.match(/^(\d+)\s*(.*)$/);
    const current = match ? Number(match[1]) : 0;
    const unit = match ? match[2] : '';
    const updated = current + change;
    if (updated < 0) {
      showToast('Stock cannot go below zero in the sample preview.');
      return;
    }
    stockCell.textContent = updated + (unit ? ' ' + unit : '');
    const status = row.cells[6].querySelector('.lab-status');
    if (status) {
      const isLow = updated <= reorderPoint;
      const isExpiring = row.dataset.expiringSoon === 'true';
      status.textContent = isLow && isExpiring
        ? 'Low stock · Expiring soon'
        : (isLow ? 'Low stock' : (isExpiring ? 'Expiring soon' : 'In stock'));
      status.className = 'lab-status ' + (isLow || isExpiring ? 'is-pending' : 'is-completed');
    }
    showToast('Sample inventory updated. It resets on refresh.');
  }

  function updateNotifications() {
    const pending = Array.from(orderTable.tBodies[0].rows).filter(function (row) {
      return cellText(row, 5) === 'Pending';
    });
    const count = document.getElementById('labNotificationCount');
    const message = document.getElementById('labNotificationMessage');
    const sidebarCount = document.getElementById('labPendingCount');
    count.textContent = String(pending.length);
    count.hidden = pending.length === 0;
    sidebarCount.textContent = String(pending.length);
    sidebarCount.hidden = pending.length === 0;
    notificationButton.setAttribute(
      'aria-label',
      pending.length ? 'View ' + pending.length + ' pending sample order(s)' : 'No pending sample orders'
    );
    message.textContent = pending.length
      ? pending.length + ' sample order' + (pending.length === 1 ? ' is' : 's are') + ' awaiting action.'
      : 'There are no pending sample orders.';
  }

  function installInventoryState() {
    const table = document.getElementById('inventoryTable');
    if (!table) return;
    Array.from(table.tBodies[0].rows).forEach(function (row) {
      const pill = statusPill(row, 6);
      row.dataset.expiringSoon = String(Boolean(pill && pill.textContent.toLowerCase().includes('expiring')));
    });
  }

  function installTrackingActions() {
    document.querySelectorAll('.lab-tracking-card').forEach(function (card) {
      const id = card.querySelector('.lab-record-id').textContent.trim();
      const button = make('button', 'lab-detail-action', 'Advance sample');
      button.type = 'button';
      button.dataset.trackOrder = id;
      card.append(button);
      button.addEventListener('click', function () {
        const row = Array.from(orderTable.tBodies[0].rows).find(function (candidate) {
          return cellText(candidate, 0) === id;
        });
        if (!row) return;
        const next = nextOrderStatus(cellText(row, 5));
        if (!next) {
          button.disabled = true;
          return;
        }

        setStatus(row, 5, next);
        updateOrderSummary(id, next);
        showToast('Sample ' + id + ' advanced to ' + next.toLowerCase() + '.');
      });
    });
  }

  function installDashboardOrderActions() {
    document.querySelectorAll('.lab-orders .lab-view-button').forEach(function (link) {
      link.addEventListener('click', function (event) {
        const row = link.closest('tr');
        pendingOrderId = row && row.cells[1].firstChild
          ? row.cells[1].firstChild.textContent.trim()
          : '';
        if (!pendingOrderId) return;
        event.preventDefault();
        const orderId = pendingOrderId;
        window.location.hash = 'lab-orders';
        window.setTimeout(function () {
          if (pendingOrderId === orderId && window.location.hash === '#lab-orders') {
            openOrder(orderId);
            pendingOrderId = '';
          }
        }, 0);
      });
    });
  }

  function installSettings() {
    const feedback = document.getElementById('labSettingsFeedback');
    const openingTime = document.getElementById('labOpeningTime');
    const closingTime = document.getElementById('labClosingTime');
    const hoursError = document.getElementById('labHoursError');
    const serviceAreas = document.getElementById('labServiceAreas');
    const areasError = document.getElementById('labAreasError');
    [openingTime, closingTime, serviceAreas].forEach(function (field) {
      field.addEventListener('input', function () {
        feedback.textContent = 'Unsaved sample preference changes. Nothing is saved.';
      });
    });
    document.querySelectorAll('.lab-toggle').forEach(function (button) {
      button.addEventListener('click', function () {
        const enabled = button.getAttribute('aria-pressed') !== 'true';
        button.setAttribute('aria-pressed', String(enabled));
        button.textContent = enabled ? 'On' : 'Off';
        if (feedback) feedback.textContent = 'Unsaved sample preference changes. Nothing is saved.';
      });
    });
    const save = document.getElementById('labSaveSettings');
    if (save && feedback) {
      save.addEventListener('click', function () {
        const validHours = openingTime.value && closingTime.value && closingTime.value > openingTime.value;
        const validAreas = serviceAreas.value.trim().length > 0;
        openingTime.setAttribute('aria-invalid', String(!openingTime.value));
        closingTime.setAttribute('aria-invalid', String(!closingTime.value || (openingTime.value && closingTime.value <= openingTime.value)));
        hoursError.hidden = validHours;
        serviceAreas.setAttribute('aria-invalid', String(!validAreas));
        areasError.hidden = validAreas;
        if (!validHours) {
          feedback.textContent = openingTime.value
            ? 'Closing time must be later than opening time.'
            : 'Choose an opening time and a later closing time.';
          (openingTime.value ? closingTime : openingTime).focus();
          return;
        }
        if (!validAreas) {
          feedback.textContent = 'Enter at least one service area.';
          serviceAreas.focus();
          return;
        }
        feedback.textContent = 'Preview only: settings were not saved and will reset on refresh.';
        showToast('Settings preview updated. Nothing was saved.');
      });
    }
  }

  function installReportRange() {
    const select = document.getElementById('labReportRange');
    const report = document.querySelector('.lab-page[data-page="reports"]');
    const chart = report && report.querySelector('.lab-chart');
    if (!select || !report || !chart) return;
    const weeklyValues = Array.from(chart.children).map(function (column) {
      return {
        label: column.querySelector('small').textContent,
        value: Number(column.querySelector('b').textContent)
      };
    });
    const stats = report.querySelectorAll('.lab-page-stat');

    function render() {
      const today = select.value === 'today';
      const values = today ? [{ label: 'Today', value: 48 }] : weeklyValues;
      const summary = today
        ? ['48', '42', '1.8 hrs', '96%']
        : ['286', '254', '1.8 hrs', '96%'];
      const labels = today
        ? ['Orders today', 'Tests completed today', 'Avg. turnaround', 'On-time completion']
        : ['Orders this week', 'Tests completed', 'Avg. turnaround', 'On-time completion'];
      stats.forEach(function (stat, index) {
        stat.querySelector('span').textContent = labels[index];
        stat.querySelector('strong').textContent = summary[index];
      });
      chart.replaceChildren();
      const max = Math.max.apply(null, values.map(function (item) { return item.value; }));
      values.forEach(function (item) {
        const column = make('div');
        const bar = make('span');
        bar.style.height = Math.round(item.value / max * 90) + '%';
        const day = make('small', '', item.label);
        const value = make('b', '', item.value);
        column.append(bar, day, value);
        chart.append(column);
      });
      chart.setAttribute(
        'aria-label',
        (today ? 'Sample orders today: ' : 'Sample orders by weekday: ') +
          values.map(function (item) { return item.label + ' ' + item.value; }).join(', ')
      );
    }

    select.addEventListener('change', render);
  }

  const interactiveTables = [
    configureTable('labOrdersTable'),
    configureTable('prescriptionsTable'),
    configureTable('resultsTable'),
    configureTable('patientsTable'),
    configureTable('catalogueTable', 'Details'),
    configureTable('inventoryTable', 'Adjust'),
    configureTable('qualityTable', 'Review')
  ].filter(Boolean);

  addOrderStatusFilter();
  installInventoryState();
  installTrackingActions();
  installDashboardOrderActions();
  installSettings();
  installReportRange();
  updateNotifications();

  const onlineToggle = document.getElementById('labOnlineToggle');
  onlineToggle.addEventListener('click', function () {
    const online = onlineToggle.getAttribute('aria-pressed') !== 'true';
    onlineToggle.setAttribute('aria-pressed', String(online));
    onlineToggle.classList.toggle('is-offline', !online);
    onlineToggle.querySelector('span').textContent = online ? 'Online' : 'Offline';
    showToast('Preview availability is now ' + (online ? 'online' : 'offline') + '.');
  });

  notificationButton.addEventListener('click', function () {
    const isOpen = !notificationPanel.hidden;
    notificationPanel.hidden = isOpen;
    notificationButton.setAttribute('aria-expanded', String(!isOpen));
  });

  document.addEventListener('click', function (event) {
    if (!event.target.closest('.lab-notification-wrap')) {
      notificationPanel.hidden = true;
      notificationButton.setAttribute('aria-expanded', 'false');
    }
  });

  document.getElementById('labReviewPending').addEventListener('click', function () {
    const filter = document.getElementById('labOrderStatusFilter');
    if (filter) {
      filter.value = 'Pending';
      applyTableFilters();
    }
    notificationPanel.hidden = true;
    notificationButton.setAttribute('aria-expanded', 'false');
    window.location.hash = 'lab-orders';
  });

  window.addEventListener('hashchange', function () {
    if (window.location.hash !== '#lab-orders' || !pendingOrderId) return;
    openOrder(pendingOrderId);
    pendingOrderId = '';
  });

  interactiveTables.forEach(function (table) {
    table._labDetailPanel.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        table._labDetailPanel.hidden = true;
      }
    });
  });
}());
