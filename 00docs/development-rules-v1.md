# Infinity Chat v1 Development Rules

## Repository Layout

The project is an npm-workspaces monorepo with three buildable parts that talk over HTTP + SSE
(`@infinity/server`, `@infinity/web`, `@infinity/shared`) plus a thin Electron shell. Import aliases are
stable across the move: `@app` → `packages/web/src/app`, `@features` → `packages/web/src/features`,
`@main` → `packages/server/src`, `@shared` → `packages/shared/src`. See
`00docs/domain-architecture-and-test-scope.md` and the root `README.md` for the full architecture.

- User-facing documentation for completed functionality lives in `00wiki`.
- Future-facing product/technical documentation, release inventory, and development rules live in `00docs`.
- Implementation plans for not-yet-completed work live in `00plans`; delete them after the work ships.
- Backend core (services, db, rag, providers, story/chat domain, HTTP/SSE adapter) lives in
  `packages/server/src` (`@main`).
- The React SPA lives in `packages/web/src`: app shell/state in `packages/web/src/app` (`@app`), feature
  code in `packages/web/src/features/<feature-name>` (`@features`).
- Cross-process contract and shared assets (Zod IPC schemas, shared UI primitives, theme, i18n, story
  domain types) live in `packages/shared/src` (`@shared`).
- The Electron thin shell lives in `src/main` (window host) and `src/preload` (native `window.shellNative`
  bridge only — no domain IPC).
- Domain architecture and test-scope rules live in `00docs/domain-architecture-and-test-scope.md`.
- Long-running or heavy work belongs in `src/workers` or a future utility process boundary.
- SQL-first Postgres migrations live in `migrations/postgres`.

## Package Manager

- Use npm.
- Commit `package-lock.json`.
- Keep `.npmrc` with `save-exact=true`.
- Do not add Tailwind CSS to v1 unless the technical spec is explicitly changed.

## Client/Server Security

- SPA (renderer) code must not import `electron`, `node:*`, `fs`, `path`, or `ipcRenderer`. It must also
  run in a plain browser, not just inside Electron.
- The SPA reaches the backend only over HTTP/SSE through the `window.infinity` client (built in
  `packages/web`). The Electron preload (`src/preload`) exposes only native shell capabilities via
  `window.shellNative` — it carries no domain IPC.
- The Electron `BrowserWindow` must keep `contextIsolation: true` and `nodeIntegration: false`.
- Server RPC/HTTP handlers (`packages/server`) must validate request input (Zod) before touching
  filesystem, database, provider adapters, or OS APIs. The input-validation rule that used to apply at the
  IPC boundary now applies at the HTTP boundary.

## Backend Persistence And Local Services

- Canonical domain persistence lives in Postgres through the main/backend service layer.
- SPA/renderer code never connects to Postgres, Qdrant, file-vault, Docker, or Node APIs directly — it only
  talks to `@infinity/server` over HTTP/SSE.
- Host-exposed services bind to `127.0.0.1`. Port convention: dev uses the `170xx` band, dev-manual the
  `171xx` band. Dev: Postgres `17001`, Qdrant `17002`, file-vault `17003`, pgAdmin `17004`,
  `@infinity/server` `17010`, web dev-server `17000`. Dev-manual mirrors these `+100` (Postgres `17101`,
  Qdrant `17102`, file-vault `17103`, server `17110`, web `17100`). Avoid `7000-7010` and ports outside the
  `170xx`/`171xx` bands for project services.
- Background jobs are durable Postgres rows; Redis is not part of v1 unless architecture docs change.
- Only dev/local generated tokens or hidden/encrypted local settings may be stored for local services. Production service secrets must come from environment/config, and renderer DTOs/logs must never expose secrets.

## TypeScript

- Keep `strict`, `noUncheckedIndexedAccess`, and `exactOptionalPropertyTypes` enabled.
- Shared types that cross the client/server boundary live in `packages/shared/src` (the `@shared` alias).
- Avoid `any`; use `unknown` plus narrowing when input is untrusted.

## Renderer State

- Use local React state for state that belongs to one component and has no cross-route or cross-overlay lifecycle.
- Use Zustand only for renderer-local UI state that is shared across components, routes, overlays, or keyboard shortcuts.
- Do not store canonical domain data in Zustand. Projects, sessions, messages, files, memory, provider settings, app settings, and background jobs belong to the backend/Postgres layer and are read through the `window.infinity` HTTP client plus async state tooling.
- Keep app-level UI stores in `packages/web/src/app/state`; keep feature-specific UI stores in `packages/web/src/features/<feature>/state`.
- Export typed selectors/actions from stores and subscribe to the smallest state slice a component needs.
- Do not add `zustand/persist` without a documented versioned persistence decision. User settings should normally persist through backend `app_settings`.

## UI And Styling

- ПЕРЕИСПОЛЬЗОВАТЬ СУЩЕСТВУЮЩИЕ [SHARED](../packages/shared/src/ui/) КОМПОНЕНТЫ ВЕЗДЕ ГДЕ ЭТО ВОЗМОЖНО! ПОСЛЕ КАЖДОЙ РЕАЛИЗАЦИИ ПЛАНА ПРОИЗВОДИТЬ РЕФАКТОР И ВЫНОСИТЬ ПОХОЖИЕ КОМПОНЕНТЫ В [SHARED](../packages/shared/src/ui/). НАПРИМЕР, МОДАЛЬНЫЕ ОКНА НУЖНО СДЕЛАТЬ ВЕЗДЕ ОДНОТИПНЫМИ, ЧТОБЫ НЕ БЫЛО ЗООПАРКА В UI.
- Use CSS Modules for component styles.
- Use semantic CSS custom properties from `packages/shared/src/theme`.
- Do not hardcode repeated colors inside components when a token exists.
- Prefer icon-only controls wherever a familiar icon communicates the action; expose labels with `aria-label` and show a system tooltip or app tooltip on hover.
- Keep v1 UI aligned with the current product style: no permanent sidebars, no dashboard grid, no decorative hero page, and quiet utility-first surfaces.

## Testing

- Unit and component tests use Vitest.
- Component tests use React Testing Library.
- Each Story-only stage must end with `npm run typecheck`, `npm run lint`, `npm run test:story`, and
  `npm run build`.
- `npm run test:story` and `npm run test:story:runtime` are serialized by default because backend Story
  runtime tests share DB-heavy fixtures. Use `npm run test:story:parallel` only as an explicit local
  experiment after fixture changes.
- Use full `npm run test` for cross-app changes, shared infrastructure changes, release gates, or when a
  Story change touches Chat/Roleplay/shared behavior outside the Story lane.
- End-to-end smoke runs on Playwright: `npm run test:e2e:web` drives the browser SPA against the built
  server (`tests/e2e/web-spa-smoke.spec.ts`); `npm run test:story:e2e` covers the Story flow;
  `npm run test:e2e:packaged` covers the packaged Electron build.
- When a stage adds user-facing UI behavior, do not stop at unit/component tests. There is now a real
  browser SPA: bring up the backend (`npm run docker:dev:up`) plus the frontend (`npm run dev:web`,
  http://localhost:17000) and drive the actual flow yourself — via the `chrome-devtools` MCP
  (`take_snapshot` for the a11y tree, click/fill by `uid`, console/network for diagnosis) or the web
  Playwright smoke — before reporting the change done. Do not outsource the smoke test to the user.

## Documentation

- Update `00wiki` when completed user-facing behavior changes.
- Update `00docs` when a future-facing architecture decision, release inventory, or workflow rule changes.
- Update the relevant file in `00plans` when execution reveals a missing task or changed acceptance criterion, then remove the plan after implementation is complete.
