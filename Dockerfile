# syntax=docker/dockerfile:1

FROM node:22.14.0-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
RUN npm ci

COPY backend ./backend
COPY frontend ./frontend
RUN npm run build

FROM node:22.14.0-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
RUN npm ci --omit=dev --ignore-scripts --workspace backend

COPY --chown=node:node --from=build /app/backend/src ./backend/src
COPY --chown=node:node --from=build /app/frontend/dist ./frontend/dist
COPY --chown=node:node backend/scripts/docker-permission-smoke.js ./backend/scripts/docker-permission-smoke.js

RUN mkdir -p /app/data/reports && chown -R node:node /app/data

USER node
RUN node backend/scripts/docker-permission-smoke.js
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/auth/me').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

CMD ["node", "backend/src/server.js"]
