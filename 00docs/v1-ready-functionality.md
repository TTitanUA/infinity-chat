# Infinity Chat v1 Ready Functionality

## Статус

Этот документ фиксирует готовый функциональный baseline v1 после cleanup планов и отмечает уже завершенные v1.1 memory capabilities отдельно от исходного v1 baseline.

Последняя локальная проверка: 2026-05-23.

## Готово в v1

### Desktop App Foundation

- Electron + React + TypeScript application scaffold.
- `electron-vite` build pipeline.
- Strict TypeScript configs for main, renderer and e2e code.
- Context-isolated Electron window with `nodeIntegration: false`.
- Renderer accesses app/backend features only through typed preload IPC.

### UI Shell And Navigation

- Windows-style title bar with project/app title, health/status affordance, `Ctrl+K`, settings button and window controls.
- TanStack Router routes for setup, health, projects, project/session chat and settings.
- No permanent sidebar as a v1 design rule.
- `Infinity Dark` theme baseline plus theme tokens through CSS custom properties.
- Shared UI primitives for buttons, icon buttons, inputs, textarea/composer base, modal backdrop/dialog/header/body/footer, form fields/actions, list rows, empty states, toolbars, tabs/segments, badges, status dots and chips.
- Russian i18n baseline through `i18next/react-i18next`.

### Local Backend Stack

- Docker Compose backed local services:
  - Postgres as canonical database;
  - Qdrant as rebuildable vector index;
  - custom file-vault for file bytes;
  - pgAdmin for dev inspection.
- Generated local service config and tokens through `src/main/config/local-services.ts`.
- SQL-first Postgres migrations in `migrations/postgres`.
- Kysely repository layer for runtime queries.
- Legacy SQLite-to-Postgres import utility remains only as import/source compatibility.

### IPC And Backend Services

- Zod-validated IPC contracts for settings, projects, sessions, messages, providers, health, files, memory, jobs and journal.
- Unified user-facing error mapping.
- Durable Postgres background job queue with claim/update/complete/fail behavior.
- Renderer-local Zustand UI store for overlays, command palette state, settings visibility mode and transient chat UI state.
- Canonical domain data remains in Postgres and is read through typed IPC plus TanStack Query.

### First Launch, Setup And Health

- First launch setup flow with Russian locale, data-directory confirmation and optional OpenAI-compatible provider setup.
- Startup gate that routes configured/unconfigured states appropriately.
- Health screen and overlay for Postgres, Qdrant, file-vault, providers, models, embeddings/vision capabilities and background jobs.
- Quiet status presentation in shell.

### Projects

- Projects screen with project cards/list model, search/filter support and quiet status presentation.
- Create Project wizard for `Chat` projects.
- Future project types are represented as future/limited rather than fully active v1 flows.
- Chat project creation creates a default session and opens it.
- NSFW is shown as a calm badge, not as warning UI.

### Providers And Chat Runtime

- Provider adapter interface.
- Mock provider for local development and tests.
- OpenAI-compatible adapter with model list, streaming chat baseline, capability metadata and normalized provider errors.
- External provider warning/acknowledgement in setup/settings flows.
- Provider/model settings persisted through Postgres backend services.
- Default provider selection lives in Settings -> Providers, so the provider baseline is managed next to provider enable/probe/sync controls.
- Curated model management supports provider model ids and user-facing display names, keeping friendly labels separate from the ids sent to providers.
- Chat model context window and embedding input token limit default to `8096` when a model is added manually.

### Chat

- Chat screen with calm empty-canvas layout.
- Message list with user/assistant messages, streaming state, error state and loading states.
- Composer with multiline input, send, attach affordance and placeholder macro/suggestion affordances.
- Messages persisted in Postgres and restored through paginated history loading.
- Recent window and context assembler v0 for system prompt, project settings, memory, summaries, files and recent messages.

### Large Histories And Search

- Virtualized message list for long histories.
- Cursor-style message pagination and load older behavior.
- Jump-to-message support through around-message loading.
- Postgres full-text search for messages.
- Search overlay with results, snippets and context around matching messages.

### Files And RAG

- File upload overlay.
- Supported text RAG files: `txt`, `md`.
- Supported image attachment registration: `jpg`, `png`, `webp`, `gif` with vision capability metadata.
- File metadata stored in Postgres.
- Bytes stored in file-vault.
- Background ingestion pipeline:
  - register;
  - parse;
  - chunk;
  - internal local embedding runtime;
  - Qdrant semantic point write;
  - Postgres status/metadata update.
- Chat runtime can include relevant indexed file chunks through broad semantic RAG.
- File statuses are visible in a quiet overlay.

### Memory

- Memory items, events and candidates stored in Postgres.
- Semantic memory indexing into Qdrant as rebuildable points.
- v1 baseline: Memory review overlay supports manual create/update/delete, pin/unpin, candidate approve/reject and an explicit extraction trigger.
- v1 baseline: Candidate flow keeps proposed memory separate from canonical memory until approval.
- v1 baseline: Context assembler includes pinned memory, relevant memory and active summary.
- v1.1 completed: Memory review overlay includes context/debug for the latest runtime memory retrieval, safe provenance for candidates, candidate content editing, pin-on-approve and reject reasons.
- v1.1 completed: Runtime memory retrieval uses model-aware token budgets, prioritizes pinned memory, records selected/dropped memory ids with reasons, and supports an optional reranker hook without claiming a real local reranker is available.
- v1.1 completed: Text-file ingestion can create pending file-scoped memory candidates; approved file memory is included in chat only when explicit project-owned file ids are referenced.
- v1.1 completed: Memory context/debug and runtime journals expose safe ids, scopes, source types, previews and decisions rather than unsafe storage internals or raw provider payload memory content.

### Settings, Command Palette And Overlays

- Settings route surface with sections for general settings, providers, models and memory.
- Basic/Advanced/Expert visibility mode is selected only on the General settings tab and stored in app-level Zustand state.
- Provider management supports add/edit/probe/sync/enable/default-provider controls.
- Model management supports per-provider selected chat, embedding and reranker models with default model selection and manual model add flow.
- Settings -> Memory is implemented with app-wide memory controls: Basic mode exposes automatic extraction and summary-refresh defaults, Advanced mode exposes retrieval budget and candidate review strictness, and Expert mode exposes queued memory reindex.
- Settings provider/model rows, toolbars and empty states use shared list primitives.
- Settings provider form and model-add step 2 fields use shared form primitives.
- Command palette through `Ctrl+K` for project/settings/memory/files/search flows.
- Health/status overlay.
- Background jobs overlay.
- Journal overlay for local observability/debugging.
- Command palette, file upload, health, background jobs, journal, chat search, model add wizard and memory nested dialogs use the shared modal contract.

### Testing, Packaging And Backup

- Vitest unit and component coverage for main services, repositories, IPC, renderer models and UI flows.
- Playwright Electron smoke coverage for first launch, setup, health, create Chat project, send message, upload file, search, settings and UX-fit checks.
- Playwright Electron memory smoke coverage for the create/extract/review/runtime context loop with the mock provider.
- Windows directory packaging through `npm run dist:win:dir`.
- Packaged smoke for clean profile and relaunch persistence through `npm run test:e2e:packaged`.
- Local v1 backup/export script for Postgres dump, file-vault volume archive, userData zip and manifest.

## Known v1 Gap Moved To v1.1

v1 does not yet provide deterministic file-aware chat control:

- `chatRuntime:sendMessage` does not accept `referencedFileIds`.
- Composer does not yet provide real `@file` suggestions.
- Questions like `Какие файлы у тебя есть?` do not yet receive a safe manifest context.
- Broad semantic RAG can include relevant chunks, but it does not guarantee file inventory answers.
- Raw `@filename` text is not yet resolved to canonical file ids.

This work is the scope of `00plans/v1-1-rough-implementation-plan.md`.

## Out Of Scope For v1

- Full `AI Interactive Story`.
- Full `AI Roleplay`.
- Graph memory.
- Automatic canonical memory writes.
- Full agentic memory manager.
- Multi-user memory namespaces.
- Multi-user/server deployment.
- Several bundled locales.
- Complex game mechanics.
- Full automatic memory conflict resolution.
- Deterministic file inventory and explicit `@file` chat control, now planned for v1.1.
