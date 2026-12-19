'use strict';

const { createClient } = require('redis');
const logger = require('./logger');

function createRedis() {
  const host = process.env.REDIS_HOST || 'localhost';
  const port = Number(process.env.REDIS_PORT || 6379);

  const client = createClient({
    socket: {
      host,
      port,
      connectTimeout: 5000,
      reconnectStrategy: (retries) => Math.min(retries * 200, 5000),
    },
    // Fail requests fast while Redis is down instead of queueing them.
    disableOfflineQueue: true,
  });

  client.on('ready', () => logger.info('redis ready', { host, port }));
  client.on('reconnecting', () => logger.warn('redis reconnecting', { host, port }));
  client.on('error', (err) => logger.error('redis error', { err: err.message }));

  return client;
}

module.exports = { createRedis };
