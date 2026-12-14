(function () {
  'use strict';

  const dateElement = document.getElementById('retailDate');
  const timeElement = document.getElementById('retailTime');
  const toast = document.getElementById('retailToast');
  const viewContent = document.getElementById('retailViewContent');
  let toastTimer = 0;

  function showToast(message) {
    toast.textContent = message;
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { toast.hidden = true; }, 2600);
  }

  function updateClock() {
    const now = new Date();
    dateElement.textContent = new Intl.DateTimeFormat('en-GH', {
      weekday: 'short', month: 'short', day: '2-digit', year: 'numeric'
    }).format(now);
    timeElement.textContent = new Intl.DateTimeFormat('en-GH', {
      hour: '2-digit', minute: '2-digit', hour12: true
    }).format(now);
  }

  updateClock();
  window.setInterval(updateClock, 1000);

  const definitions = {
    pos: {
      title: 'Point of Sale',
      kicker: 'In-store sales',
      action: 'New sale',
      icon: 'fa-cash-register',
      columns: ['Products', 'Current sale'],
      description: 'A connected product and payments source is required before sales can be recorded.'
    },
    store: {
      title: 'Online Store',
      kicker: 'Digital storefront',
      action: 'Open store settings',
      icon: 'fa-cart-shopping',
      columns: ['Store status', 'Recent store activity'],
      description: 'Manage storefront availability and incoming online orders when live store data is connected.'
    },
    products: {
      title: 'Product Management',
      kicker: 'Catalogue',
      action: 'Add product',
      icon: 'fa-box-open',
      columns: ['Product catalogue', 'Category summary'],
      description: 'Product records, images, categories and pricing will appear here when the catalogue is connected.'
    },
    inventory: {
      title: 'Inventory & Stock',
      kicker: 'Stock control',
      action: 'Add stock record',
      icon: 'fa-boxes-stacked',
      columns: ['Stock overview', 'Low stock alerts', 'Stock movement'],
      description: 'Inventory levels and stock movements are not available until a live inventory source is connected.'
    },
    orders: {
      title: 'Order Management',
      kicker: 'Retail transactions',
      action: 'Create order',
      icon: 'fa-bag-shopping',
      columns: ['All orders', 'Order status summary'],
      description: 'In-store and online order records will appear here from the connected order system.'
    },
    customers: {
      title: 'Customer Management',
      kicker: 'Customer records',
      action: 'Add customer',
      icon: 'fa-users',
      columns: ['Customer directory', 'Customer activity'],
      description: 'Customer profiles and purchase history are not available until customer data is connected.'
    },
    suppliers: {
      title: 'Supplier Management',
      kicker: 'Purchasing',
      action: 'Add supplier',
      icon: 'fa-truck-field',
      columns: ['Supplier directory', 'Purchase orders'],
      description: 'Supplier records and purchase orders require a connected purchasing source.'
    },
    staff: {
      title: 'Staff Management',
      kicker: 'Team',
      action: 'Add staff member',
      icon: 'fa-user-gear',
      columns: ['Staff directory', 'Roles & access'],
      description: 'Staff accounts and role assignments are not available until account management is connected.'
    },
    branches: {
      title: 'Branch Management',
      kicker: 'Locations',
      action: 'Add branch',
      icon: 'fa-store',
      columns: ['Branch list', 'Branch settings'],
      description: 'Configured retail locations will appear here when branch data is connected.'
    },
    finance: {
      title: 'Finance & Payments',
      kicker: 'Financial operations',
      action: 'Add transaction',
      icon: 'fa-file-invoice-dollar',
      columns: ['Transactions', 'Payment methods', 'Reconciliation'],
      description: 'Payment and transaction records require a connected finance or payment provider.'
    },
    reports: {
      title: 'Reports & Analytics',
      kicker: 'Performance',
      action: 'Export report',
      icon: 'fa-chart-pie',
      columns: ['Sales report', 'Inventory report', 'Customer report'],
      description: 'Reports will be generated from connected sales, inventory and customer data.'
    },
    promotions: {
      title: 'Promotions & Loyalty',
      kicker: 'Customer offers',
      action: 'Create promotion',
      icon: 'fa-gift',
      columns: ['Active promotions', 'Loyalty programme'],
      description: 'Promotion and loyalty configuration is not available until its data source is connected.'
    },
    settings: {
      title: 'Settings',
      kicker: 'Retail configuration',
      action: 'Save changes',
      icon: 'fa-gear',
      columns: ['General', 'Operations'],
      description: 'Preview the retail configuration fields. Values are not saved until the backend is connected.'
    }
  };

  function dashboardTemplate() {
    return `
      <header class="retail-page-heading">
        <div><p>Retail management</p><h1>Dashboard</h1></div>
        <button class="retail-primary-button" type="button" data-toast="Point of sale requires a connected data source"><i class="fa-solid fa-plus"></i> New sale</button>
      </header>
      <section class="retail-stat-grid" aria-label="Retail summary">
        <article class="retail-stat-card"><span class="retail-stat-icon"><i class="fa-solid fa-sack-dollar"></i></span><div><p>Total sales</p><strong>—</strong><small>Not available</small></div></article>
        <article class="retail-stat-card"><span class="retail-stat-icon"><i class="fa-solid fa-bag-shopping"></i></span><div><p>Total orders</p><strong>—</strong><small>Not available</small></div></article>
        <article class="retail-stat-card"><span class="retail-stat-icon"><i class="fa-solid fa-box-open"></i></span><div><p>Products</p><strong>—</strong><small>Not available</small></div></article>
        <article class="retail-stat-card"><span class="retail-stat-icon"><i class="fa-solid fa-users"></i></span><div><p>Customers</p><strong>—</strong><small>Not available</small></div></article>
      </section>
      <section class="retail-dashboard-grid">
        <article class="retail-panel retail-sales-panel">
          <header class="retail-panel-heading"><div><p>Performance</p><h2>Sales overview</h2></div><div class="retail-period-tabs"><button type="button" class="is-active">7 days</button><button type="button">30 days</button><button type="button">3 months</button><button type="button">1 year</button></div></header>
          <div class="retail-chart-empty"><i class="fa-solid fa-chart-line"></i><strong>Sales chart</strong><span>Connect the sales data source to display results.</span></div>
        </article>
        <article class="retail-panel retail-pos-panel">
          <header class="retail-panel-heading"><div><p>In-store sales</p><h2>Point of sale</h2></div><span class="retail-status"><i></i> Not connected</span></header>
          <div class="retail-pos-layout">
            <div class="retail-pos-products"><label class="retail-search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" placeholder="Search or scan product" disabled></label><div class="retail-empty-products">No products available</div></div>
            <aside class="retail-pos-cart"><h3>Current sale</h3><div class="retail-cart-empty"><i class="fa-solid fa-cart-shopping"></i><span>No items added</span></div><dl><div><dt>Subtotal</dt><dd>—</dd></div><div><dt>Discount</dt><dd>—</dd></div><div class="retail-cart-total"><dt>Total</dt><dd>—</dd></div></dl><button type="button" class="retail-secondary-button" disabled>Complete sale</button></aside>
          </div>
        </article>
        <article class="retail-panel retail-recent-orders"><header class="retail-panel-heading"><div><p>Transactions</p><h2>Recent orders</h2></div><button type="button" class="retail-text-button" data-view-target="orders">View all</button></header><div class="retail-table-empty"><i class="fa-solid fa-bag-shopping"></i><span>No recent orders</span></div></article>
        <article class="retail-panel retail-inventory"><header class="retail-panel-heading"><div><p>Stock</p><h2>Inventory alerts</h2></div><button type="button" class="retail-text-button" data-view-target="inventory">View all</button></header><div class="retail-table-empty"><i class="fa-solid fa-boxes-stacked"></i><span>No inventory alerts</span></div></article>
        <article class="retail-panel retail-customers"><header class="retail-panel-heading"><div><p>Relationships</p><h2>Recent customers</h2></div><button type="button" class="retail-text-button" data-view-target="customers">View all</button></header><div class="retail-table-empty"><i class="fa-solid fa-user-group"></i><span>No customer activity</span></div></article>
        <article class="retail-panel retail-quick-actions"><header class="retail-panel-heading"><div><p>Shortcuts</p><h2>Quick actions</h2></div></header><div class="retail-action-grid"><button type="button" data-view-target="products"><i class="fa-solid fa-box-open"></i><span>Add product</span></button><button type="button" data-view-target="reports"><i class="fa-solid fa-chart-column"></i><span>View reports</span></button><button type="button" data-view-target="customers"><i class="fa-solid fa-users"></i><span>Manage customers</span></button><button type="button" data-view-target="inventory"><i class="fa-solid fa-boxes-stacked"></i><span>Restock inventory</span></button></div></article>
      </section>`;
  }

  function posTemplate(definition) {
    return `
      <header class="retail-page-heading"><div><p>${definition.kicker}</p><h1>${definition.title}</h1></div><button class="retail-primary-button" type="button" data-toast="Point of sale requires a connected data source"><i class="fa-solid fa-plus"></i> ${definition.action}</button></header>
      <section class="retail-panel"><header class="retail-panel-heading"><div><p>In-store sales</p><h2>Current register</h2></div><span class="retail-status"><i></i> Not connected</span></header>
        <div class="retail-pos-layout"><div class="retail-pos-products"><label class="retail-search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" placeholder="Search or scan product" disabled></label><div class="retail-empty-products">No products available</div></div><aside class="retail-pos-cart"><h3>Current sale</h3><div class="retail-cart-empty"><i class="fa-solid fa-cart-shopping"></i><span>No items added</span></div><dl><div><dt>Subtotal</dt><dd>—</dd></div><div><dt>Discount</dt><dd>—</dd></div><div class="retail-cart-total"><dt>Total</dt><dd>—</dd></div></dl><button type="button" class="retail-secondary-button" disabled>Complete sale</button></aside></div>
      </section>`;
  }

  function settingsTemplate(definition) {
    return `
      <header class="retail-page-heading"><div><p>${definition.kicker}</p><h1>${definition.title}</h1></div></header>
      <section class="retail-panel"><header class="retail-panel-heading"><div><p>Retail configuration</p><h2>Store preferences</h2></div></header>
        <form class="retail-settings-form"><label>Business name<input type="text" value="MISTIKAL Retail" disabled></label><label>Default branch<select disabled><option>Select branch</option></select></label><label>Currency<input type="text" value="GHS" disabled></label><label>Tax configuration<input type="text" placeholder="Not configured" disabled></label><div class="retail-settings-actions"><button class="retail-primary-button" type="button" data-toast="Settings require a connected backend">${definition.action}</button></div></form>
      </section>`;
  }

  function genericTemplate(key, definition) {
    const cards = definition.columns.map(function (title, index) {
      return `<article class="retail-management-card ${index === 0 ? 'retail-management-card-wide' : ''}"><header class="retail-panel-heading"><div><p>${definition.kicker}</p><h2>${title}</h2></div></header><div class="retail-table-empty"><i class="fa-solid ${definition.icon}"></i><span>No ${title.toLowerCase()} available</span></div></article>`;
    }).join('');

    return `
      <header class="retail-page-heading"><div><p>${definition.kicker}</p><h1>${definition.title}</h1></div><button class="retail-primary-button" type="button" data-toast="${definition.action + ' requires a connected backend'}"><i class="fa-solid fa-plus"></i> ${definition.action}</button></header>
      <div class="retail-page-toolbar"><label class="retail-search-field"><i class="fa-solid fa-magnifying-glass"></i><input type="search" placeholder="Search ${definition.title.toLowerCase()}" aria-label="Search ${definition.title.toLowerCase()}"></label><button type="button" class="retail-filter-button"><i class="fa-solid fa-sliders"></i> Filters</button></div>
      <p class="retail-description">${definition.description}</p>
      <section class="retail-management-grid">${cards}</section>`;
  }

  function bindDynamicControls() {
    document.querySelectorAll('.retail-period-tabs button').forEach(function (button) {
      button.addEventListener('click', function () {
        button.parentElement.querySelectorAll('button').forEach(function (item) { item.classList.remove('is-active'); });
        button.classList.add('is-active');
      });
    });
    document.querySelectorAll('[data-toast]').forEach(function (button) {
      button.addEventListener('click', function () { showToast(button.dataset.toast); });
    });
    document.querySelectorAll('[data-view-target]').forEach(function (button) {
      button.addEventListener('click', function () { activateView(button.dataset.viewTarget); });
    });
  }

  function activateView(key) {
    if (!key) {
      showToast('This retail section is unavailable.');
      return;
    }

    document.querySelectorAll('.retail-nav-item').forEach(function (item) {
      item.classList.toggle('is-active', item.dataset.view === key);
    });

    if (key === 'dashboard') {
      viewContent.innerHTML = dashboardTemplate();
    } else {
      const definition = definitions[key];
      if (!definition) {
        showToast('This retail section is not available yet.');
        return;
      }
      if (key === 'pos') viewContent.innerHTML = posTemplate(definition);
      else if (key === 'settings') viewContent.innerHTML = settingsTemplate(definition);
      else viewContent.innerHTML = genericTemplate(key, definition);
    }
    bindDynamicControls();
  }

  document.querySelectorAll('.retail-nav-item').forEach(function (button) {
    button.addEventListener('click', function () { activateView(button.dataset.view); });
  });
  bindDynamicControls();
})();
