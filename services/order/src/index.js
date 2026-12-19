'use strict';

const crypto = require('crypto');
const express = require('express');
const logger = require('./logger');
const { createRedis } = require('./redis');
const { createApp, asyncHandler, httpError, addErrorHandlers, start } = require('./server');

const PORT = Number(process.env.PORT || 3003);
const CART_URL = (process.env.CART_URL || 'http://localhost:3002').replace(/\/+$/, '');
const PRODUCT_CATALOG_URL = (process.env.PRODUCT_CATALOG_URL || 'http://localhost:3001').replace(/\/+$/, '');
const UPSTREAM_TIMEOUT_MS = Number(process.env.UPSTREAM_TIMEOUT_MS || 5000);
const ORDER_HISTORY_LIMIT = 50;

const SESSION_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;

// order:<id> holds the order JSON; orders:session:<sessionId> is a list of
// order ids, newest first.
const orderKey = (id) => `order:${id}`;
const sessionOrdersKey = (sessionId) => `orders:session:${sessionId}`;

const redis = createRedis();

// Calls another service and returns { status, body }. Network errors and
// timeouts become a 502 so the caller sees which dependency failed.
async function callService(name, url, options = {}) {
  let res;
  try {
    res = await fetch(url, { ...options, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  } catch (err) {
    logger.error('upstream request failed', { upstream: name, url, err: err.message });
    throw httpError(502, `${name} service unavailable`);
  }
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

function toCents(amount) {
  return Math.round(amount * 100);
}

const app = createApp();
app.use(express.json({ limit: '10kb' }));

app.post('/api/orders', asyncHandler(async (req, res) => {
  const { sessionId } = req.body || {};
  if (typeof sessionId !== 'string' || !SESSION_ID_RE.test(sessionId)) {
    throw httpError(400, 'sessionId is required');
  }
  const sid = encodeURIComponent(sessionId);

  const cart = await callService('cart', `${CART_URL}/api/cart/${sid}`);
  if (cart.status !== 200) throw httpError(502, 'cart service returned an error');
  const cartItems = cart.body.items || [];
  if (!cartItems.length) throw httpError(400, 'Cart is empty');

  // Prices always come from the catalog, never from the client or the cart.
  const products = await Promise.all(cartItems.map((item) =>
    callService('product-catalog', `${PRODUCT_CATALOG_URL}/api/products/${encodeURIComponent(item.productId)}`)));

  const items = cartItems.map((item, i) => {
    const { status, body: product } = products[i];
    if (status === 404) throw httpError(409, `Product ${item.productId} is no longer available`);
    if (status !== 200) throw httpError(502, 'product-catalog service returned an error');
    const priceCents = toCents(product.price);
    return {
      productId: product.id,
      name: product.name,
      imageUrl: product.imageUrl,
      price: priceCents / 100,
      qty: item.qty,
      lineTotal: (priceCents * item.qty) / 100,
    };
  });

  const order = {
    id: crypto.randomUUID(),
    sessionId,
    status: 'confirmed',
    items,
    itemCount: items.reduce((n, item) => n + item.qty, 0),
    total: items.reduce((cents, item) => cents + toCents(item.lineTotal), 0) / 100,
    currency: 'USD',
    createdAt: new Date().toISOString(),
  };

  await redis.multi()
    .set(orderKey(order.id), JSON.stringify(order))
    .lPush(sessionOrdersKey(sessionId), order.id)
    .exec();
  logger.info('order created', { orderId: order.id, itemCount: order.itemCount, total: order.total });

  // The order is already saved. If clearing the cart fails, log it and still
  // report success rather than failing the checkout.
  try {
    const cleared = await callService('cart', `${CART_URL}/api/cart/${sid}`, { method: 'DELETE' });
    if (cleared.status !== 200) throw new Error(`status ${cleared.status}`);
  } catch (err) {
    logger.warn('failed to clear cart after order', { orderId: order.id, err: err.message });
  }

  res.status(201).json(order);
}));

app.get('/api/orders/:sessionId', asyncHandler(async (req, res) => {
  const { sessionId } = req.params;
  if (!SESSION_ID_RE.test(sessionId)) throw httpError(400, 'Invalid sessionId');

  const ids = await redis.lRange(sessionOrdersKey(sessionId), 0, ORDER_HISTORY_LIMIT - 1);
  const values = ids.length ? await redis.mGet(ids.map(orderKey)) : [];
  const orders = values.filter(Boolean).map((v) => JSON.parse(v));

  res.json({ sessionId, orders });
}));

addErrorHandlers(app);

async function main() {
  await redis.connect();
  start(app, {
    port: PORT,
    onShutdown: async () => {
      if (redis.isOpen) await redis.quit();
    },
  });
}

main().catch((err) => {
  logger.error('startup failed', { err: err.message, stack: err.stack });
  process.exit(1);
});
