# syntax=docker/dockerfile:1
# Multi-stage build of @infinity/server.
# Debian (glibc) base — onnxruntime-node (pulled by @huggingface/transformers)
# ships no musl/Alpine prebuilds. The server is bundled by Vite SSR (?raw SQL
# inlined, deps externalised), so the runtime stage installs prod deps + the
# bundle only.

FROM node:22-bookworm-slim AS builder
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY packages/server/package.json packages/server/package.json
COPY packages/web/package.json packages/web/package.json
RUN npm ci
COPY . .
RUN npm run build:server

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY packages/server/package.json packages/server/package.json
COPY packages/web/package.json packages/web/package.json
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=builder /app/packages/server/dist ./packages/server/dist

ENV INFINITY_SERVER_HOST=0.0.0.0 \
    INFINITY_SERVER_PORT=17010 \
    INFINITY_USER_DATA_PATH=/data
RUN mkdir -p /data
EXPOSE 17010

HEALTHCHECK --interval=10s --timeout=5s --retries=12 --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:17010/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "packages/server/dist/index.js"]
