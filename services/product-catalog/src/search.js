'use strict';

// Fuzzy product search, deliberately CPU-heavy so the HorizontalPodAutoscaler
// has something to react to. Two parts:
//   1. Real fuzzy scoring (Levenshtein similarity per token) over all products.
//   2. A fixed amount of extra CPU work: `rounds` chained SHA-256 hashes.
// The work is a fixed number of iterations, not a fixed duration, so each
// request costs the same CPU. When the pod is throttled, latency goes up
// instead of the work shrinking.
const crypto = require('crypto');

const MIN_TOKEN_SIMILARITY = 0.7;
const FIELD_WEIGHTS = [
  ['name', 3],
  ['category', 2],
  ['description', 1],
];

function tokenize(text) {
  return String(text).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array(b.length + 1);
  let curr = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length];
}

function tokenSimilarity(queryToken, token) {
  if (token.startsWith(queryToken)) return 1;
  return 1 - levenshtein(queryToken, token) / Math.max(queryToken.length, token.length);
}

// Score in [0, 1]: 1 means every query token matched the product name exactly.
function scoreProduct(queryTokens, product) {
  const maxWeight = FIELD_WEIGHTS[0][1];
  let total = 0;
  for (const q of queryTokens) {
    let best = 0;
    for (const [field, weight] of FIELD_WEIGHTS) {
      for (const token of tokenize(product[field])) {
        const s = tokenSimilarity(q, token);
        if (s >= MIN_TOKEN_SIMILARITY) best = Math.max(best, s * weight);
      }
    }
    total += best;
  }
  return total / (queryTokens.length * maxWeight);
}

function burnCpu(seed, rounds) {
  let digest = Buffer.from(seed);
  for (let i = 0; i < rounds; i++) {
    digest = crypto.createHash('sha256').update(digest).digest();
  }
  return digest;
}

function searchProducts(products, query, { rounds, limit = 20 }) {
  const queryTokens = tokenize(query);
  if (!queryTokens.length) return [];

  burnCpu(query, rounds);

  return products
    .map((product) => ({ ...product, score: Math.round(scoreProduct(queryTokens, product) * 1000) / 1000 }))
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score || Number(a.id) - Number(b.id))
    .slice(0, limit);
}

module.exports = { searchProducts, burnCpu };
