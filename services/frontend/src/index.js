'use strict';

const path = require('path');
const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const logger = require('./logger');
const { createApp, addErrorHandlers, start } = require('./server');

const PORT = Number(process.env.PORT || 3000);
const PROXY_TIMEOUT_MS = Number(process.env.PROXY_TIMEOUT_MS || 10000);
const trim = (url) => url.replace(/\/+$/, '');

const ROUTES = [
  { prefix: '/api/products', name: 'product-catalog', target: trim(process.env.PRODUCT_CATALOG_URL || 'http://localhost:3001') },
  { prefix: '/api/cart', name: 'cart', target: trim(process.env.CART_URL || 'http://localhost:3002') },
  { prefix: '/api/orders', name: 'order', target: trim(process.env.ORDER_URL || 'http://localhost:3003') },
];

const app = createApp();

for (const route of ROUTES) {
  // pathFilter (not app.use(prefix, ...)) keeps the full /api/... path when
  // forwarding, because the backends serve the same paths.
  app.use(createProxyMiddleware({
    target: route.target,
    pathFilter: route.prefix,
    changeOrigin: true,
    proxyTimeout: PROXY_TIMEOUT_MS,
    timeout: PROXY_TIMEOUT_MS,
    on: {
      error: (err, req, res) => {
        logger.error('proxy error', { upstream: route.name, path: req.originalUrl, err: err.message });
        if (typeof res.writeHead !== 'function') return res.destroy();
        if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: `${route.name} service unavailable` }));
      },
    },
  }));
}
logger.info('proxy routes', { routes: ROUTES.map(({ prefix, target }) => ({ prefix, target })) });

app.use(express.static(path.join(__dirname, '..', 'public')));

addErrorHandlers(app);

start(app, { port: PORT });
