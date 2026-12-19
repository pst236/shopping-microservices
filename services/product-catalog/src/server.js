'use strict';

// Shared HTTP plumbing: health check, request logging, JSON errors and
// graceful shutdown. Each service keeps its own copy of this file so it can
// be built and deployed on its own.
const express = require('express');
const logger = require('./logger');

let shuttingDown = false;

function createApp() {
  const app = express();
  app.disable('x-powered-by');

  // Registered before the request logger so kubelet probes don't flood the logs.
  app.get('/health', (req, res) => res.status(200).json({ status: 'ok' }));

  app.use((req, res, next) => {
    const start = process.hrtime.bigint();
    if (shuttingDown) res.set('Connection', 'close');
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
      logger.info('request', {
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        durationMs: Math.round(durationMs * 10) / 10,
      });
    });
    next();
  });

  return app;
}

// Express 4 does not catch rejected promises from async handlers.
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// Call after all routes are registered.
function addErrorHandlers(app) {
  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) {
      logger.error('request failed', { path: req.originalUrl, status, err: err.message, stack: err.stack });
    }
    if (res.headersSent) return;
    res.status(status).json({ error: status >= 500 && !err.expose ? 'Internal server error' : err.message });
  });
}

// Starts listening and wires SIGTERM/SIGINT to a graceful shutdown:
// optional delay (lets Kubernetes remove the pod from Service endpoints),
// stop accepting connections, drain in-flight requests, run onShutdown
// (e.g. close Redis), exit. A hard timeout forces exit if draining hangs.
function start(app, { port, onShutdown = async () => {} }) {
  const delayMs = Number(process.env.SHUTDOWN_DELAY_MS || 0);
  const timeoutMs = Number(process.env.SHUTDOWN_TIMEOUT_MS || 10000);

  const server = app.listen(port, () => logger.info('listening', { port }));
  // Longer than the AWS ALB/NLB idle timeout (60s) to avoid racing closed sockets.
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;

  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('shutdown started', { signal, delayMs, timeoutMs });

    setTimeout(() => {
      logger.error('shutdown timed out, forcing exit', { timeoutMs });
      process.exit(1);
    }, delayMs + timeoutMs).unref();

    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));

    const closed = new Promise((resolve) => server.close(resolve));
    // Keep-alive sockets that finish a request after close() would otherwise linger.
    const idleSweep = setInterval(() => server.closeIdleConnections(), 250);
    server.closeIdleConnections();
    await closed;
    clearInterval(idleSweep);

    try {
      await onShutdown();
    } catch (err) {
      logger.error('error during shutdown', { err: err.message });
    }
    logger.info('shutdown complete');
    process.exit(0);
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    logger.error('unhandled rejection', { err: reason instanceof Error ? reason.message : String(reason) });
  });
  process.on('uncaughtException', (err) => {
    logger.error('uncaught exception', { err: err.message, stack: err.stack });
    process.exit(1);
  });

  return server;
}

module.exports = { createApp, asyncHandler, httpError, addErrorHandlers, start };
