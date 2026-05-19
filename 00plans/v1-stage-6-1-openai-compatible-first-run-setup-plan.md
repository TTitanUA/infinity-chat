# Stage 6.1: OpenAI-Compatible First-Run Setup Implementation Plan

> **Post-migration status:** HISTORICAL. This plan was written before the Docker/Postgres/Qdrant/file-vault cutover. Do not execute it task-by-task. Use it only as UX/product context together with `00plans/v1-rough-implementation-plan.md` and `00plans/v1-stages-0-8-post-migration-audit-and-rewrite-plan.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** make first-run setup configure a real OpenAI-compatible provider and remove Mock from user-facing setup.

**Architecture:** The renderer collects only Basic provider fields and calls the existing typed `setup:complete` IPC channel. The main setup service validates input, probes the OpenAI-compatible adapter, persists the provider and synced models in SQLite, and marks the app configured only after at least one chat model is available. The mock adapter remains available for backend tests and internal fixtures, but setup UI no longer exposes it.

**Tech Stack:** Electron, React, TypeScript, Zod, SQLite/Kysely, OpenAI-compatible HTTP `/models`, Vitest, React Testing Library.

---

## File Structure

- Modify: `src/shared/ipc/contracts.ts` - replace setup provider modes with `skip` and `openai-compatible`, and add provider config to `setup:complete`.
- Modify: `src/main/services/setup-service.ts` - remove user-facing mock setup path and add OpenAI-compatible provider sync before `configured=true`.
- Modify: `src/main/services/index.ts` - pass the provider adapter registry into setup service.
- Modify: `src/main/ipc/error-mapping.ts` - map `ProviderError` to safe user-facing messages.
- Modify: `src/features/setup/SetupScreen.tsx` - replace provider mode tabs with OpenAI-compatible fields and external notice acknowledgement.
- Modify: `src/features/setup/SetupScreen.module.css` - add compact field grid, notice block and model-sync status styles.
- Modify: `src/shared/i18n/resources.ts` - update setup copy and remove user-facing mock wording.
- Modify tests:
  - `tests/shared/ipc-contracts.test.ts`
  - `tests/main/services/setup-service.test.ts`
  - `tests/app/setup-screen.test.tsx`
  - `tests/app/shell.test.tsx`

## Tasks

### Task 1: Contracts

- [ ] Add RED tests showing `setup:complete` accepts `providerMode: 'openai-compatible'` only with `openAiCompatibleProvider.externalDataNoticeAccepted: true`.
- [ ] Update `completeSetupInputSchema` to accept `skip` and `openai-compatible`; remove `mock` from setup mode.
- [ ] Run shared IPC tests and confirm they pass.

### Task 2: Backend Setup Service

- [ ] Add RED service test with an injected fake OpenAI-compatible adapter returning chat and embedding models.
- [ ] Implement setup completion so it lists models before writing `configured=true`.
- [ ] Persist provider settings with the API key in SQLite but return redacted provider DTOs through existing mappers.
- [ ] Fail completion when the provider returns no chat model.
- [ ] Map `ProviderError` through IPC error mapping.

### Task 3: Setup UI

- [ ] Add RED component tests showing the setup wizard no longer exposes `Mock-провайдер`.
- [ ] Add RED component tests for entering `Название`, `Base URL`, `API key`, accepting the external notice, and completing setup with `providerMode: 'openai-compatible'`.
- [ ] Implement compact Basic form in the provider step.
- [ ] Disable advancing from provider step until required fields and acknowledgement are present.
- [ ] Keep `Настроить позже` as a secondary path with explicit copy that chat will be unavailable.

### Task 4: Verification

- [ ] Run targeted tests:
  - `npm run test -- tests/shared/ipc-contracts.test.ts tests/main/services/setup-service.test.ts tests/app/setup-screen.test.tsx tests/app/shell.test.tsx`
- [ ] Run `npm run typecheck`.
- [ ] Run `npm run lint`.
- [ ] Run `npm run test`.
- [ ] Run `npm run build`.

## Acceptance

- [ ] First-run setup has no user-facing Mock option.
- [ ] First-run setup can configure an OpenAI-compatible provider with name, base URL, API key and external data acknowledgement.
- [ ] Setup marks the app configured only after provider model sync succeeds and at least one chat model exists.
- [ ] Provider API key is not returned to renderer in provider DTOs.
- [ ] Mock provider remains only as internal adapter/test fixture.
- [ ] Existing project creation can use the synced provider and models after setup.
