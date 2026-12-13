/* DineFlow AI — vanilla JavaScript application layer. */
const state = {
  token: localStorage.getItem('dineflow_token') || '',
  user: null,
  view: 'dashboard',
  dashboard: null,
  menu: [],
  categories: [],
  orders: [],
  tables: [],
  inventory: [],
  customers: [],
  analytics: null,
  cart: [],
  posCategory: 'All',
  posSearch: '',
  discount: 0,
  orderTable: '',
  customerName: '',
  customerPhone: '',
  paymentMethod: 'upi',
  restaurant: 'The Lime & Ladle',
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const money = (value) => '₹' + Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const escapeHTML = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const shortDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};
const initials = (name = 'S') => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  if (options.body && !(options.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, { ...options, headers });
  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json') ? await response.json() : await response.text();
  if (!response.ok) {
    const message = payload && typeof payload === 'object' ? (payload.detail || payload.message || 'Something went wrong') : 'Something went wrong';
    if (response.status === 401 && state.token) logout(false);
    throw new Error(message);
  }
  return payload;
}

function toast(message, type = 'success') {
  const node = document.createElement('div');
  node.className = `toast ${type}`;
  node.textContent = message;
  $('#toast-region').appendChild(node);
  setTimeout(() => node.remove(), 3600);
}

function setBusy(button, busy, label = 'Working…') {
  if (!button) return;
  if (busy) {
    button.dataset.originalText = button.innerHTML;
    button.disabled = true;
    button.innerHTML = label;
  } else {
    button.disabled = false;
    if (button.dataset.originalText) button.innerHTML = button.dataset.originalText;
  }
}

function showLogin() {
  $('#login-screen').classList.remove('hidden');
  $('#app-shell').classList.add('hidden');
}

function showApp() {
  $('#login-screen').classList.add('hidden');
  $('#app-shell').classList.remove('hidden');
  const name = state.user?.name || 'Team member';
  $('#profile-name').textContent = name;
  $('#profile-role').textContent = (state.user?.role || 'staff') === 'admin' ? 'Administrator' : 'Team member';
  $('#profile-initial').textContent = initials(name)[0] || 'S';
  $('#top-avatar').textContent = initials(name)[0] || 'S';
  $('#today-date').textContent = new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

async function login(email, password) {
  const result = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
  state.token = result.access_token;
  state.user = result.user;
  localStorage.setItem('dineflow_token', state.token);
  showApp();
  await loadAll();
}

function logout(showMessage = true) {
  state.token = '';
  state.user = null;
  localStorage.removeItem('dineflow_token');
  state.cart = [];
  showLogin();
  if (showMessage) toast('You have signed out.');
}

async function loadAll() {
  try {
    const [dashboard, menu, orders, tables, inventory, customers, analytics, health] = await Promise.all([
      api('/api/dashboard'), api('/api/menu'), api('/api/orders?limit=150'), api('/api/tables'),
      api('/api/inventory'), api('/api/customers'), api('/api/analytics?days=7'), api('/api/health'),
    ]);
    state.dashboard = dashboard;
    state.restaurant = dashboard.restaurant || 'The Lime & Ladle';
    state.menu = menu.items || [];
    state.categories = menu.categories || [];
    state.orders = orders.orders || [];
    state.tables = tables.tables || [];
    state.inventory = inventory.items || [];
    state.customers = customers.customers || [];
    state.analytics = analytics;
    $('#restaurant-name-side').textContent = state.restaurant;
    updateSidebarCounts();
    updateDatabaseBanner(health);
    renderCurrent();
  } catch (error) {
    toast(error.message, 'error');
  }
}

function updateSidebarCounts() {
  const active = state.orders.filter((order) => ['new', 'preparing', 'ready'].includes(order.status)).length;
  $('#nav-active-orders').textContent = active;
  $('#nav-low-stock').style.display = state.inventory.some((item) => item.is_low) ? 'inline-block' : 'none';
}

function updateDatabaseBanner(health) {
  const banner = $('#database-banner');
  if (health.database === 'memory-demo') {
    banner.classList.remove('hidden');
    banner.innerHTML = '<b>Preview mode:</b> MongoDB Atlas is not connected. Changes are stored temporarily in memory and can reset. Add <code>MONGODB_URI</code> in your Vercel environment variables before evaluation.';
  } else {
    banner.classList.add('hidden');
  }
}

function navigate(view) {
  state.view = view;
  $$('.nav-link').forEach((button) => button.classList.toggle('active', button.dataset.view === view));
  const titles = { dashboard: 'Overview', pos: 'POS & Billing', orders: 'Orders & Kitchen', tables: 'Floor & Tables', menu: 'Menu studio', inventory: 'Inventory', customers: 'Customers', insights: 'Insights & AI' };
  $('#current-section').textContent = titles[view] || 'Overview';
  $('#sidebar').classList.remove('open');
  renderCurrent();
}

function pageHeading(kicker, title, subtitle, action = '') {
  return `<div class="page-heading"><div><span class="eyebrow">${kicker}</span><h1>${title}</h1><p>${subtitle}</p></div><div class="heading-actions">${action}</div></div>`;
}

function metricCard(label, value, foot, symbol, accent = false) {
  return `<article class="panel metric-card ${accent ? 'accent-card' : ''}"><div class="metric-top"><span>${label}</span><span class="metric-icon">${symbol}</span></div><div class="metric-value">${value}</div><div class="metric-foot">${foot}</div></article>`;
}

function renderCurrent() {
  if (!state.dashboard) return;
  const container = $('#view-container');
  const renderers = {
    dashboard: renderDashboard,
    pos: renderPOS,
    orders: renderOrders,
    tables: renderTables,
    menu: renderMenu,
    inventory: renderInventory,
    customers: renderCustomers,
    insights: renderInsights,
  };
  container.innerHTML = (renderers[state.view] || renderDashboard)();
  if (state.view === 'dashboard') drawRevenueChart(state.dashboard.chart || [], $('#revenue-chart'));
  if (state.view === 'insights') drawRevenueChart(state.analytics?.daily || [], $('#insights-chart'));
}

function renderDashboard() {
  const data = state.dashboard || { metrics: {}, chart: [], top_items: [], recent_orders: [], low_stock: [] };
  const m = data.metrics || {};
  const greetingHour = new Date().getHours();
  const greeting = greetingHour < 12 ? 'Good morning' : (greetingHour < 17 ? 'Good afternoon' : 'Good evening');
  const dayLabel = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  const topItems = (data.top_items || []).slice(0, 4).map((item, index) => {
    const menuItem = state.menu.find((x) => x.name === item.name);
    const colors = ['#f4ded1', '#e8edda', '#e0e9e6', '#f3e7c9'];
    return `<div class="top-item"><div class="food-thumb" style="background:${menuItem?.color || colors[index % colors.length]}">${menuItem?.icon || '🍽️'}</div><div class="top-item-info"><b>${escapeHTML(item.name)}</b><small>${item.quantity} items sold · last 30 days</small></div><strong>#${index + 1}</strong></div>`;
  }).join('') || '<div class="empty-column">Sales insights will appear as orders come in.</div>';
  const lowRows = (data.low_stock || []).slice(0, 4).map((item) => `<div class="stock-alert"><span class="stock-alert-mark">!</span><div class="stock-alert-info"><b>${escapeHTML(item.name)}</b><small>Reorder point: ${item.low_stock_threshold} ${escapeHTML(item.unit)}</small></div><span class="stock-qty">${item.quantity} ${escapeHTML(item.unit)}</span></div>`).join('') || '<div class="empty-column">All ingredients are above their reorder points.</div>';
  const recentRows = (data.recent_orders || []).slice(0, 5).map((order) => `<tr><td><span class="invoice-code">${escapeHTML(order.invoice_number)}</span></td><td>${escapeHTML(order.customer_name || 'Walk-in')}</td><td class="amount-cell">${money(order.total)}</td><td>${statusPill(order.status)}</td></tr>`).join('');
  return `${pageHeading('SERVICE · ' + escapeHTML(dayLabel.toUpperCase()), 'A little more clarity.', 'Your restaurant at a glance — make today a good one.', '<span class="date-pill">◷ &nbsp; Live workspace</span>')}
    <div class="dashboard-hero"><div class="hero-welcome"><span class="eyebrow">THE FLOOR IS YOURS</span><h2>${greeting}, <em>${escapeHTML((state.user?.name || 'there').split(' ')[0])}.</em></h2><p>Here is what is happening at ${escapeHTML(state.restaurant)} today.</p><button class="btn btn-lime" data-view="pos">Start a new order <span>↗</span></button></div><div class="hero-side-note"><span class="note-kicker">✳ &nbsp; THE DAILY NOTE</span><strong>${m.low_stock_count ? `${m.low_stock_count} stock check${m.low_stock_count > 1 ? 's' : ''} need your eye.` : 'A clean stock sheet. A good start.'}</strong><p>${m.active_orders || 0} orders are moving through service right now. Keep the handoff smooth.</p><span class="note-flower">✳</span></div></div>
    <div class="metric-grid">${metricCard('TODAY’S REVENUE', money(m.sales_today), `${m.paid_orders_today || 0} paid orders recorded`, '₹', true)}${metricCard('ORDERS TODAY', m.orders_today || 0, `${m.active_orders || 0} currently in service`, '▤')}${metricCard('AVERAGE ORDER', money(m.average_order), 'Based on paid orders today', '↗')}${metricCard('LOW STOCK ITEMS', m.low_stock_count || 0, m.low_stock_count ? 'Review the inventory list' : 'You are in a good place', '▧')}</div>
    <div class="dashboard-lower"><section class="panel"><div class="panel-head"><div><h3>Revenue rhythm</h3><p>A seven-day view of paid sales</p></div><div class="chart-total"><strong>${money((data.chart || []).reduce((sum, x) => sum + Number(x.revenue || 0), 0))}</strong><small>7-day revenue</small></div></div><div class="panel-body"><div class="chart-legend"><i class="legend-dot"></i> Paid revenue</div><div class="chart-wrap"><canvas id="revenue-chart"></canvas></div></div></section><section class="panel"><div class="panel-head"><div><h3>People are loving</h3><p>Top menu choices · last 30 days</p></div><button class="text-link" data-view="menu">Menu studio ↗</button></div><div class="panel-body"><div class="top-items-list">${topItems}</div></div></section></div>
    <div class="dashboard-bottom"><section class="panel"><div class="panel-head"><div><h3>Recent bills</h3><p>Latest activity across the floor</p></div><button class="text-link" data-view="orders">All orders ↗</button></div><div class="panel-body"><table class="mini-table"><thead><tr><th>INVOICE</th><th>CUSTOMER</th><th>AMOUNT</th><th>STATUS</th></tr></thead><tbody>${recentRows || '<tr><td colspan="4">No orders yet.</td></tr>'}</tbody></table></div></section><section class="panel"><div class="panel-head"><div><h3>Stock watch</h3><p>Items at or below reorder point</p></div><button class="text-link" data-view="inventory">View stock ↗</button></div><div class="panel-body"><div class="stock-alert-list">${lowRows}</div></div></section></div>`;
}

function statusPill(status) {
  const map = { served: ['green', 'Served'], ready: ['sage', 'Ready'], preparing: ['orange', 'Preparing'], new: ['lime', 'New'], cancelled: ['red', 'Cancelled'] };
  const [tone, label] = map[status] || ['grey', status || 'Unknown'];
  return `<span class="pill pill-${tone}">${label}</span>`;
}

function drawRevenueChart(rows, canvas) {
  if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(canvas.clientWidth, 280);
  const height = Math.max(canvas.clientHeight, 170);
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, height);
  const values = rows.map((x) => Number(x.revenue || 0));
  const max = Math.max(...values, 1) * 1.18;
  const pad = { top: 14, right: 12, bottom: 27, left: 12 };
  const chartW = width - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;
  ctx.font = '9px DM Sans, sans-serif';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 4; i++) {
    const y = pad.top + (chartH / 3) * i;
    ctx.beginPath(); ctx.setLineDash([3, 5]); ctx.strokeStyle = '#ecebe3'; ctx.lineWidth = 1;
    ctx.moveTo(pad.left, y); ctx.lineTo(width - pad.right, y); ctx.stroke(); ctx.setLineDash([]);
  }
  if (!values.length) return;
  const points = values.map((value, index) => ({
    x: pad.left + (values.length === 1 ? chartW / 2 : (chartW / (values.length - 1)) * index),
    y: pad.top + chartH - (value / max) * chartH,
  }));
  const gradient = ctx.createLinearGradient(0, pad.top, 0, height - pad.bottom);
  gradient.addColorStop(0, 'rgba(92,153,144,.25)'); gradient.addColorStop(1, 'rgba(92,153,144,0)');
  ctx.beginPath();
  points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  ctx.lineTo(points[points.length - 1].x, pad.top + chartH); ctx.lineTo(points[0].x, pad.top + chartH); ctx.closePath(); ctx.fillStyle = gradient; ctx.fill();
  ctx.beginPath(); points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  ctx.strokeStyle = '#5c9990'; ctx.lineWidth = 2.4; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
  points.forEach((p, index) => {
    ctx.beginPath(); ctx.arc(p.x, p.y, index === points.length - 1 ? 4 : 2.5, 0, Math.PI * 2);
    ctx.fillStyle = index === points.length - 1 ? '#d6f36a' : '#5c9990'; ctx.fill();
    if (index === points.length - 1) { ctx.strokeStyle = '#5c9990'; ctx.lineWidth = 1.5; ctx.stroke(); }
    ctx.fillStyle = '#90998f'; ctx.textAlign = 'center'; ctx.fillText(rows[index].date || '', p.x, height - 11);
  });
}

function renderPOS() {
  const menuCategories = ['All', ...state.categories];
  const categoryTabs = menuCategories.map((cat) => `<button class="category-tab ${state.posCategory === cat ? 'active' : ''}" data-pos-category="${escapeHTML(cat)}">${escapeHTML(cat)}</button>`).join('');
  const filtered = state.menu.filter((item) => (state.posCategory === 'All' || item.category === state.posCategory) && (item.name.toLowerCase().includes(state.posSearch.toLowerCase()) || item.description?.toLowerCase().includes(state.posSearch.toLowerCase())) && item.available);
  const products = filtered.map((item) => `<button class="product-card" data-add-id="${item.id}"><div class="product-art" style="background:${escapeHTML(item.color || '#e8edda')}">${escapeHTML(item.icon || '🍽️')}${item.popular ? '<span class="product-popular">HOUSE FAVOURITE</span>' : ''}</div><b>${escapeHTML(item.name)}</b><small>${escapeHTML(item.category)}</small><div class="product-card-foot"><strong>${money(item.price)}</strong><span class="add-circle">+</span></div></button>`).join('') || '<div class="empty-column">No available items in this category.</div>';
  const cartHTML = state.cart.length ? state.cart.map((line) => `<div class="cart-line"><div class="cart-line-thumb" style="background:${escapeHTML(line.color || '#e8edda')}">${escapeHTML(line.icon || '🍽️')}</div><div class="cart-line-main"><b>${escapeHTML(line.name)}</b><small>${money(line.price)} each</small></div><div class="qty-control"><button data-cart-change="-1" data-cart-id="${line.id}">−</button><span>${line.quantity}</span><button data-cart-change="1" data-cart-id="${line.id}">+</button></div></div>`).join('') : '<div class="cart-empty"><span>＋</span>Your next great order<br />starts here.</div>';
  const subtotal = state.cart.reduce((sum, line) => sum + line.price * line.quantity, 0);
  const discount = subtotal * Number(state.discount || 0) / 100;
  const tax = (subtotal - discount) * Number(state.dashboard?.tax_rate ?? 5) / 100;
  const total = subtotal - discount + tax;
  const tables = state.tables.filter((table) => table.status === 'available' || String(table.number) === String(state.orderTable)).map((table) => `<option value="${table.number}" ${String(table.number) === String(state.orderTable) ? 'selected' : ''}>Table ${table.number} · ${table.status}</option>`).join('');
  return `${pageHeading('POINT OF SALE', 'Make it a good one.', 'A quick, considered checkout for every table and takeaway.', '<span class="soft-pill">✳ &nbsp; Live menu</span>')}
    <div class="pos-layout"><div class="pos-menu-area"><div class="pos-toolbar"><div class="search-box"><span>⌕</span><input id="pos-search" placeholder="Find something delicious…" value="${escapeHTML(state.posSearch)}" /></div><span class="soft-pill">${filtered.length} available</span></div><div class="category-tabs">${categoryTabs}</div><div class="product-grid" id="product-grid">${products}</div></div>
    <aside class="panel cart-panel"><div class="cart-head"><div><h3>Current order <span style="color:var(--coral)">·</span></h3><small>${state.cart.reduce((sum, line) => sum + line.quantity, 0)} items in your basket</small></div><button class="text-link" id="clear-cart">Clear</button></div><div class="cart-lines" id="cart-lines">${cartHTML}</div><div class="cart-summary"><div class="summary-row"><span>Subtotal</span><strong>${money(subtotal)}</strong></div><div class="summary-row"><span>Discount (${Number(state.discount || 0)}%)</span><strong>− ${money(discount)}</strong></div><div class="summary-row"><span>Tax (${Number(state.dashboard?.tax_rate ?? 5)}%)</span><strong>${money(tax)}</strong></div><div class="summary-row total"><span>Grand total</span><strong>${money(total)}</strong></div></div><div class="cart-controls"><div class="cart-two"><div><label for="order-table">Table</label><select id="order-table"><option value="" ${!state.orderTable ? 'selected' : ''}>Takeaway / No table</option>${tables}</select></div><div><label for="order-discount">Discount %</label><input type="number" id="order-discount" min="0" max="100" value="${Number(state.discount || 0)}" /></div></div><label for="order-customer">Customer name</label><input id="order-customer" type="text" placeholder="Walk-in Guest" value="${escapeHTML(state.customerName)}" /><div class="cart-two"><div><label for="order-phone">Phone (optional)</label><input id="order-phone" type="tel" placeholder="Customer phone" value="${escapeHTML(state.customerPhone)}" /></div><div><label for="order-payment">Payment</label><select id="order-payment"><option value="upi" ${state.paymentMethod === 'upi' ? 'selected' : ''}>UPI</option><option value="cash" ${state.paymentMethod === 'cash' ? 'selected' : ''}>Cash</option><option value="card" ${state.paymentMethod === 'card' ? 'selected' : ''}>Card</option><option value="pending" ${state.paymentMethod === 'pending' ? 'selected' : ''}>Pay later</option></select></div></div><button class="btn btn-dark cart-checkout" id="checkout-button" ${state.cart.length ? '' : 'disabled'}><span>Create order & invoice</span><span class="checkout-price">${money(total)} ↗</span></button></div></aside></div>`;
}

function addToCart(id) {
  const item = state.menu.find((x) => x.id === id);
  if (!item) return;
  const existing = state.cart.find((line) => line.id === id);
  if (existing) existing.quantity += 1;
  else state.cart.push({ id: item.id, name: item.name, price: Number(item.price), quantity: 1, icon: item.icon, color: item.color });
  renderCurrent();
}

function changeCart(id, amount) {
  const item = state.cart.find((line) => line.id === id);
  if (!item) return;
  item.quantity += amount;
  if (item.quantity <= 0) state.cart = state.cart.filter((line) => line.id !== id);
  renderCurrent();
}

async function checkout(button) {
  if (!state.cart.length) return;
  const orderTable = $('#order-table')?.value || state.orderTable;
  const body = {
    items: state.cart.map((line) => ({ menu_item_id: line.id, quantity: line.quantity })),
    table_number: orderTable ? Number(orderTable) : null,
    customer_name: $('#order-customer')?.value.trim() || state.customerName || 'Walk-in Guest',
    customer_phone: $('#order-phone')?.value.trim() || state.customerPhone || '',
    discount_percent: Number($('#order-discount')?.value || 0),
    payment_method: $('#order-payment')?.value || state.paymentMethod || 'upi',
  };
  try {
    setBusy(button, true, 'Creating your order…');
    const result = await api('/api/orders', { method: 'POST', body: JSON.stringify(body) });
    state.cart = []; state.discount = 0; state.orderTable = ''; state.customerName = ''; state.customerPhone = ''; state.paymentMethod = 'upi';
    await loadAll();
    showReceipt(result.order);
    toast('Order created. The kitchen has been notified.');
  } catch (error) { toast(error.message, 'error'); }
  finally { setBusy(button, false); }
}

function renderOrders() {
  const columns = [
    { key: 'new', title: 'Just arrived', detail: 'NEW TICKETS' },
    { key: 'preparing', title: 'In the kitchen', detail: 'IN PREPARATION' },
    { key: 'ready', title: 'Ready to serve', detail: 'READY FOR FLOOR' },
  ];
  const content = columns.map((column) => {
    const orders = state.orders.filter((order) => order.status === column.key);
    const cards = orders.map((order) => {
      const lines = (order.items || []).map((line) => `<div class="order-item-line"><span>${line.quantity} × ${escapeHTML(line.name)}</span><span>${money(line.line_total)}</span></div>`).join('');
      const next = column.key === 'new' ? 'preparing' : (column.key === 'preparing' ? 'ready' : 'served');
      const nextLabel = column.key === 'ready' ? 'Mark served' : (column.key === 'preparing' ? 'Mark ready' : 'Start preparing');
      return `<article class="order-card"><div class="order-card-top"><code>${escapeHTML(order.invoice_number)}</code>${statusPill(order.status)}</div><h4>${escapeHTML(order.customer_name || 'Walk-in guest')} · ${order.table_number ? `Table ${order.table_number}` : 'Takeaway'}</h4><p>${shortDate(order.created_at)} · ${order.items?.length || 0} menu line(s)</p><div class="order-items">${lines}</div><div class="order-card-foot"><strong>${money(order.total)}</strong><button data-order-status="${order.id}" data-next-status="${next}">${nextLabel} →</button></div></article>`;
    }).join('') || '<div class="empty-column">Nothing on this rail right now.</div>';
    return `<section class="order-column"><div class="order-column-head"><b>${column.title}</b><span>${String(orders.length).padStart(2, '0')}</span></div>${cards}</section>`;
  }).join('');
  const servedCount = state.orders.filter((order) => order.status === 'served').length;
  return `${pageHeading('SERVICE FLOW', 'Every order, in motion.', 'A simple kitchen-to-floor handoff. Move each ticket as service progresses.', '<button class="btn btn-dark btn-sm" data-view="pos">＋ &nbsp; New order</button>')}<div class="floor-summary"><span class="floor-stat"><b>${state.orders.filter((x) => x.status === 'new').length}</b> New tickets</span><span class="floor-stat"><b>${state.orders.filter((x) => x.status === 'preparing').length}</b> In kitchen</span><span class="floor-stat"><b>${state.orders.filter((x) => x.status === 'ready').length}</b> Ready to serve</span><span class="floor-stat"><b>${servedCount}</b> Served in history</span></div><div class="order-board">${content}</div>`;
}

function renderTables() {
  const counts = { available: 0, occupied: 0, reserved: 0 };
  state.tables.forEach((table) => counts[table.status] = (counts[table.status] || 0) + 1);
  const cards = state.tables.map((table) => {
    const label = table.status === 'available' ? 'Available' : table.status === 'occupied' ? 'Occupied' : 'Reserved';
    const action = table.status === 'occupied' ? '<button data-view="orders">View tickets ↗</button>' : `<button data-table-toggle="${table.id}" data-current="${table.status}">${table.status === 'reserved' ? 'Release table' : 'Reserve table'}</button>`;
    return `<article class="table-card ${table.status}"><div class="table-card-top"><div><div class="table-number">${String(table.number).padStart(2, '0')}</div><small>${table.seats} seats · ${escapeHTML(table.zone || 'Main hall')}</small></div>${statusPill(table.status === 'available' ? 'served' : table.status === 'occupied' ? 'preparing' : 'new')}</div><div class="table-graphic">⌑</div><div class="table-card-foot"><span style="font-size:8px;color:#8f9990">${label}</span>${action}</div></article>`;
  }).join('');
  return `${pageHeading('FLOOR PLAN', 'A place for everyone.', 'Keep an eye on the room and give every table a smooth experience.', `<span class="soft-pill">${state.tables.length} tables in service</span>`)}<div class="floor-summary"><span class="floor-stat"><b>${counts.available}</b> Available</span><span class="floor-stat"><b>${counts.occupied}</b> Occupied</span><span class="floor-stat"><b>${counts.reserved}</b> Reserved</span></div><div class="table-grid">${cards || '<div class="empty-column">No tables set up yet.</div>'}</div>`;
}

function renderMenu() {
  const cards = state.menu.map((item) => `<article class="panel menu-manage-card"><div class="menu-manage-art" style="background:${escapeHTML(item.color || '#e8edda')}">${escapeHTML(item.icon || '🍽️')}</div><div class="menu-manage-main"><b>${escapeHTML(item.name)}</b><small>${escapeHTML(item.category)} · ${escapeHTML(item.description || 'No description added')}</small><div class="menu-manage-foot"><strong>${money(item.price)}</strong><button class="mini-action" data-menu-toggle="${item.id}" data-available="${item.available}">${item.available ? '● Available' : '○ Hidden'}</button></div></div></article>`).join('');
  return `${pageHeading('YOUR MENU, YOUR SIGNATURE', 'The menu studio.', 'Keep your offering fresh, clear and ready for service.', '<button class="btn btn-dark btn-sm" id="add-menu-item">＋ &nbsp; Add menu item</button>')}<div class="floor-summary"><span class="floor-stat"><b>${state.menu.length}</b> Menu items</span><span class="floor-stat"><b>${state.categories.length}</b> Categories</span><span class="floor-stat"><b>${state.menu.filter((x) => x.available).length}</b> Available now</span></div><div class="menu-grid">${cards || '<div class="empty-column">Add your first menu item.</div>'}</div>`;
}

function renderInventory() {
  const low = state.inventory.filter((item) => item.is_low);
  const value = state.inventory.reduce((sum, item) => sum + Number(item.stock_value || 0), 0);
  const rows = state.inventory.map((item) => {
    const percent = Math.min(100, Number(item.quantity) / Math.max(Number(item.low_stock_threshold) * 3, 1) * 100);
    return `<tr><td><b>${escapeHTML(item.name)}</b><div style="font-size:8px;color:#a0a79e;margin-top:3px">${escapeHTML(item.unit)}</div></td><td><b>${Number(item.quantity).toLocaleString('en-IN')}</b> ${escapeHTML(item.unit)}<div class="stock-bar"><span class="${item.is_low ? 'low' : ''}" style="width:${percent}%"></span></div></td><td>${Number(item.low_stock_threshold).toLocaleString('en-IN')} ${escapeHTML(item.unit)}</td><td>${money(item.unit_cost)}</td><td>${item.is_low ? '<span class="pill pill-red">Reorder</span>' : '<span class="pill pill-green">Healthy</span>'}</td><td><button class="mini-action" data-restock="${item.id}">＋ Restock</button></td></tr>`;
  }).join('');
  return `${pageHeading('THE BACK OF HOUSE', 'Know what you have.', 'Ingredient levels, reorder signals and a little less guesswork.', '<button class="btn btn-dark btn-sm" id="add-inventory-item">＋ &nbsp; Add ingredient</button>')}<div class="inventory-summary"><article class="panel inventory-kpi"><small>INGREDIENTS TRACKED</small><b>${state.inventory.length}</b></article><article class="panel inventory-kpi"><small>NEED A REORDER</small><b style="color:${low.length ? 'var(--coral)' : 'var(--sage)'}">${low.length}</b></article><article class="panel inventory-kpi"><small>ESTIMATED STOCK VALUE</small><b>${money(value)}</b></article></div><section class="panel"><div class="panel-head"><div><h3>Ingredient register</h3><p>Stock updates when a menu recipe is linked to an order.</p></div><span class="soft-pill">${state.inventory.length} records</span></div><div class="customer-table-wrap"><table class="inventory-table"><thead><tr><th>INGREDIENT</th><th>ON HAND</th><th>REORDER AT</th><th>UNIT COST</th><th>HEALTH</th><th>ACTION</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No inventory items yet.</td></tr>'}</tbody></table></div></section>`;
}

function renderCustomers() {
  const rows = state.customers.map((customer) => `<tr><td><div class="customer-cell"><span class="customer-avatar">${initials(customer.name)}</span><span><b>${escapeHTML(customer.name)}</b><small>${escapeHTML(customer.email || customer.phone || 'No contact details')}</small></span></div></td><td>${escapeHTML(customer.phone || '—')}</td><td>${customer.visits || 0}</td><td class="amount-cell">${money(customer.total_spend)}</td><td>${customer.last_visit ? shortDate(customer.last_visit) : '—'}</td></tr>`).join('');
  return `${pageHeading('THE PEOPLE WHO COME BACK', 'Good to see you again.', 'A small memory of the people who make your restaurant.', '<button class="btn btn-dark btn-sm" id="add-customer">＋ &nbsp; Add customer</button>')}<div class="floor-summary"><span class="floor-stat"><b>${state.customers.length}</b> Guests in your book</span><span class="floor-stat"><b>${state.customers.filter((x) => Number(x.visits) > 1).length}</b> Returning guests</span><span class="floor-stat"><b>${money(state.customers.reduce((s, x) => s + Number(x.total_spend || 0), 0))}</b> Lifetime guest spend</span></div><section class="panel"><div class="panel-head"><div><h3>Guest book</h3><p>Customers and their recorded visits</p></div><span class="soft-pill">${state.customers.length} guests</span></div><div class="customer-table-wrap"><table class="inventory-table"><thead><tr><th>GUEST</th><th>PHONE</th><th>VISITS</th><th>TOTAL SPEND</th><th>LAST VISIT</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No customers yet.</td></tr>'}</tbody></table></div></section>`;
}

function renderInsights() {
  const analytics = state.analytics || { summary: {}, daily: [], categories: [], payment_methods: [] };
  const summary = analytics.summary || {};
  const categoryMax = Math.max(...(analytics.categories || []).map((x) => x.value), 1);
  const categories = (analytics.categories || []).map((cat) => `<div><div class="bar-row-top"><b>${escapeHTML(cat.name)}</b><span>${money(cat.value)}</span></div><div class="bar-track"><span style="width:${Math.max(2, cat.value / categoryMax * 100)}%"></span></div></div>`).join('') || '<div class="empty-column">Category insights will appear after paid orders.</div>';
  const methods = (analytics.payment_methods || []).map((method) => `<div class="bar-row-top"><b>${escapeHTML(method.name)}</b><span>${money(method.value)}</span></div>`).join('') || '<div class="empty-column">No payments recorded yet.</div>';
  return `${pageHeading('BEYOND THE BILL', 'Read between the numbers.', 'A useful view of what is happening — and a smart assistant to ask why.', '<button class="btn btn-outline btn-sm" id="export-report">↓ &nbsp; Export sales CSV</button>')}<div class="insight-metrics"><article class="panel insight-metric"><small>PAID REVENUE · 7 DAYS</small><b>${money(summary.revenue)}</b></article><article class="panel insight-metric"><small>PAID ORDERS</small><b>${summary.paid_orders || 0}</b></article><article class="panel insight-metric"><small>AVERAGE ORDER VALUE</small><b>${money(summary.average_order)}</b></article></div><div class="insights-grid"><div><section class="panel"><div class="panel-head"><div><h3>Revenue over time</h3><p>Paid orders · recent seven days</p></div><span class="pill pill-sage">LIVE DATA</span></div><div class="panel-body"><div class="chart-wrap" style="height:220px"><canvas id="insights-chart"></canvas></div></div></section><section class="panel" style="margin-top:14px"><div class="panel-head"><div><h3>Where sales are coming from</h3><p>Revenue by menu category</p></div></div><div class="panel-body"><div class="bar-list">${categories}</div></div></section><section class="panel" style="margin-top:14px"><div class="panel-head"><div><h3>Payment mix</h3><p>Recorded paid transactions</p></div></div><div class="panel-body"><div class="bar-list">${methods}</div></div></section></div><aside><div class="assistant-card"><div class="assistant-heading"><span class="assistant-spark">✳</span><span><b>DineFlow intelligence</b><small>YOUR DATA, IN PLAIN LANGUAGE</small></span></div><div class="assistant-intro">Ask better questions.<br /><em style="font-family:Georgia,serif;color:var(--lime);font-weight:400">Find better answers.</em></div><p class="assistant-copy">Explore your orders, menu performance and stock position. Answers are grounded in your stored restaurant data.</p><div class="suggestion-chips"><button class="suggestion-chip" data-ask="What were my sales over the last 30 days?">Revenue snapshot</button><button class="suggestion-chip" data-ask="Which menu items are selling best?">Best sellers</button><button class="suggestion-chip" data-ask="Which ingredients are low in stock?">Stock check</button></div><div id="assistant-response" class="assistant-response hidden"></div><form class="assistant-form" id="assistant-form"><input id="assistant-question" placeholder="Ask about your restaurant…" required /><button type="submit" aria-label="Ask assistant">↗</button></form><div class="assistant-foot">${state.dashboard?.ai_mode === 'openai' ? '✳ AI MODEL CONNECTED · LIVE MONGODB DATA' : '✳ SMART INSIGHTS MODE · NO API KEY REQUIRED'}</div></div><section class="panel export-panel" style="margin-top:14px"><div><b>Take your numbers with you.</b><small>Export up to 1,000 recent invoices as CSV.</small></div><button class="btn btn-lime btn-sm" id="export-report">Download ↗</button></section></aside></div>`;
}

function openModal(title, body, footer = '') {
  $('#modal-root').innerHTML = `<div class="modal-backdrop" data-close-modal="true"><div class="modal-card" role="dialog" aria-modal="true"><div class="modal-head"><h3>${title}</h3><button class="modal-close" data-close-modal="true" aria-label="Close">×</button></div><div class="modal-body">${body}${footer}</div></div></div>`;
}

function closeModal() { $('#modal-root').innerHTML = ''; }

function showReceipt(order) {
  const itemRows = (order.items || []).map((line) => `<tr><td>${escapeHTML(line.name)}<br /><small>${line.quantity} × ${money(line.price)}</small></td><td>${money(line.line_total)}</td></tr>`).join('');
  const date = shortDate(order.created_at);
  const restaurant = escapeHTML(state.restaurant);
  const receipt = `<div class="receipt" id="receipt-print"><div class="receipt-brand"><h2>${restaurant}</h2><p>RESTAURANT BILLING · DEMO RECEIPT</p><p>Thank you for dining with us.</p></div><div class="receipt-meta"><span><b>Invoice</b><br />${escapeHTML(order.invoice_number)}</span><span><b>Date</b><br />${escapeHTML(date)}</span><span><b>Customer</b><br />${escapeHTML(order.customer_name || 'Walk-in')}</span><span><b>Table</b><br />${order.table_number || 'Takeaway'}</span></div><table class="receipt-table"><thead><tr><th>ITEM</th><th>AMOUNT</th></tr></thead><tbody>${itemRows}</tbody></table><div class="receipt-total"><div><span>Subtotal</span><b>${money(order.subtotal)}</b></div><div><span>Discount</span><b>−${money(order.discount_amount)}</b></div><div><span>Tax (${order.tax_rate || 5}%)</span><b>${money(order.tax_amount)}</b></div><div class="grand"><span>Total</span><b>${money(order.total)}</b></div></div><div style="font-size:9px;margin-top:10px;text-align:right">Payment: ${escapeHTML((order.payment_method || 'pending').toUpperCase())} · ${escapeHTML(order.payment_status || 'pending').toUpperCase()}</div><div class="receipt-thanks">Good food. Good people. Come back soon.</div></div>`;
  openModal('Your bill is ready', receipt, `<div class="form-actions"><button class="btn btn-outline" data-close-modal="true">Close</button><button class="btn btn-dark" id="print-receipt">Print receipt ↗</button></div>`);
}

function modalFormField(label, name, placeholder, type = 'text', value = '', required = true) {
  return `<div class="form-field"><label for="field-${name}">${label}</label><input id="field-${name}" name="${name}" type="${type}" placeholder="${placeholder}" value="${escapeHTML(value)}" ${required ? 'required' : ''} /></div>`;
}

function recipeRow() {
  const options = state.inventory.map((item) => `<option value="${item.id}">${escapeHTML(item.name)} (${escapeHTML(item.unit)})</option>`).join('');
  return `<div class="recipe-row"><select class="recipe-ingredient"><option value="">Choose ingredient</option>${options}</select><input class="recipe-quantity" type="number" min="0.001" step="0.001" placeholder="Qty / serving" /><button type="button" class="recipe-remove" aria-label="Remove ingredient">×</button></div>`;
}

function showMenuModal() {
  openModal('Add to the menu', `<form id="menu-form"><div class="form-grid">${modalFormField('ITEM NAME', 'name', 'e.g. House special')}${modalFormField('CATEGORY', 'category', 'e.g. Mains')}${modalFormField('PRICE (₹)', 'price', '299', 'number')}${modalFormField('ICON / EMOJI', 'icon', '🍽️', 'text', '🍽️')}<div class="form-field full"><label for="field-description">DESCRIPTION</label><textarea id="field-description" name="description" placeholder="A short line about the dish…"></textarea></div><div class="form-field full"><label>RECIPE USE · OPTIONAL</label><p class="muted" style="font-size:8px;margin:0 0 8px">Link ingredients and quantity used per serving. Stock will deduct when this item is ordered.</p><div id="recipe-rows">${state.inventory.length ? recipeRow() : '<small class="muted">Add ingredients in Inventory first to link a recipe.</small>'}</div><button class="text-link" id="add-recipe-row" type="button">＋ Add another ingredient</button></div></div><div class="form-actions"><button type="button" class="btn btn-outline" data-close-modal="true">Cancel</button><button class="btn btn-dark" type="submit">Save menu item ↗</button></div></form>`);
}

function showInventoryModal() {
  openModal('Add an ingredient', `<form id="inventory-form"><div class="form-grid">${modalFormField('INGREDIENT NAME', 'name', 'e.g. Fresh basil')}${modalFormField('UNIT', 'unit', 'kg / litre / pcs', 'text', 'kg')}${modalFormField('CURRENT QUANTITY', 'quantity', '10', 'number')}${modalFormField('REORDER THRESHOLD', 'low_stock_threshold', '2', 'number')}${modalFormField('UNIT COST (₹)', 'unit_cost', '0', 'number')}</div><div class="form-actions"><button type="button" class="btn btn-outline" data-close-modal="true">Cancel</button><button class="btn btn-dark" type="submit">Add ingredient ↗</button></div></form>`);
}

function showRestockModal(id) {
  const item = state.inventory.find((x) => x.id === id);
  if (!item) return;
  openModal(`Restock ${escapeHTML(item.name)}`, `<p class="muted" style="font-size:10px;margin-top:0">On hand: <b>${item.quantity} ${escapeHTML(item.unit)}</b></p><form id="restock-form" data-id="${id}"><div class="form-grid">${modalFormField(`ADD QUANTITY (${escapeHTML(item.unit)})`, 'quantity', 'e.g. 5', 'number')}${modalFormField('NOTE', 'note', 'Supplier delivery / stock received', 'text', 'Stock received', false)}</div><div class="form-actions"><button type="button" class="btn btn-outline" data-close-modal="true">Cancel</button><button class="btn btn-dark" type="submit">Update stock ↗</button></div></form>`);
}

function showCustomerModal() {
  openModal('Add a guest', `<form id="customer-form"><div class="form-grid">${modalFormField('FULL NAME', 'name', 'Guest name')}${modalFormField('PHONE', 'phone', '+91…', 'tel', '', false)}${modalFormField('EMAIL', 'email', 'guest@example.com', 'email', '', false)}</div><div class="form-actions"><button type="button" class="btn btn-outline" data-close-modal="true">Cancel</button><button class="btn btn-dark" type="submit">Save guest ↗</button></div></form>`);
}

async function exportCSV(button) {
  try {
    setBusy(button, true, 'Preparing…');
    const response = await fetch('/api/reports/sales.csv', { headers: { Authorization: `Bearer ${state.token}` } });
    if (!response.ok) throw new Error('Could not export report');
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'dineflow-sales.csv'; anchor.click(); URL.revokeObjectURL(url);
    toast('Sales report downloaded.');
  } catch (error) { toast(error.message, 'error'); }
  finally { setBusy(button, false); }
}

async function askAssistant(question) {
  const responseBox = $('#assistant-response');
  responseBox.classList.remove('hidden');
  responseBox.textContent = 'Looking across your live restaurant data…';
  try {
    const result = await api('/api/assistant', { method: 'POST', body: JSON.stringify({ question }) });
    responseBox.textContent = result.answer;
    const foot = $('.assistant-foot');
    if (foot) foot.textContent = result.mode === 'openai' ? '✳ AI MODEL CONNECTED · LIVE MONGODB DATA' : '✳ SMART INSIGHTS MODE · LIVE MONGODB DATA';
  } catch (error) { responseBox.textContent = error.message; }
}

// Event delegation keeps the interface lightweight and dependency-free.
document.addEventListener('click', async (event) => {
  const target = event.target.closest('button');
  if (!target) {
    if (event.target.matches('[data-close-modal="true"]')) closeModal();
    return;
  }
  if (target.dataset.view) { navigate(target.dataset.view); return; }
  if (target.dataset.posCategory) { state.posCategory = target.dataset.posCategory; renderCurrent(); return; }
  if (target.dataset.addId) { addToCart(target.dataset.addId); return; }
  if (target.dataset.cartId && target.dataset.cartChange) { changeCart(target.dataset.cartId, Number(target.dataset.cartChange)); return; }
  if (target.id === 'clear-cart') { state.cart = []; renderCurrent(); return; }
  if (target.id === 'checkout-button') { await checkout(target); return; }
  if (target.dataset.orderStatus) {
    try { await api(`/api/orders/${target.dataset.orderStatus}/status`, { method: 'PATCH', body: JSON.stringify({ status: target.dataset.nextStatus }) }); await loadAll(); toast(`Order moved to ${target.dataset.nextStatus}.`); }
    catch (error) { toast(error.message, 'error'); }
    return;
  }
  if (target.dataset.tableToggle) {
    const nextStatus = target.dataset.current === 'reserved' ? 'available' : 'reserved';
    try { await api(`/api/tables/${target.dataset.tableToggle}?status=${nextStatus}`, { method: 'PATCH' }); await loadAll(); toast(`Table ${nextStatus}.`); }
    catch (error) { toast(error.message, 'error'); }
    return;
  }
  if (target.dataset.menuToggle) {
    const available = target.dataset.available !== 'true';
    try { await api(`/api/menu/${target.dataset.menuToggle}`, { method: 'PATCH', body: JSON.stringify({ available }) }); await loadAll(); toast(available ? 'Menu item is available.' : 'Menu item hidden from POS.'); }
    catch (error) { toast(error.message, 'error'); }
    return;
  }
  if (target.id === 'add-menu-item') { showMenuModal(); return; }
  if (target.id === 'add-recipe-row') { $('#recipe-rows')?.insertAdjacentHTML('beforeend', recipeRow()); return; }
  if (target.classList.contains('recipe-remove')) { target.closest('.recipe-row')?.remove(); return; }
  if (target.id === 'add-inventory-item') { showInventoryModal(); return; }
  if (target.id === 'add-customer') { showCustomerModal(); return; }
  if (target.dataset.restock) { showRestockModal(target.dataset.restock); return; }
  if (target.id === 'export-report') { await exportCSV(target); return; }
  if (target.dataset.ask) { await askAssistant(target.dataset.ask); return; }
  if (target.dataset.closeModal === 'true') { closeModal(); return; }
  if (target.id === 'print-receipt') { window.print(); return; }
  if (target.id === 'refresh-button') { await loadAll(); toast('Workspace refreshed.'); return; }
  if (target.id === 'mobile-menu') { $('#sidebar').classList.add('open'); return; }
  if (target.id === 'mobile-close') { $('#sidebar').classList.remove('open'); return; }
  if (target.id === 'top-avatar' || target.id === 'profile-button') { logout(); return; }
  if (target.id === 'toggle-password') {
    const input = $('#login-password'); input.type = input.type === 'password' ? 'text' : 'password'; return;
  }
  if (target.id === 'copy-demo') {
    try { await navigator.clipboard.writeText('admin@dineflow.demo\nDineFlow@2026!'); toast('Demo credentials copied.'); } catch { toast('Credentials are already filled in the sign-in form.'); }
  }
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'pos-search') {
    state.posSearch = event.target.value;
    const filtered = state.menu.filter((item) => (state.posCategory === 'All' || item.category === state.posCategory) && (item.name.toLowerCase().includes(state.posSearch.toLowerCase()) || item.description?.toLowerCase().includes(state.posSearch.toLowerCase())) && item.available);
    const grid = $('#product-grid');
    if (grid) grid.innerHTML = filtered.map((item) => `<button class="product-card" data-add-id="${item.id}"><div class="product-art" style="background:${escapeHTML(item.color || '#e8edda')}">${escapeHTML(item.icon || '🍽️')}${item.popular ? '<span class="product-popular">HOUSE FAVOURITE</span>' : ''}</div><b>${escapeHTML(item.name)}</b><small>${escapeHTML(item.category)}</small><div class="product-card-foot"><strong>${money(item.price)}</strong><span class="add-circle">+</span></div></button>`).join('') || '<div class="empty-column">No available items in this category.</div>';
  }
});

document.addEventListener('change', (event) => {
  if (event.target.id === 'order-table') state.orderTable = event.target.value;
  if (event.target.id === 'order-payment') state.paymentMethod = event.target.value;
  if (event.target.id === 'order-discount') {
    state.discount = Math.max(0, Math.min(100, Number(event.target.value || 0)));
    const tableValue = $('#order-table')?.value || state.orderTable;
    const customerValue = $('#order-customer')?.value || state.customerName;
    const phoneValue = $('#order-phone')?.value || state.customerPhone;
    const paymentValue = $('#order-payment')?.value || state.paymentMethod;
    state.orderTable = tableValue; state.customerName = customerValue; state.customerPhone = phoneValue; state.paymentMethod = paymentValue;
    renderCurrent();
  }
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'order-customer') state.customerName = event.target.value;
  if (event.target.id === 'order-phone') state.customerPhone = event.target.value;
});

document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (form.id === 'login-form') {
    event.preventDefault();
    $('#login-error').textContent = '';
    const button = $('.login-submit', form);
    try { setBusy(button, true, 'Opening workspace…'); await login($('#login-email').value.trim(), $('#login-password').value); }
    catch (error) { $('#login-error').textContent = error.message; }
    finally { setBusy(button, false); }
    return;
  }
  if (form.id === 'menu-form') {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    data.price = Number(data.price); data.icon = data.icon || '🍽️';
    data.recipe = $$('.recipe-row', form).map((row) => ({ inventory_id: $('.recipe-ingredient', row).value, quantity: Number($('.recipe-quantity', row).value) })).filter((part) => part.inventory_id && part.quantity > 0);
    try { await api('/api/menu', { method: 'POST', body: JSON.stringify(data) }); closeModal(); await loadAll(); toast('Menu item added.'); }
    catch (error) { toast(error.message, 'error'); }
    return;
  }
  if (form.id === 'inventory-form') {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    ['quantity', 'low_stock_threshold', 'unit_cost'].forEach((key) => data[key] = Number(data[key] || 0));
    try { await api('/api/inventory', { method: 'POST', body: JSON.stringify(data) }); closeModal(); await loadAll(); toast('Ingredient added to inventory.'); }
    catch (error) { toast(error.message, 'error'); }
    return;
  }
  if (form.id === 'restock-form') {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries()); data.quantity = Number(data.quantity);
    try { await api(`/api/inventory/${form.dataset.id}/restock`, { method: 'POST', body: JSON.stringify(data) }); closeModal(); await loadAll(); toast('Stock quantity updated.'); }
    catch (error) { toast(error.message, 'error'); }
    return;
  }
  if (form.id === 'customer-form') {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    try { await api('/api/customers', { method: 'POST', body: JSON.stringify(data) }); closeModal(); await loadAll(); toast('Guest added to your book.'); }
    catch (error) { toast(error.message, 'error'); }
    return;
  }
  if (form.id === 'assistant-form') {
    event.preventDefault();
    const question = $('#assistant-question').value.trim();
    if (question) { $('#assistant-question').value = ''; await askAssistant(question); }
  }
});

async function boot() {
  try {
    if (!state.token) {
      showLogin();
      try { await api('/api/health'); } catch { /* the sign-in screen remains useful if the API is not ready */ }
      return;
    }
    const result = await api('/api/auth/me');
    state.user = result.user;
    showApp();
    await loadAll();
  } catch {
    logout(false);
  }
}

window.addEventListener('resize', () => {
  if (state.view === 'dashboard') drawRevenueChart(state.dashboard?.chart || [], $('#revenue-chart'));
  if (state.view === 'insights') drawRevenueChart(state.analytics?.daily || [], $('#insights-chart'));
});

boot();
