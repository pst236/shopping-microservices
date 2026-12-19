'use strict';

// Minimal structured logger: one JSON object per line on stdout.
const SERVICE = process.env.SERVICE_NAME || require('../package.json').name;
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const MIN_LEVEL = LEVELS[process.env.LOG_LEVEL] ?? LEVELS.info;

function write(level, msg, fields = {}) {
  if (LEVELS[level] < MIN_LEVEL) return;
  const entry = { time: new Date().toISOString(), level, service: SERVICE, msg, ...fields };
  process.stdout.write(JSON.stringify(entry) + '\n');
}

module.exports = {
  debug: (msg, fields) => write('debug', msg, fields),
  info: (msg, fields) => write('info', msg, fields),
  warn: (msg, fields) => write('warn', msg, fields),
  error: (msg, fields) => write('error', msg, fields),
};
