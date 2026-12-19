'use strict';

const { performance } = require('perf_hooks');
const logger = require('./logger');
const { createRedis } = require('./redis');
const { createApp, asyncHandler, httpError, addErrorHandlers, start } = require('./server');
const { buildProducts } = require('./seed');
const { searchProducts } = require('./search');

const PORT = Number(process.env.PORT || 3001);
const IMAGE_BASE_URL = (process.env.IMAGE_BASE_URL || 'https://picsum.photos').replace(/\/+$/, '');
// ~50 ms on an Apple M-series core, roughly 75-100 ms on a typical EKS vCPU.
// Check `tookMs` in search responses and tune per instance type.
const SEARCH_HASH_ROUNDS = Number(process.env.SEARCH_HASH_ROUNDS || 150000);
const MAX_QUERY_LENGTH = 100;

// All products live in one Redis hash: field = product id, value = product JSON.
const PRODUCTS_KEY = 'catalog:products';

const redis = createRedis();

async function seedIfEmpty() {
  const count = await redis.hLen(PRODUCTS_KEY);
  if (count > 0) {
    logger.info('products already present, skipping seed', { count });
    return;
  }
  const products = buildProducts(IMAGE_BASE_URL);
  await redis.hSet(PRODUCTS_KEY, Object.fromEntries(products.map((p) => [p.id, JSON.stringify(p)])));
  logger.info('seeded products', { count: products.length });
}

async function loadProducts() {
  const values = await redis.hVals(PRODUCTS_KEY);
  return values.map((v) => JSON.parse(v)).sort((a, b) => Number(a.id) - Number(b.id));
}

const app = createApp();

app.get('/api/products', asyncHandler(async (req, res) => {
  res.json({ products: await loadProducts() });
}));

// Must be registered before /api/products/:id.
app.get('/api/products/search', asyncHandler(async (req, res) => {
  const query = String(req.query.q ?? '').trim();
  if (!query) throw httpError(400, 'Query parameter "q" is required');
  if (query.length > MAX_QUERY_LENGTH) throw httpError(400, `Query must be at most ${MAX_QUERY_LENGTH} characters`);

  const started = performance.now();
  const products = await loadProducts();
  const results = searchProducts(products, query, { rounds: SEARCH_HASH_ROUNDS });
  const tookMs = Math.round((performance.now() - started) * 10) / 10;

  res.json({ query, count: results.length, tookMs, products: results });
}));

app.get('/api/products/:id', asyncHandler(async (req, res) => {
  const value = await redis.hGet(PRODUCTS_KEY, req.params.id);
  if (!value) throw httpError(404, 'Product not found');
  res.json(JSON.parse(value));
}));

addErrorHandlers(app);

async function main() {
  await redis.connect();
  await seedIfEmpty();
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
