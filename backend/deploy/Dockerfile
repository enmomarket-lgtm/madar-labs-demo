# One image: the server, with the screens built into it. `docker compose up -d --build` in this folder uses it.
# It is built from the top of the repository (the screens are there), with the ignore-file beside it:
#   docker build -f backend/deploy/Dockerfile .

# 1. The screens, built to talk to the server (backend/public).
FROM node:24-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build:live

# 2. The server. It shares the rule code in src/domain with the screens, so that folder is needed to build it.
FROM node:24-alpine AS server
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY backend ./
COPY src /app/src
RUN npm run build && npm prune --omit=dev

# 3. What runs: no compiler, no source, not root.
FROM node:24-alpine
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787
WORKDIR /app/backend
COPY --from=server /app/backend/package.json ./
COPY --from=server /app/backend/node_modules ./node_modules
COPY --from=server /app/backend/dist ./dist
COPY --from=server /app/backend/migrations ./migrations
COPY --from=web /app/backend/public ./public
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]
