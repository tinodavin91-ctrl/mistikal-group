import portalGate from '../portal-access.mjs?v=20261219d';

(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const viewEl = $('retailViewContent');
  const toast = $('retailToast');
  const dateElement = $('retailDate');
  const timeElement = $('retailTime');

  const ORDER_STATUSES = ['pending', 'processing', 'ready', 'dispatched', 'completed', 'cancelled'];
  const PAYMENT_STATUSES = ['unpaid', 'paid', 'refunded'];

  const state = {
    client: null,
    user: null,
    activeView: 'dashboard',
    period: '7',
    products: [],
    orders: [],
    profiles: [],
    content: [],
    settings: { businessName: 'MISTIKAL Retail', supportPhone: '+233 594 381 777', storeNotice: '' },
    orderFilter: { search: '', status: 'all' },
  };

  let toastTimer = 0;

  function showToast(message) {
    toast.textContent = message;
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { toast.hidden = true; }, 3200);
  }

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[character]));
  }

  function money(value) {
    return 'GHS ' + Number(value || 0).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function formatDate(value, withTime = true) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('en-GH', withTime
      ? { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }
      : { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
  }

  function humanize(value) {
    const text = String(value || '').replace(/[_-]+/g, ' ').trim();
    return text ? text.replace(/\b\w/g, (c) => c.toUpperCase()) : '';
  }

  function updateClock() {
    if (!dateElement || !timeElement) return;
    const now = new Date();
    dateElement.textContent = new Intl.DateTimeFormat('en-GH', {
      weekday: 'short', month: 'short', day: '2-digit', year: 'numeric',
    }).format(now);
    timeElement.textContent = new Intl.DateTimeFormat('en-GH', {
      hour: '2-digit', minute: '2-digit', hour12: true,
    }).format(now);
  }

  function updateNav() {
    document.querySelectorAll('.retail-nav-item').forEach((item) => {
      item.classList.toggle('is-active', item.dataset.view === state.activeView);
    });
  }

  function badge(value) {
    const slug = String(value || 'unknown').toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
    return `<span class="retail-live-badge is-${esc(slug)}">${esc(humanize(value) || 'Unknown')}</span>`;
  }

  function getOrderCustomers() {
    const map = new Map();
    state.orders.forEach((order) => {
      const key = (order.customer_phone || order.customer_email || order.customer_name || '').trim().toLowerCase();
      if (!key) return;
      if (!map.has(key)) {
        map.set(key, {
          name: order.customer_name || 'Customer',
          phone: order.customer_phone || '',
          email: order.customer_email || '',
          orders: [],
          total: 0,
          last: order.created_at,
        });
      }
      const entry = map.get(key);
      entry.orders.push(order);
      entry.total += Number(order.total_amount || 0);
      if (new Date(order.created_at) > new Date(entry.last)) entry.last = order.created_at;
      if (!entry.phone && order.customer_phone) entry.phone = order.customer_phone;
      if (!entry.email && order.customer_email) entry.email = order.customer_email;
    });
    return Array.from(map.values()).sort((a, b) => new Date(b.last) - new Date(a.last));
  }

  function activeProducts() {
    return state.products.filter((product) => product.is_active);
  }

  function salesChart(days) {
    const now = new Date();
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (days - 1));

    const buckets = new Map();
    for (let i = 0; i < days; i += 1) {
      const day = new Date(start);
      day.setDate(start.getDate() + i);
      const key = [day.getFullYear(), day.getMonth(), day.getDate()].join('-');
      buckets.set(key, { date: day, total: 0, count: 0 });
    }
    state.orders.forEach((order) => {
      if (order.status === 'cancelled') return;
      const date = new Date(order.created_at);
      if (Number.isNaN(date.getTime()) || date < start) return;
      const key = [date.getFullYear(), date.getMonth(), date.getDate()].join('-');
      if (!buckets.has(key)) return;
      const bucket = buckets.get(key);
      bucket.total += Number(order.total_amount || 0);
      bucket.count += 1;
    });
    const values = Array.from(buckets.values());
    const max = Math.max(...values.map((bucket) => bucket.total), 0);
    if (!values.some((bucket) => bucket.count > 0)) {
      return `<div class="retail-chart-empty"><i class="fa-solid fa-chart-line" aria-hidden="true"></i><strong>No retail orders in this period</strong><span>Orders will appear here when they are created on the storefront.</span></div>`;
    }
    return `<div class="retail-live-chart" role="img" aria-label="Sales chart for the selected period">${values.map((bucket) => {
      const height = max > 0 ? Math.max(3, Math.round((bucket.total / max) * 100)) : 0;
      const label = new Intl.DateTimeFormat('en-GH', { day: '2-digit', month: 'short' }).format(bucket.date);
      return `<div class="retail-live-bar" title="${esc(label)}: ${esc(money(bucket.total))} · ${bucket.count} order(s)">
        <strong>${bucket.total > 0 ? esc(money(bucket.total).replace('GHS ', '')) : ''}</strong>
        <span class="retail-live-bar-track"><span class="retail-live-bar-fill" style="height:${height}%"></span></span>
        <span>${esc(label)}</span>
      </div>`;
    }).join('')}</div>`;
  }

  function renderDashboard() {
    const active = activeProducts();
    const customers = getOrderCustomers();
    const completed = state.orders.filter((order) => order.status === 'completed');
    const completedTotal = completed.reduce((sum, order) => sum + Number(order.total_amount || 0), 0);
    const lowStock = state.products.filter((product) => Number(product.stock) <= 10);
    const recent = state.orders.slice(0, 5);

    const recentHtml = recent.length
      ? `<div class="retail-live-list">${recent.map((order) => `
          <div class="retail-live-row">
            <div><strong>${esc(order.order_code || 'Order')}</strong><small>${esc(order.customer_name || 'Customer')} · ${esc(formatDate(order.created_at))}</small></div>
            <div class="retail-live-row-side">${badge(order.status)}<small>${esc(money(order.total_amount))}</small></div>
          </div>`).join('')}</div>`
      : `<div class="retail-table-empty"><i class="fa-solid fa-bag-shopping" aria-hidden="true"></i><span>No retail orders yet</span></div>`;

    const lowStockHtml = lowStock.length
      ? `<div class="retail-live-list">${lowStock.slice(0, 5).map((product) => `
          <div class="retail-live-row">
            <div><strong>${esc(product.name)}</strong><small>${esc(product.category || 'General')}</small></div>
            <div class="retail-live-row-side">${badge(Number(product.stock) <= 0 ? 'out' : 'low')}<small>${Number(product.stock || 0)} in stock</small></div>
          </div>`).join('')}</div>`
      : `<div class="retail-table-empty"><i class="fa-solid fa-boxes-stacked" aria-hidden="true"></i><span>No inventory alerts</span></div>`;

    const customerHtml = customers.length
      ? `<div class="retail-live-list">${customers.slice(0, 4).map((customer) => `
          <div class="retail-live-row">
            <div><strong>${esc(customer.name)}</strong><small>${esc(customer.phone || customer.email || 'No contact')}</small></div>
            <div class="retail-live-row-side"><strong>${esc(money(customer.total))}</strong><small>${customer.orders.length} order(s)</small></div>
          </div>`).join('')}</div>`
      : `<div class="retail-table-empty"><i class="fa-solid fa-user-group" aria-hidden="true"></i><span>No customer activity</span></div>`;

    const productRows = active.length
      ? `<div class="retail-live-list">${active.slice(0, 5).map((product) => `
          <div class="retail-live-row">
            <div><strong>${esc(product.name)}</strong><small>${esc(product.category || 'General')}</small></div>
            <div class="retail-live-row-side"><strong>${esc(money(product.price))}</strong><small>${Number(product.stock || 0)} in stock</small></div>
          </div>`).join('')}</div>`
      : `<div class="retail-empty-products">No active retail products</div>`;

    viewEl.innerHTML = `
      <header class="retail-page-heading">
        <div><p>Retail management</p><h1>Dashboard</h1></div>
        <button class="retail-primary-button" type="button" data-view-target="orders"><i class="fa-solid fa-bag-shopping"></i> Open orders</button>
      </header>
      <section class="retail-stat-grid" aria-label="Retail summary">
        <article class="retail-stat-card"><span class="retail-stat-icon"><i class="fa-solid fa-sack-dollar"></i></span><div><p>Total sales</p><strong>${esc(money(completedTotal))}</strong><small>${completed.length} completed order(s)</small></div></article>
        <article class="retail-stat-card"><span class="retail-stat-icon"><i class="fa-solid fa-bag-shopping"></i></span><div><p>Total orders</p><strong>${state.orders.length}</strong><small>${state.orders.filter((o) => o.status === 'pending').length} pending</small></div></article>
        <article class="retail-stat-card"><span class="retail-stat-icon"><i class="fa-solid fa-box-open"></i></span><div><p>Products</p><strong>${state.products.length}</strong><small>${active.length} active on storefront</small></div></article>
        <article class="retail-stat-card"><span class="retail-stat-icon"><i class="fa-solid fa-users"></i></span><div><p>Customers</p><strong>${customers.length}</strong><small>${state.profiles.length} registered account(s)</small></div></article>
      </section>
      <section class="retail-dashboard-grid">
        <article class="retail-panel retail-sales-panel">
          <header class="retail-panel-heading">
            <div><p>Performance</p><h2>Sales overview</h2></div>
            <div class="retail-period-tabs" aria-label="Chart period">
              ${[['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', '1 year']].map(([value, label]) => `<button type="button" data-period="${value}" class="${state.period === value ? 'is-active' : ''}">${label}</button>`).join('')}
            </div>
          </header>
          ${salesChart(Number(state.period))}
        </article>
        <article class="retail-panel retail-pos-panel">
          <header class="retail-panel-heading">
            <div><p>Live catalogue</p><h2>Active retail products</h2></div>
            <span class="retail-status"><i style="background:#16a34a"></i> Neon connected</span>
          </header>
          <div class="retail-pos-layout">
            <div class="retail-pos-products">${productRows}</div>
            <aside class="retail-pos-cart">
              <h3>Catalogue summary</h3>
              <p class="retail-description">Products marked active are live on the public retail storefront.</p>
              <dl>
                <div><dt>Active products</dt><dd>${active.length}</dd></div>
                <div><dt>Out of stock</dt><dd>${state.products.filter((p) => Number(p.stock) <= 0).length}</dd></div>
                <div class="retail-cart-total"><dt>Low stock alerts</dt><dd>${lowStock.length}</dd></div>
              </dl>
              <button type="button" class="retail-primary-button" style="width:100%" data-view-target="products">Manage products</button>
            </aside>
          </div>
        </article>
        <article class="retail-panel retail-recent-orders">
          <header class="retail-panel-heading"><div><p>Transactions</p><h2>Recent orders</h2></div><button type="button" class="retail-text-button" data-view-target="orders">View all</button></header>
          ${recentHtml}
        </article>
        <article class="retail-panel retail-inventory">
          <header class="retail-panel-heading"><div><p>Stock</p><h2>Inventory alerts</h2></div><button type="button" class="retail-text-button" data-view-target="inventory">View all</button></header>
          ${lowStockHtml}
        </article>
        <article class="retail-panel retail-customers">
          <header class="retail-panel-heading"><div><p>Relationships</p><h2>Recent customers</h2></div><button type="button" class="retail-text-button" data-view-target="customers">View all</button></header>
          ${customerHtml}
        </article>
        <article class="retail-panel retail-quick-actions">
          <header class="retail-panel-heading"><div><p>Shortcuts</p><h2>Quick actions</h2></div></header>
          <div class="retail-action-grid">
            <button type="button" data-view-target="products"><i class="fa-solid fa-box-open"></i><span>Add product</span></button>
            <button type="button" data-view-target="reports"><i class="fa-solid fa-chart-column"></i><span>View reports</span></button>
            <button type="button" data-view-target="customers"><i class="fa-solid fa-users"></i><span>Manage customers</span></button>
            <button type="button" data-view-target="inventory"><i class="fa-solid fa-boxes-stacked"></i><span>Restock inventory</span></button>
          </div>
        </article>
      </section>`;
  }

  function renderProducts() {
    const rows = state.products.map((product) => `
      <tr>
        <td><strong>${esc(product.name)}</strong><small>${esc(product.description || '')}</small></td>
        <td>${esc(product.category || 'General')}</td>
        <td><input class="retail-live-input is-number" type="number" min="0" step="0.01" value="${Number(product.price || 0).toFixed(2)}" data-product-field="price" data-product-id="${esc(product.id)}" aria-label="Price for ${esc(product.name)}"></td>
        <td><input class="retail-live-input is-number" type="number" min="0" step="1" value="${Number(product.stock || 0)}" data-product-field="stock" data-product-id="${esc(product.id)}" aria-label="Stock for ${esc(product.name)}"></td>
        <td><label style="display:inline-flex;align-items:center;gap:6px;"><input type="checkbox" data-product-field="is_active" data-product-id="${esc(product.id)}" ${product.is_active ? 'checked' : ''} aria-label="Active for ${esc(product.name)}"> ${badge(product.is_active ? 'active' : 'inactive')}</label></td>
        <td><button class="retail-danger-button" type="button" data-action="delete-product" data-product-id="${esc(product.id)}" data-product-name="${esc(product.name)}">Delete</button></td>
      </tr>`).join('');

    viewEl.innerHTML = `
      <header class="retail-page-heading">
        <div><p>Catalogue</p><h1>Product Management</h1></div>
        <button class="retail-primary-button" type="button" data-action="refresh"><i class="fa-solid fa-rotate"></i> Refresh</button>
      </header>
      <p class="retail-description">Manage the live retail catalogue. Changes save directly to Neon and update the public storefront.</p>
      <details class="retail-panel retail-live-details">
        <summary>Add retail product</summary>
        <form class="retail-settings-form" data-form="product-add">
          <label>Product name<input name="name" type="text" minlength="2" maxlength="140" required placeholder="e.g. Ceramic mug set"></label>
          <label>Category<input name="category" type="text" maxlength="80" required value="General"></label>
          <label>Price (GHS)<input name="price" type="number" min="0" step="0.01" required value="0"></label>
          <label>Stock<input name="stock" type="number" min="0" step="1" required value="0"></label>
          <label style="grid-column:1/-1">Description<textarea name="description" maxlength="600" class="retail-live-textarea" placeholder="Short product description"></textarea></label>
          <label style="display:flex;align-items:center;gap:8px;"><input name="is_active" type="checkbox" checked style="width:auto;min-height:auto;"> Active on storefront</label>
          <div class="retail-settings-actions"><button class="retail-primary-button" type="submit">Add product</button></div>
        </form>
      </details>
      <section class="retail-panel">
        ${rows
          ? `<div class="retail-table-wrap"><table class="retail-live-table"><thead><tr><th>Product</th><th>Category</th><th>Price (GHS)</th><th>Stock</th><th>Storefront</th><th>Action</th></tr></thead><tbody>${rows}</tbody></table></div>`
          : `<div class="retail-table-empty"><i class="fa-solid fa-box-open" aria-hidden="true"></i><span>No retail products yet. Add a product to publish it on the storefront.</span></div>`}
      </section>`;
  }

  function renderInventory() {
    const rows = state.products.slice().sort((a, b) => Number(a.stock || 0) - Number(b.stock || 0)).map((product) => {
      const stock = Number(product.stock || 0);
      const label = stock <= 0 ? 'out' : (stock <= 10 ? 'low' : 'in-stock');
      return `<tr>
        <td><strong>${esc(product.name)}</strong><small>${esc(product.category || 'General')}</small></td>
        <td><input class="retail-live-input is-number" type="number" min="0" step="1" value="${stock}" data-product-field="stock" data-product-id="${esc(product.id)}" aria-label="Stock for ${esc(product.name)}"></td>
        <td><input class="retail-live-input is-number" type="number" min="0" step="0.01" value="${Number(product.price || 0).toFixed(2)}" data-product-field="price" data-product-id="${esc(product.id)}" aria-label="Price for ${esc(product.name)}"></td>
        <td>${badge(label)}</td>
      </tr>`;
    }).join('');
    const low = state.products.filter((product) => Number(product.stock || 0) <= 10);
    viewEl.innerHTML = `
      <header class="retail-page-heading">
        <div><p>Stock control</p><h1>Inventory &amp; Stock</h1></div>
        <button class="retail-primary-button" type="button" data-action="refresh"><i class="fa-solid fa-rotate"></i> Refresh</button>
      </header>
      <p class="retail-description">${low.length ? `${low.length} product(s) are at or below the low-stock threshold of 10 units.` : 'All products are above the low-stock threshold of 10 units.'}</p>
      <section class="retail-panel">
        ${rows
          ? `<div class="retail-table-wrap"><table class="retail-live-table"><thead><tr><th>Product</th><th>Stock</th><th>Price (GHS)</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>`
          : `<div class="retail-table-empty"><i class="fa-solid fa-boxes-stacked" aria-hidden="true"></i><span>No inventory records yet.</span></div>`}
      </section>`;
  }

  function filteredOrders() {
    const query = state.orderFilter.search.trim().toLowerCase();
    return state.orders.filter((order) => {
      if (state.orderFilter.status !== 'all' && order.status !== state.orderFilter.status) return false;
      if (!query) return true;
      return [order.order_code, order.customer_name, order.customer_phone, order.customer_email, order.items_summary]
        .some((value) => String(value || '').toLowerCase().includes(query));
    });
  }

  function ordersTableHtml() {
    const rows = filteredOrders();
    if (!rows.length) {
      return `<div class="retail-table-empty"><i class="fa-solid fa-bag-shopping" aria-hidden="true"></i><span>${state.orders.length ? 'No orders match these filters.' : 'No retail orders yet.'}</span></div>`;
    }
    return `<div class="retail-table-wrap"><table class="retail-live-table">
      <thead><tr><th>Reference</th><th>Customer</th><th>Items</th><th>Total</th><th>Payment</th><th>Status</th><th>Created</th></tr></thead>
      <tbody>${rows.map((order) => `
        <tr>
          <td><strong>${esc(order.order_code || 'Order')}</strong><small>${esc(order.branch || 'Online store')}</small></td>
          <td><strong>${esc(order.customer_name || 'Customer')}</strong><small>${esc(order.customer_phone || '')}${order.customer_email ? `<br>${esc(order.customer_email)}` : ''}</small></td>
          <td>${esc(order.items_summary || '—')}${order.notes ? `<small>${esc(order.notes)}</small>` : ''}</td>
          <td><strong>${esc(money(order.total_amount))}</strong></td>
          <td><select data-order-field="payment_status" data-order-id="${esc(order.id)}" aria-label="Payment status for ${esc(order.order_code || 'order')}">${PAYMENT_STATUSES.map((value) => `<option value="${value}" ${value === order.payment_status ? 'selected' : ''}>${humanize(value)}</option>`).join('')}</select></td>
          <td><select data-order-field="status" data-order-id="${esc(order.id)}" aria-label="Status for ${esc(order.order_code || 'order')}">${ORDER_STATUSES.map((value) => `<option value="${value}" ${value === order.status ? 'selected' : ''}>${humanize(value)}</option>`).join('')}</select></td>
          <td>${esc(formatDate(order.created_at))}</td>
        </tr>`).join('')}</tbody>
    </table></div>`;
  }

  function renderOrders() {
    viewEl.innerHTML = `
      <header class="retail-page-heading">
        <div><p>Retail transactions</p><h1>Order Management</h1></div>
        <button class="retail-primary-button" type="button" data-action="refresh"><i class="fa-solid fa-rotate"></i> Refresh</button>
      </header>
      <p class="retail-description">Review online and manual retail orders. Status and payment changes save directly to Neon.</p>
      <details class="retail-panel retail-live-details">
        <summary>Record manual order</summary>
        <form class="retail-settings-form" data-form="order-add">
          <label>Customer name<input name="customer_name" type="text" minlength="2" maxlength="120" required placeholder="Full name"></label>
          <label>Phone<input name="customer_phone" type="tel" maxlength="30" placeholder="+233 XX XXX XXXX"></label>
          <label>Email<input name="customer_email" type="email" maxlength="254" placeholder="customer@example.com"></label>
          <label>Total (GHS)<input name="total_amount" type="number" min="0" step="0.01" required value="0"></label>
          <label style="grid-column:1/-1">Items summary<input name="items_summary" type="text" maxlength="500" required placeholder="e.g. 2 x Ceramic mug set"></label>
          <label>Status<select name="status">${ORDER_STATUSES.map((value) => `<option value="${value}">${humanize(value)}</option>`).join('')}</select></label>
          <label>Payment<select name="payment_status">${PAYMENT_STATUSES.map((value) => `<option value="${value}">${humanize(value)}</option>`).join('')}</select></label>
          <label style="grid-column:1/-1">Notes<textarea name="notes" maxlength="1000" class="retail-live-textarea"></textarea></label>
          <div class="retail-settings-actions"><button class="retail-primary-button" type="submit">Save order</button></div>
        </form>
      </details>
      <div class="retail-live-toolbar">
        <label class="retail-search-field"><i class="fa-solid fa-magnifying-glass"></i><input id="retailOrderSearch" type="search" placeholder="Search reference, customer or items" value="${esc(state.orderFilter.search)}" aria-label="Search orders"></label>
        <select id="retailOrderFilter" class="retail-live-select" aria-label="Filter by status">
          <option value="all" ${state.orderFilter.status === 'all' ? 'selected' : ''}>All statuses</option>
          ${ORDER_STATUSES.map((value) => `<option value="${value}" ${state.orderFilter.status === value ? 'selected' : ''}>${humanize(value)}</option>`).join('')}
        </select>
      </div>
      <section class="retail-panel" id="retailOrdersTable">${ordersTableHtml()}</section>`;
  }

  function renderCustomers() {
    const customers = getOrderCustomers();
    const profileRows = state.profiles.map((profile) => `
      <tr>
        <td><strong>${esc(profile.full_name || 'Customer')}</strong><small>${esc(profile.user_id || '')}</small></td>
        <td>${esc(profile.phone || '—')}</td>
        <td>${esc(formatDate(profile.created_at, false))}</td>
      </tr>`).join('');
    const customerRows = customers.map((customer) => `
      <tr>
        <td><strong>${esc(customer.name)}</strong></td>
        <td>${esc(customer.phone || '—')}<small>${esc(customer.email || '')}</small></td>
        <td>${customer.orders.length}</td>
        <td><strong>${esc(money(customer.total))}</strong></td>
        <td>${esc(formatDate(customer.last))}</td>
      </tr>`).join('');
    viewEl.innerHTML = `
      <header class="retail-page-heading"><div><p>Relationships</p><h1>Customer Management</h1></div><button class="retail-primary-button" type="button" data-action="refresh"><i class="fa-solid fa-rotate"></i> Refresh</button></header>
      <p class="retail-description">Customer accounts and order activity are read from Neon.</p>
      <section class="retail-panel" style="margin-bottom:12px;">
        <header class="retail-panel-heading"><div><p>Order activity</p><h2>Retail customers</h2></div></header>
        ${customerRows
          ? `<div class="retail-table-wrap"><table class="retail-live-table"><thead><tr><th>Customer</th><th>Contact</th><th>Orders</th><th>Total value</th><th>Last order</th></tr></thead><tbody>${customerRows}</tbody></table></div>`
          : `<div class="retail-table-empty"><i class="fa-solid fa-user-group" aria-hidden="true"></i><span>No retail customer activity yet.</span></div>`}
      </section>
      <section class="retail-panel">
        <header class="retail-panel-heading"><div><p>Registered accounts</p><h2>Customer profiles</h2></div></header>
        ${profileRows
          ? `<div class="retail-table-wrap"><table class="retail-live-table"><thead><tr><th>Name</th><th>Phone</th><th>Joined</th></tr></thead><tbody>${profileRows}</tbody></table></div>`
          : `<div class="retail-table-empty"><i class="fa-solid fa-users" aria-hidden="true"></i><span>No customer profiles yet.</span></div>`}
      </section>`;
  }

  function renderStore() {
    const content = state.content.filter((row) => row.page === 'retail');
    viewEl.innerHTML = `
      <header class="retail-page-heading"><div><p>Digital storefront</p><h1>Online Store</h1></div><a class="retail-primary-button" href="../../retail.html" target="_blank" rel="noopener" style="text-decoration:none;"><i class="fa-solid fa-arrow-up-right-from-square"></i> Open storefront</a></header>
      <section class="retail-stat-grid">
        <article class="retail-stat-card"><span class="retail-stat-icon"><i class="fa-solid fa-box-open"></i></span><div><p>Active products</p><strong>${activeProducts().length}</strong><small>Live on retail.html</small></div></article>
        <article class="retail-stat-card"><span class="retail-stat-icon"><i class="fa-solid fa-bag-shopping"></i></span><div><p>Online orders</p><strong>${state.orders.length}</strong><small>All-time retail orders</small></div></article>
        <article class="retail-stat-card"><span class="retail-stat-icon"><i class="fa-solid fa-file-lines"></i></span><div><p>Website content</p><strong>${content.length}</strong><small>Site Content entries for retail</small></div></article>
      </section>
      <section class="retail-panel">
        <header class="retail-panel-heading"><div><p>Public website</p><h2>Retail content entries</h2></div><a class="retail-text-button" href="../admin.html#content" style="text-decoration:none;">Manage in Prime Admin</a></header>
        ${content.length
          ? `<div class="retail-table-wrap"><table class="retail-live-table"><thead><tr><th>Key</th><th>Label</th><th>Value</th></tr></thead><tbody>${content.map((row) => `<tr><td><strong>${esc(row.key)}</strong></td><td>${esc(row.label || '')}</td><td>${esc(row.value || '')}</td></tr>`).join('')}</tbody></table></div>`
          : `<div class="retail-table-empty"><i class="fa-solid fa-file-lines" aria-hidden="true"></i><span>No site content entries for retail yet.</span></div>`}
      </section>`;
  }

  function renderFinance() {
    const summary = { unpaid: [0, 0], paid: [0, 0], refunded: [0, 0] };
    state.orders.forEach((order) => {
      const key = PAYMENT_STATUSES.includes(order.payment_status) ? order.payment_status : 'unpaid';
      summary[key][0] += 1;
      summary[key][1] += Number(order.total_amount || 0);
    });
    viewEl.innerHTML = `
      <header class="retail-page-heading"><div><p>Financial operations</p><h1>Finance &amp; Payments</h1></div><button class="retail-primary-button" type="button" data-action="refresh"><i class="fa-solid fa-rotate"></i> Refresh</button></header>
      <section class="retail-stat-grid">
        ${PAYMENT_STATUSES.map((status) => `<article class="retail-stat-card"><span class="retail-stat-icon"><i class="fa-solid fa-file-invoice-dollar"></i></span><div><p>${humanize(status)}</p><strong>${esc(money(summary[status][1]))}</strong><small>${summary[status][0]} order(s)</small></div></article>`).join('')}
      </section>
      <section class="retail-panel">
        <header class="retail-panel-heading"><div><p>Transactions</p><h2>Payment status by order</h2></div><button type="button" class="retail-text-button" data-view-target="orders">Open orders</button></header>
        ${state.orders.length
          ? `<div class="retail-table-wrap"><table class="retail-live-table"><thead><tr><th>Reference</th><th>Customer</th><th>Total</th><th>Payment</th><th>Order status</th></tr></thead><tbody>${state.orders.map((order) => `<tr><td><strong>${esc(order.order_code || 'Order')}</strong></td><td>${esc(order.customer_name || '')}</td><td>${esc(money(order.total_amount))}</td><td>${badge(order.payment_status)}</td><td>${badge(order.status)}</td></tr>`).join('')}</tbody></table></div>`
          : `<div class="retail-table-empty"><i class="fa-solid fa-file-invoice-dollar" aria-hidden="true"></i><span>No payment records yet.</span></div>`}
      </section>`;
  }

  function renderReports() {
    const completed = state.orders.filter((order) => order.status === 'completed');
    const total = completed.reduce((sum, order) => sum + Number(order.total_amount || 0), 0);
    const byStatus = ORDER_STATUSES.map((status) => [status, state.orders.filter((order) => order.status === status).length]);
    viewEl.innerHTML = `
      <header class="retail-page-heading"><div><p>Performance</p><h1>Reports &amp; Analytics</h1></div><button class="retail-primary-button" type="button" data-action="refresh"><i class="fa-solid fa-rotate"></i> Refresh</button></header>
      <section class="retail-stat-grid">
        <article class="retail-stat-card"><span class="retail-stat-icon"><i class="fa-solid fa-sack-dollar"></i></span><div><p>Completed sales</p><strong>${esc(money(total))}</strong><small>${completed.length} order(s)</small></div></article>
        <article class="retail-stat-card"><span class="retail-stat-icon"><i class="fa-solid fa-chart-line"></i></span><div><p>Average order</p><strong>${esc(money(completed.length ? total / completed.length : 0))}</strong><small>Completed orders</small></div></article>
        <article class="retail-stat-card"><span class="retail-stat-icon"><i class="fa-solid fa-bag-shopping"></i></span><div><p>Total orders</p><strong>${state.orders.length}</strong><small>All-time</small></div></article>
        <article class="retail-stat-card"><span class="retail-stat-icon"><i class="fa-solid fa-box-open"></i></span><div><p>Active products</p><strong>${activeProducts().length}</strong><small>Public catalogue</small></div></article>
      </section>
      <section class="retail-panel" style="margin-bottom:12px;">
        <header class="retail-panel-heading"><div><p>Last 30 days</p><h2>Sales chart</h2></div></header>
        ${salesChart(30)}
      </section>
      <section class="retail-panel">
        <header class="retail-panel-heading"><div><p>Order pipeline</p><h2>Orders by status</h2></div></header>
        <div class="retail-live-list">${byStatus.map(([status, count]) => `<div class="retail-live-row"><div>${badge(status)}</div><div class="retail-live-row-side"><strong>${count}</strong></div></div>`).join('')}</div>
      </section>`;
  }

  function renderSettings() {
    const settings = state.settings;
    viewEl.innerHTML = `
      <header class="retail-page-heading"><div><p>Retail configuration</p><h1>Settings</h1></div></header>
      <section class="retail-panel">
        <header class="retail-panel-heading"><div><p>Stored in Neon</p><h2>Store preferences</h2></div></header>
        <form class="retail-settings-form" data-form="settings">
          <label>Business name<input name="businessName" type="text" maxlength="80" value="${esc(settings.businessName)}" required></label>
          <label>Support phone<input name="supportPhone" type="text" maxlength="40" value="${esc(settings.supportPhone)}"></label>
          <label style="grid-column:1/-1">Store notice<textarea name="storeNotice" maxlength="500" class="retail-live-textarea" placeholder="Shown to customers when configured">${esc(settings.storeNotice)}</textarea></label>
          <div class="retail-settings-actions"><button class="retail-primary-button" type="submit">Save changes</button></div>
        </form>
        <p class="retail-live-note">Settings are saved to the Neon <code>site_content</code> table under key <code>retail.portal.settings</code>.</p>
      </section>`;
  }

  function renderPromotions() {
    const content = state.content.filter((row) => row.page === 'retail');
    viewEl.innerHTML = `
      <header class="retail-page-heading"><div><p>Customer offers</p><h1>Promotions &amp; Loyalty</h1></div><a class="retail-primary-button" href="../admin.html#content" style="text-decoration:none;"><i class="fa-solid fa-gear"></i> Manage content</a></header>
      <section class="retail-panel">
        <header class="retail-panel-heading"><div><p>Public copy</p><h2>Retail website entries</h2></div></header>
        ${content.length
          ? `<div class="retail-table-wrap"><table class="retail-live-table"><thead><tr><th>Key</th><th>Label</th><th>Value</th></tr></thead><tbody>${content.map((row) => `<tr><td><strong>${esc(row.key)}</strong></td><td>${esc(row.label || '')}</td><td>${esc(row.value || '')}</td></tr>`).join('')}</tbody></table></div>`
          : `<div class="retail-table-empty"><i class="fa-solid fa-gift" aria-hidden="true"></i><span>No retail promotions or site content entries yet.</span></div>`}
        <p class="retail-live-note">Promotional content is managed from the Prime Admin dashboard.</p>
      </section>`;
  }

  function renderUnavailable(title, kicker, message) {
    viewEl.innerHTML = `
      <header class="retail-page-heading"><div><p>${esc(kicker)}</p><h1>${esc(title)}</h1></div><a class="retail-primary-button" href="../admin.html" style="text-decoration:none;"><i class="fa-solid fa-gear"></i> Prime Admin</a></header>
      <section class="retail-panel">
        <div class="retail-table-empty" style="min-height:200px;"><i class="fa-solid fa-database" aria-hidden="true"></i><span>${esc(message)}</span></div>
        <p class="retail-live-note">This module is not part of the current Neon schema. Orders, products, customers and settings are live in this workspace and in the prime admin dashboard.</p>
      </section>`;
  }

  function renderCurrentView() {
    updateNav();
    if (!state.client) {
      viewEl.innerHTML = `<section class="retail-panel"><div class="retail-table-empty" style="min-height:220px;"><i class="fa-solid fa-database" aria-hidden="true"></i><span>Loading live retail data…</span></div></section>`;
      return;
    }
    switch (state.activeView) {
      case 'dashboard': return renderDashboard();
      case 'store': return renderStore();
      case 'products': return renderProducts();
      case 'inventory': return renderInventory();
      case 'orders': return renderOrders();
      case 'customers': return renderCustomers();
      case 'finance': return renderFinance();
      case 'reports': return renderReports();
      case 'promotions': return renderPromotions();
      case 'settings': return renderSettings();
      case 'pos':
        state.activeView = 'products';
        updateNav();
        return renderProducts();
      case 'suppliers':
        return renderUnavailable('Supplier Management', 'Purchasing', 'Supplier records are not configured in the Neon database yet.');
      case 'staff':
        return renderUnavailable('Staff Management', 'Team', 'Staff accounts and role assignment tables are not configured yet. Owner access uses the Neon Auth owner emails.');
      case 'branches':
        return renderUnavailable('Branch Management', 'Locations', 'Retail branch records are not configured yet. Online orders store their branch label on each order.');
      default:
        state.activeView = 'dashboard';
        updateNav();
        return renderDashboard();
    }
  }

  function activateView(key) {
    if (!key) return;
    state.activeView = key;
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function loadAll() {
    if (!state.client) return;
    const [productsResult, ordersResult, profilesResult, contentResult] = await Promise.all([
      state.client.from('business_products').select('id, business, name, category, description, price, stock, is_active, created_at, updated_at').order('name', { ascending: true }),
      state.client.from('business_orders').select('id, order_code, channel, customer_name, customer_phone, customer_email, items_summary, total_amount, currency, status, payment_status, branch, notes, created_at, updated_at').order('created_at', { ascending: false }).limit(400),
      state.client.from('customer_profiles').select('user_id, full_name, phone, created_at, updated_at').order('created_at', { ascending: false }).limit(300),
      state.client.from('site_content').select('key, page, label, value').order('key', { ascending: true }),
    ]);
    if (productsResult.error) throw new Error(productsResult.error.message || 'Products could not be loaded.');
    if (ordersResult.error) throw new Error(ordersResult.error.message || 'Orders could not be loaded.');
    state.products = (productsResult.data || []).filter((row) => row.business === 'retail');
    state.orders = (ordersResult.data || []).filter((row) => row.channel === 'retail');
    state.profiles = profilesResult.error ? [] : (profilesResult.data || []);
    state.content = contentResult.error ? [] : (contentResult.data || []);
    const savedSettings = state.content.find((row) => row.key === 'retail.portal.settings');
    if (savedSettings && savedSettings.value) {
      try {
        const parsed = JSON.parse(savedSettings.value);
        if (parsed && typeof parsed === 'object') {
          state.settings = {
            businessName: typeof parsed.businessName === 'string' ? parsed.businessName : state.settings.businessName,
            supportPhone: typeof parsed.supportPhone === 'string' ? parsed.supportPhone : state.settings.supportPhone,
            storeNotice: typeof parsed.storeNotice === 'string' ? parsed.storeNotice : state.settings.storeNotice,
          };
        }
      } catch (_) {
        // Ignore malformed saved settings.
      }
    }
    renderCurrentView();
  }

  // -------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------
  document.querySelectorAll('.retail-nav-item').forEach((button) => {
    button.addEventListener('click', () => activateView(button.dataset.view));
  });

  viewEl.addEventListener('click', async (event) => {
    const viewTarget = event.target.closest('[data-view-target]');
    if (viewTarget) {
      activateView(viewTarget.dataset.viewTarget);
      return;
    }
    const periodButton = event.target.closest('[data-period]');
    if (periodButton) {
      state.period = periodButton.dataset.period;
      renderCurrentView();
      return;
    }
    const actionButton = event.target.closest('[data-action]');
    if (!actionButton) return;
    if (actionButton.dataset.action === 'refresh') {
      actionButton.disabled = true;
      try {
        await loadAll();
        showToast('Live data refreshed.');
      } catch (error) {
        showToast(error.message || 'Data could not be loaded.');
      } finally {
        actionButton.disabled = false;
      }
      return;
    }
    if (actionButton.dataset.action === 'delete-product') {
      const id = actionButton.dataset.productId;
      const name = actionButton.dataset.productName || 'this product';
      if (!window.confirm(`Delete "${name}"? This cannot be undone.`)) return;
      actionButton.disabled = true;
      const { error } = await state.client.from('business_products').delete().eq('id', id);
      if (error) {
        showToast(error.message || 'The product could not be deleted.');
        actionButton.disabled = false;
        return;
      }
      state.products = state.products.filter((product) => product.id !== id);
      showToast('Product deleted.');
      renderCurrentView();
    }
  });

  viewEl.addEventListener('input', (event) => {
    if (event.target.id !== 'retailOrderSearch') return;
    state.orderFilter.search = event.target.value;
    const table = $('retailOrdersTable');
    if (table) table.innerHTML = ordersTableHtml();
  });

  viewEl.addEventListener('change', async (event) => {
    const target = event.target;
    if (target.id === 'retailOrderFilter') {
      state.orderFilter.status = target.value;
      const table = $('retailOrdersTable');
      if (table) table.innerHTML = ordersTableHtml();
      return;
    }
    if (target.dataset && target.dataset.productField) {
      const id = target.dataset.productId;
      const field = target.dataset.productField;
      const product = state.products.find((item) => item.id === id);
      if (!product) return;
      let value;
      if (field === 'is_active') value = target.checked;
      else if (field === 'price') value = Number(target.value);
      else value = Math.trunc(Number(target.value));
      if ((field === 'price' || field === 'stock') && (!Number.isFinite(value) || value < 0)) {
        showToast('Use a zero or higher number.');
        renderCurrentView();
        return;
      }
      target.disabled = true;
      const { error } = await state.client
        .from('business_products')
        .update({ [field]: value, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (error) {
        showToast(error.message || 'The product could not be updated.');
        renderCurrentView();
        return;
      }
      product[field] = value;
      showToast('Product updated.');
      renderCurrentView();
      return;
    }
    if (target.dataset && target.dataset.orderField) {
      const id = target.dataset.orderId;
      const field = target.dataset.orderField;
      const order = state.orders.find((item) => item.id === id);
      if (!order) return;
      const value = target.value;
      target.disabled = true;
      const { error } = await state.client
        .from('business_orders')
        .update({ [field]: value, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (error) {
        showToast(error.message || 'The order could not be updated.');
        renderCurrentView();
        return;
      }
      order[field] = value;
      showToast('Order updated.');
      renderCurrentView();
    }
  });

  viewEl.addEventListener('submit', async (event) => {
    const form = event.target.closest('form[data-form]');
    if (!form) return;
    event.preventDefault();
    const kind = form.dataset.form;
    const submit = form.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    try {
      if (kind === 'product-add') {
        const data = new FormData(form);
        const name = String(data.get('name') || '').trim();
        const category = String(data.get('category') || '').trim() || 'General';
        const description = String(data.get('description') || '').trim();
        const price = Number(data.get('price'));
        const stock = Math.trunc(Number(data.get('stock')));
        const isActive = data.get('is_active') === 'on';
        if (name.length < 2) throw new Error('Enter a product name with at least 2 characters.');
        if (!Number.isFinite(price) || price < 0) throw new Error('Enter a valid price.');
        if (!Number.isFinite(stock) || stock < 0) throw new Error('Enter a valid stock quantity.');
        const { error } = await state.client.from('business_products').insert({
          business: 'retail', name, category, description, price, stock, is_active: isActive,
        });
        if (error) throw new Error(error.message || 'The product could not be added.');
        showToast('Product added to the live catalogue.');
        await loadAll();
        return;
      }
      if (kind === 'order-add') {
        const data = new FormData(form);
        const customerName = String(data.get('customer_name') || '').trim();
        const customerPhone = String(data.get('customer_phone') || '').trim();
        const customerEmail = String(data.get('customer_email') || '').trim();
        const totalAmount = Number(data.get('total_amount'));
        const itemsSummary = String(data.get('items_summary') || '').trim();
        const status = String(data.get('status') || 'pending');
        const paymentStatus = String(data.get('payment_status') || 'unpaid');
        const notes = String(data.get('notes') || '').trim();
        if (customerName.length < 2) throw new Error('Enter the customer name.');
        if (!Number.isFinite(totalAmount) || totalAmount < 0) throw new Error('Enter a valid order total.');
        if (itemsSummary.length < 2) throw new Error('Enter an items summary.');
        const now = new Date();
        const datePart = now.toISOString().slice(0, 10).replace(/-/g, '');
        const randomPart = Math.random().toString(36).slice(2, 7).toUpperCase();
        const orderCode = `RET-${datePart}-${randomPart}`;
        const { error } = await state.client.from('business_orders').insert({
          order_code: orderCode, channel: 'retail', customer_name: customerName,
          customer_phone: customerPhone, customer_email: customerEmail,
          items_summary: itemsSummary, total_amount: totalAmount, status,
          payment_status: paymentStatus, branch: 'In-store', notes,
        });
        if (error) throw new Error(error.message || 'The order could not be saved.');
        showToast('Manual retail order saved.');
        await loadAll();
        return;
      }
      if (kind === 'settings') {
        const data = new FormData(form);
        const next = {
          businessName: String(data.get('businessName') || '').trim() || 'MISTIKAL Retail',
          supportPhone: String(data.get('supportPhone') || '').trim(),
          storeNotice: String(data.get('storeNotice') || '').trim(),
        };
        const { error } = await state.client.from('site_content').upsert({
          key: 'retail.portal.settings', page: 'business', label: 'Retail portal settings',
          value: JSON.stringify(next).slice(0, 4000), updated_at: new Date().toISOString(),
        });
        if (error) throw new Error(error.message || 'Settings could not be saved.');
        state.settings = next;
        showToast('Retail settings saved to Neon.');
        await loadAll();
      }
    } catch (error) {
      showToast(error.message || 'Something went wrong. Please try again.');
    } finally {
      if (submit) submit.disabled = false;
    }
  });

  // -------------------------------------------------------------------------
  // Boot
  // -------------------------------------------------------------------------
  updateClock();
  window.setInterval(updateClock, 1000);
  renderCurrentView();

  portalGate.whenReady().then(async ({ client, user }) => {
    state.client = client;
    state.user = user;
    const initial = document.querySelector('.retail-user-button span');
    if (initial) {
      const source = String(user?.name || user?.email || 'OW').trim();
      const parts = source.split(/[\s@._-]+/).filter(Boolean);
      initial.textContent = (parts.length > 1 ? parts[0][0] + parts[1][0] : source.slice(0, 2)).toUpperCase();
    }
    const note = document.querySelector('.retail-preview-note');
    if (note) {
      note.classList.add('is-live');
      const text = note.querySelector('span');
      if (text) text.textContent = 'Live retail workspace connected to Neon. Owner sign-in required.';
    }
    try {
      await loadAll();
    } catch (error) {
      viewEl.innerHTML = `<section class="retail-panel"><div class="retail-table-empty" style="min-height:220px;"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><span>${esc(error.message || 'Live retail data could not be loaded.')}</span></div></section>`;
      showToast(error.message || 'Live retail data could not be loaded.');
    }
  }).catch(() => {});
})();
