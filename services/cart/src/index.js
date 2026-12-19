'use strict';

const express = require('express');
const logger = require('./logger');
const { createRedis } = require('./redis');
const { createApp, asyncHandler, httpError, addErrorHandlers, start } = require('./server');

const PORT = Number(process.env.PORT || 3002);
const CART_TTL_SECONDS = Number(process.env.CART_TTL_SECONDS || 7 * 24 * 3600);
const MAX_QTY_PER_ITEM = 99;

const SESSION_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const PRODUCT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

// One Redis hash per cart: field = productId, value = quantity.
const cartKey = (sessionId) => `cart:${sessionId}`;

const redis = createRedis();

function sessionIdParam(req) {
  const { sessionId } = req.params;
  if (!SESSION_ID_RE.test(sessionId)) throw httpError(400, 'Invalid sessionId');
  return sessionId;
}

async function readCart(sessionId) {
  const fields = await redis.hGetAll(cartKey(sessionId));
  const items = Object.entries(fields)
    .map(([productId, qty]) => ({ productId, qty: Number(qty) }))
    .sort((a, b) => a.productId.localeCompare(b.productId, undefined, { numeric: true }));
  return { sessionId, items };
}

const app = createApp();
app.use(express.json({ limit: '10kb' }));

app.get('/api/cart/:sessionId', asyncHandler(async (req, res) => {
  res.json(await readCart(sessionIdParam(req)));
}));

// Adds qty to the item's quantity. A negative qty decrements; the item is
// removed when its quantity reaches zero.
app.post('/api/cart/:sessionId/items', asyncHandler(async (req, res) => {
  const sessionId = sessionIdParam(req);
  const { productId, qty = 1 } = req.body || {};
  if (typeof productId !== 'string' || !PRODUCT_ID_RE.test(productId)) {
    throw httpError(400, 'productId must be a non-empty string');
  }
  if (!Number.isInteger(qty) || qty === 0 || Math.abs(qty) > MAX_QTY_PER_ITEM) {
    throw httpError(400, `qty must be a non-zero integer between -${MAX_QTY_PER_ITEM} and ${MAX_QTY_PER_ITEM}`);
  }

  const key = cartKey(sessionId);
  const newQty = await redis.hIncrBy(key, productId, qty);
  if (newQty <= 0) await redis.hDel(key, productId);
  else if (newQty > MAX_QTY_PER_ITEM) await redis.hSet(key, productId, MAX_QTY_PER_ITEM);
  await redis.expire(key, CART_TTL_SECONDS);

  res.json(await readCart(sessionId));
}));

app.delete('/api/cart/:sessionId/items/:productId', asyncHandler(async (req, res) => {
  const sessionId = sessionIdParam(req);
  await redis.hDel(cartKey(sessionId), req.params.productId);
  res.json(await readCart(sessionId));
}));

// Empties the cart. Used by the order service after checkout.
app.delete('/api/cart/:sessionId', asyncHandler(async (req, res) => {
  const sessionId = sessionIdParam(req);
  await redis.del(cartKey(sessionId));
  res.json({ sessionId, items: [] });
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
