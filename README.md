# Infinity Chat

Local-first AI chat with long-term memory, built for long conversations, projects, files, RAG and roleplay/story modes.

## Architecture

A npm-workspaces monorepo with three independently buildable deployables that talk over HTTP + SSE:

- **`@infinity/server`** (`packages/server`) — backend core (DB, RAG, services, IPC contract handlers) wrapped in a Fastify HTTP/SSE adapter. Runs out-of-process, in Docker. Domain calls go through `POST /rpc/:channel`; streaming channels (chat/story turns) stream over SSE; file uploads use `POST /files/upload` (multipart).
- **`@infinity/web`** (`packages/web`) — the React SPA (`packages/web/src/{app,features}`). It builds `window.infinity` as an HTTP client and reaches the server over HTTP. Runs in the browser, or inside the Electron shell.
- **`@infinity/shared`** (`packages/shared`) — the cross-cutting contract (Zod IPC schemas, shared UI/theme/i18n, story domain types) consumed by all three.
- **Electron thin shell** (`src/main`, `src/preload`) — hosts the window, loads the SPA, and exposes only native capabilities (`window.shellNative`: window controls, app info, external links). It has **no** domain IPC; the SPA always talks to the server over HTTP.

## Development

Requirements:

- Node.js `>=22.12.0`
- npm `>=10.0.0`

Install dependencies:

```powershell
npm install
```

Bring up the backend stack first (the SPA/shell need the server at `127.0.0.1:17010`):

```powershell
npm run docker:dev:up
```

Then run either front-end:

```powershell
# Electron thin shell + renderer (electron-vite)
npm run dev

# Browser SPA only (Vite dev server at http://localhost:17000)
npm run dev:web
```

## Local Backend Stack

`docker:dev:up` starts postgres, qdrant, the file-vault, and the `@infinity/server` container.

Viewers:

- pgAdmin: http://127.0.0.1:17004
- Qdrant dashboard: http://127.0.0.1:17002/dashboard
- Server health: http://127.0.0.1:17010/health

Stop services:

```powershell
npm run docker:dev:down
```

## Building the deployables

```powershell
npm run build:server   # Vite SSR bundle -> packages/server/dist/index.js (also the Docker image entry)
npm run build:web      # static SPA      -> packages/web/dist
npm run build          # Electron shell + renderer (typecheck + electron-vite) -> out/
```

## Packaging

Create an unpacked Windows directory build:

```powershell
npm run dist:win:dir
```

Run packaged smoke coverage:

```powershell
npm run test:e2e:packaged
```

Create the local installer artifact:

```powershell
npm run dist
```

See `00wiki/developer-operations.md` for release and packaged smoke commands.

## Local Backup

Create a local v1 backup:

```powershell
npm run backup:local:v1 -- --user-data "$env:APPDATA\Infinity Chat"
```

See `00wiki/developer-operations.md` for backup contents, manifest notes, and restore guidance.

## Validation

Validate the local workspace:

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
```

## Project Documents

- User wiki: `00wiki/README.md`
- Story setup and play guide: `00wiki/story-guide/README.md`
- v1 release inventory: `00docs/v1-release.md`
- Next-version backlog: `00docs/backlog.md`
- Development rules: `00docs/development-rules-v1.md`
