# Infinity Chat v1 Development Rules

## Repository Layout

- Product and technical documentation lives in `00docs`.
- Implementation plans live in `00plans`.
- Electron main process code lives in `src/main`.
- Preload bridge code lives in `src/preload`.
- React renderer code starts in `src/app`.
- Shared renderer/domain utilities live in `src/shared`.
- Feature code lives in `src/features/<feature-name>`.
- Long-running or heavy work belongs in `src/workers` or a future Electron utility process boundary.
- SQL-first Postgres migrations live in `migrations/postgres`.

## Package Manager

- Use npm.
- Commit `package-lock.json`.
- Keep `.npmrc` with `save-exact=true`.
- Do not add Tailwind CSS to v1 unless the technical spec is explicitly changed.

## Electron Security

- Renderer code must not import `electron`, `node:*`, `fs`, `path`, or `ipcRenderer`.
- Renderer code talks to the backend only through the typed API exposed from `src/preload`.
- `BrowserWindow` must keep `contextIsolation: true` and `nodeIntegration: false`.
- New IPC handlers must validate renderer input before touching filesystem, database, provider adapters, or OS APIs.

## Backend Persistence And Local Services

- Canonical domain persistence lives in Postgres through the main/backend service layer.
- Renderer code never connects to Postgres, Qdrant, file-vault, Docker, or Node APIs directly.
- Any service exposed to the host must bind to `127.0.0.1` and use approved ports from `00docs/docker-backend-stack-v1.md`.
- Background jobs are durable Postgres rows; Redis is not part of v1 unless architecture docs change.
- Only dev/local generated tokens or hidden/encrypted local settings may be stored for local services. Production service secrets must come from environment/config, and renderer DTOs/logs must never expose secrets.

## TypeScript

- Keep `strict`, `noUncheckedIndexedAccess`, and `exactOptionalPropertyTypes` enabled.
- Shared types that cross process boundaries live in `src/shared`.
- Avoid `any`; use `unknown` plus narrowing when input is untrusted.

## Renderer State

- Use local React state for state that belongs to one component and has no cross-route or cross-overlay lifecycle.
- Use Zustand only for renderer-local UI state that is shared across components, routes, overlays, or keyboard shortcuts.
- Do not store canonical domain data in Zustand. Projects, sessions, messages, files, memory, provider settings, app settings, and background jobs belong to the backend/Postgres layer and are read through typed IPC plus async state tooling.
- Keep app-level UI stores in `src/app/state`; keep feature-specific UI stores in `src/features/<feature>/state`.
- Export typed selectors/actions from stores and subscribe to the smallest state slice a component needs.
- Do not add `zustand/persist` without a documented versioned persistence decision. User settings should normally persist through backend `app_settings`.

## UI And Styling

- ПЕРЕИСПОЛЬЗОВАТЬ СУЩЕСТВУЮЩИЕ [SHARED](../src/shared/) КОМПОНЕНТЫ ВЕЗДЕ ГДЕ ЭТО ВОЗМОЖНО! ПОСЛЕ КАЖДОЙ РЕАЛИЗАЦИИ ПЛАНА ПРОИЗВОДИТЬ РЕФАКТОР И ВЫНОСИТЬ ПОХОЖИЕ КОМПОНЕНТЫ В [SHARED](../src/shared/). НАПРИМЕР, МОДАЛЬНЫЕ ОКНА НУЖНО СДЕЛАТЬ ВЕЗДЕ ОДНОТИПНЫМИ, ЧТОБЫ НЕ БЫЛО ЗООПАРКА В UI.
- Use CSS Modules for component styles.
- Use semantic CSS custom properties from `src/shared/theme`.
- Do not hardcode repeated colors inside components when a token exists.
- Prefer icon-only controls wherever a familiar icon communicates the action; expose labels with `aria-label` and show a system tooltip or app tooltip on hover.
- Keep v1 UI aligned with `00docs/design-v1.md`: no permanent sidebars, no dashboard grid, no decorative hero page.

## Testing

- Unit and component tests use Vitest.
- Component tests use React Testing Library.
- Each stage must end with `npm run typecheck`, `npm run lint`, `npm run test`, and `npm run build`.
- When a stage adds user-facing Electron behavior, run `npm run dev` and verify the window manually until Playwright is introduced.

## Documentation

- Update `00docs` when an architecture or workflow rule changes.
- Update the relevant file in `00plans` when execution reveals a missing task or changed acceptance criterion.
