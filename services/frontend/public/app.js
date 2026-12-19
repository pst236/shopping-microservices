(() => {
  'use strict';

  // ---------- Session ----------
  // crypto.randomUUID() needs a secure context (HTTPS or localhost), and the
  // demo may be served over plain HTTP from a load balancer, so build the id
  // from getRandomValues, which works everywhere.
  const SESSION_KEY = 'shop.sessionId';
  const SESSION_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;

  function getSessionId() {
    let id = null;
    try { id = localStorage.getItem(SESSION_KEY); } catch { /* storage disabled */ }
    if (!id || !SESSION_ID_RE.test(id)) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      try { localStorage.setItem(SESSION_KEY, id); } catch { /* storage disabled */ }
    }
    return id;
  }

  const sessionId = getSessionId();
  const sid = encodeURIComponent(sessionId);

  // ---------- Helpers ----------
  const $ = (id) => document.getElementById(id);
  const appEl = $('app');

  const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);
  const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const money = (n) => currency.format(n);
  const date = (iso) => new Date(iso).toLocaleString();

  async function api(path, options = {}) {
    const res = await fetch(path, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    });
    let body = null;
    try { body = await res.json(); } catch { /* empty or non-JSON body */ }
    if (!res.ok) throw new Error((body && body.error) || `Request failed (${res.status})`);
    return body;
  }

  const Api = {
    products: () => api('/api/products').then((b) => b.products),
    product: (id) => api(`/api/products/${encodeURIComponent(id)}`),
    search: (q) => api(`/api/products/search?q=${encodeURIComponent(q)}`),
    cart: () => api(`/api/cart/${sid}`),
    addToCart: (productId, qty) => api(`/api/cart/${sid}/items`, { method: 'POST', body: JSON.stringify({ productId, qty }) }),
    removeFromCart: (productId) => api(`/api/cart/${sid}/items/${encodeURIComponent(productId)}`, { method: 'DELETE' }),
    checkout: () => api('/api/orders', { method: 'POST', body: JSON.stringify({ sessionId }) }),
    orders: () => api(`/api/orders/${sid}`).then((b) => b.orders),
  };

  // The catalog is small, so the cart page reads names and prices from a
  // cached copy of the full list.
  let productCache = null;
  async function productMap() {
    if (!productCache) {
      const products = await Api.products();
      productCache = new Map(products.map((p) => [p.id, p]));
    }
    return productCache;
  }

  function updateCartCount(cart) {
    const count = cart.items.reduce((n, item) => n + item.qty, 0);
    $('cart-count').textContent = String(count);
  }

  let toastTimer;
  function toast(message, isError = false) {
    const el = $('toast');
    el.textContent = message;
    el.classList.toggle('error', isError);
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2500);
  }

  // ---------- Views (each returns an HTML string) ----------
  function productCard(p) {
    const url = `#/product/${encodeURIComponent(p.id)}`;
    return `
      <article class="card">
        <a class="card-link" href="${url}">
          <img src="${esc(p.imageUrl)}" alt="${esc(p.name)}" loading="lazy" width="480" height="360">
          <div class="card-body">
            <h3>${esc(p.name)}</h3>
            <p class="muted">${esc(p.category)}${p.score !== undefined ? ` · <span class="score">match ${Math.round(p.score * 100)}%</span>` : ''}</p>
          </div>
        </a>
        <div class="card-footer">
          <span class="price">${money(p.price)}</span>
          <button type="button" data-action="add" data-id="${esc(p.id)}">Add to cart</button>
        </div>
      </article>`;
  }

  const grid = (products) => `<div class="grid">${products.map(productCard).join('')}</div>`;

  async function homeView() {
    const products = [...(await productMap()).values()];
    return `
      <div class="page-head"><h1>All products</h1><span class="muted">${products.length} items</span></div>
      ${grid(products)}`;
  }

  async function searchView([, rawQuery]) {
    const query = decodeURIComponent(rawQuery);
    $('search-input').value = query;
    const result = await Api.search(query);
    const head = `
      <div class="page-head">
        <h1>Results for “${esc(query)}”</h1>
        <span class="muted">${result.count} found · ${result.tookMs} ms on the server</span>
      </div>`;
    if (!result.products.length) {
      return `${head}<div class="panel empty"><p>No products matched.</p><a href="#/">Browse all products</a></div>`;
    }
    return head + grid(result.products);
  }

  async function productView([, rawId]) {
    const p = await Api.product(decodeURIComponent(rawId));
    return `
      <a class="back" href="#/">← Back to products</a>
      <div class="detail">
        <img src="${esc(p.imageUrl)}" alt="${esc(p.name)}" width="480" height="360">
        <div>
          <div class="category">${esc(p.category)}</div>
          <h1>${esc(p.name)}</h1>
          <p>${esc(p.description)}</p>
          <div class="price">${money(p.price)}</div>
          <div class="buy-row">
            <label for="qty" class="muted">Qty</label>
            <input id="qty" type="number" min="1" max="99" value="1">
            <button type="button" class="large" data-action="add" data-id="${esc(p.id)}" data-use-qty="1">Add to cart</button>
          </div>
        </div>
      </div>`;
  }

  async function cartView() {
    const [cart, products] = await Promise.all([Api.cart(), productMap()]);
    updateCartCount(cart);
    if (!cart.items.length) {
      return `
        <h1>Your cart</h1>
        <div class="panel empty"><p>Your cart is empty.</p><a href="#/">Continue shopping</a></div>`;
    }

    let subtotal = 0;
    const lines = cart.items.map((item) => {
      const p = products.get(item.productId);
      if (!p) {
        return `
          <div class="line">
            <div></div>
            <div><div class="name">Unavailable product</div><div class="muted">ID ${esc(item.productId)}</div></div>
            <div></div>
            <button type="button" class="link" data-action="remove" data-id="${esc(item.productId)}">Remove</button>
          </div>`;
      }
      const lineTotal = p.price * item.qty;
      subtotal += lineTotal;
      return `
        <div class="line">
          <img src="${esc(p.imageUrl)}" alt="" loading="lazy">
          <div>
            <a class="name" href="#/product/${encodeURIComponent(p.id)}">${esc(p.name)}</a>
            <div class="muted">${money(p.price)} each ·
              <button type="button" class="link" data-action="remove" data-id="${esc(p.id)}">Remove</button>
            </div>
          </div>
          <div class="qty">
            <button type="button" class="secondary" data-action="dec" data-id="${esc(p.id)}" aria-label="Decrease quantity">−</button>
            <span>${item.qty}</span>
            <button type="button" class="secondary" data-action="inc" data-id="${esc(p.id)}" aria-label="Increase quantity">+</button>
          </div>
          <div class="total">${money(lineTotal)}</div>
        </div>`;
    }).join('');

    return `
      <h1>Your cart</h1>
      <div class="panel">
        ${lines}
        <div class="summary">
          <span class="muted">Subtotal</span>
          <span class="amount">${money(subtotal)}</span>
          <button type="button" class="large" data-action="checkout">Checkout</button>
        </div>
      </div>
      <p class="muted">Prices are confirmed with the catalog at checkout.</p>`;
  }

  function orderItems(order) {
    return `<ul class="order-items">${order.items.map((item) => `
      <li><span>${item.qty} × ${esc(item.name)}</span><span>${money(item.lineTotal)}</span></li>`).join('')}
    </ul>`;
  }

  let lastOrder = null; // set at checkout so the confirmation page skips a fetch

  async function confirmationView([, rawId]) {
    const id = decodeURIComponent(rawId);
    const order = lastOrder && lastOrder.id === id
      ? lastOrder
      : (await Api.orders()).find((o) => o.id === id);
    if (!order) return `<div class="panel empty"><p>Order not found.</p><a href="#/orders">View order history</a></div>`;
    return `
      <div class="panel">
        <div class="confirm">
          <div class="check" aria-hidden="true">✓</div>
          <h1>Thank you for your order</h1>
          <p class="muted">Order <code>${esc(order.id)}</code> · ${date(order.createdAt)}</p>
        </div>
        ${orderItems(order)}
        <div class="summary"><span class="muted">Total</span><span class="amount">${money(order.total)}</span></div>
      </div>
      <p><a href="#/">Continue shopping</a> · <a href="#/orders">Order history</a></p>`;
  }

  async function ordersView() {
    const orders = await Api.orders();
    if (!orders.length) {
      return `
        <h1>Order history</h1>
        <div class="panel empty"><p>No orders yet.</p><a href="#/">Start shopping</a></div>`;
    }
    return `
      <div class="page-head"><h1>Order history</h1><span class="muted">${orders.length} orders</span></div>
      ${orders.map((order) => `
        <section class="panel order">
          <div class="order-head">
            <div>
              <a href="#/orders/${encodeURIComponent(order.id)}"><code>${esc(order.id.slice(0, 8))}</code></a>
              <span class="muted"> · ${date(order.createdAt)} · ${order.itemCount} items</span>
            </div>
            <strong>${money(order.total)}</strong>
          </div>
          ${orderItems(order)}
        </section>`).join('')}`;
  }

  // ---------- Router ----------
  const ROUTES = [
    [/^#?\/?$/, homeView],
    [/^#\/search\/(.+)$/, searchView],
    [/^#\/product\/([^/]+)$/, productView],
    [/^#\/cart$/, cartView],
    [/^#\/orders$/, ordersView],
    [/^#\/orders\/([^/]+)$/, confirmationView],
  ];

  let renderSeq = 0; // ignore results from navigations that were superseded

  async function render() {
    const seq = ++renderSeq;
    const hash = location.hash || '#/';
    if (!hash.startsWith('#/search/')) $('search-input').value = '';

    const route = ROUTES.find(([re]) => re.test(hash));
    let html;
    try {
      html = route
        ? await route[1](hash.match(route[0]))
        : '<div class="panel empty"><p>Page not found.</p><a href="#/">Go home</a></div>';
    } catch (err) {
      html = `<div class="panel error"><p>${esc(err.message)}</p><button type="button" class="secondary" data-action="retry">Try again</button></div>`;
    }
    if (seq !== renderSeq) return;
    appEl.innerHTML = html;
  }

  function navigate(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }

  // ---------- Events ----------
  $('search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('search-input').value.trim();
    navigate(q ? `#/search/${encodeURIComponent(q)}` : '#/');
  });

  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const { action, id } = btn.dataset;
    btn.disabled = true;
    try {
      if (action === 'add') {
        const qtyInput = $('qty');
        const qty = btn.dataset.useQty && qtyInput ? Math.min(99, Math.max(1, parseInt(qtyInput.value, 10) || 1)) : 1;
        updateCartCount(await Api.addToCart(id, qty));
        toast(qty > 1 ? `Added ${qty} to cart` : 'Added to cart');
      } else if (action === 'inc' || action === 'dec') {
        updateCartCount(await Api.addToCart(id, action === 'inc' ? 1 : -1));
        await render();
      } else if (action === 'remove') {
        updateCartCount(await Api.removeFromCart(id));
        await render();
      } else if (action === 'checkout') {
        btn.textContent = 'Placing order…';
        lastOrder = await Api.checkout();
        $('cart-count').textContent = '0';
        navigate(`#/orders/${encodeURIComponent(lastOrder.id)}`);
      } else if (action === 'retry') {
        await render();
      }
    } catch (err) {
      toast(err.message, true);
      if (action === 'checkout') btn.textContent = 'Checkout';
    } finally {
      btn.disabled = false;
    }
  });

  window.addEventListener('hashchange', () => {
    render().then(() => window.scrollTo(0, 0));
  });

  // ---------- Init ----------
  $('session-id').textContent = sessionId;
  render();
  Api.cart().then(updateCartCount).catch(() => { /* badge stays at 0 */ });
})();
