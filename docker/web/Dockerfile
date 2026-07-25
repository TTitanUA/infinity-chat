# syntax=docker/dockerfile:1
# Vite dev server for @infinity/web. Not a production build: compose bind-mounts
# the repo at /app and Vite serves packages/web with HMR. The image owns only the
# Linux node_modules; named volumes mask the host's (win32) node_modules so the
# two never mix.

FROM node:22-bookworm-slim
WORKDIR /app

# npm ci needs devDependencies (vite, react plugins) — keep NODE_ENV unset.
# Electron is a host-only concern; skip its binary download inside the image.
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY packages/server/package.json packages/server/package.json
COPY packages/web/package.json packages/web/package.json
COPY packages/story-cli/package.json packages/story-cli/package.json
COPY packages/story-mcp/package.json packages/story-mcp/package.json
RUN npm ci && npm cache clean --force \
  && sha256sum package-lock.json | cut -d' ' -f1 > node_modules/.package-lock.hash

EXPOSE 17000

HEALTHCHECK --interval=10s --timeout=5s --retries=12 --start-period=30s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.INFINITY_WEB_PORT||'17000')+'/').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# The named node_modules volumes are seeded from this image on their first use;
# if the bind-mounted repo's lockfile has moved on since then, re-sync the deps
# before starting Vite.
CMD ["/bin/sh","-c","set -e; hash=$(sha256sum package-lock.json | cut -d' ' -f1); stamp=node_modules/.package-lock.hash; if [ ! -f \"$stamp\" ] || [ \"$(cat \"$stamp\")\" != \"$hash\" ]; then echo '[infinity-web] lockfile changed - running npm ci'; npm ci; echo \"$hash\" > \"$stamp\"; fi; exec npx vite dev -c packages/web/vite.config.ts --host 0.0.0.0"]
