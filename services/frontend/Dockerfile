# syntax=docker/dockerfile:1

# ---- deps: install production dependencies from the lockfile ----
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# ---- runtime ----
FROM node:20-alpine
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
# App files stay root-owned (read-only for the app); it runs as the unprivileged "node" user.
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY public ./public
USER node
EXPOSE 3000
# busybox wget ships with alpine; 127.0.0.1 avoids localhost resolving to ::1.
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/health" || exit 1
CMD ["node", "src/index.js"]
