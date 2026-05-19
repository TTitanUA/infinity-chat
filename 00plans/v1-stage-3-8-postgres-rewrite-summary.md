# Stage 3-8 Postgres Rewrite Summary

This file is the compact current replacement for the pre-migration detailed plans for stages 3-8.

## Current Backend Baseline

- Canonical state: Postgres through Electron main/backend services.
- Semantic index: Qdrant, rebuildable from Postgres IDs.
- File bytes: custom file-vault behind token-authenticated localhost HTTP.
- Jobs: durable Postgres rows and `FOR UPDATE SKIP LOCKED` claiming.
- Renderer access: typed preload API only.

## Stage 3 Current Scope

- Typed IPC contracts in `src/shared/ipc/contracts.ts`.
- Safe preload bridge in `src/preload/index.ts`.
- IPC handlers in `src/main/ipc/register-ipc-handlers.ts`.
- Services in `src/main/services`.
- Missing follow-up: explicit preload tests for files and memory bridge methods.

## Stage 4 Current Scope

- Setup status and completion in `src/main/services/setup-service.ts`.
- Startup gate in `src/app/bootstrap/StartupGate.tsx`.
- Health screen in `src/features/health/HealthScreen.tsx`.
- Live Qdrant/file-vault health probes in `src/main/config/local-service-health.ts`.

## Stage 5 Current Scope

- Projects screen in `src/features/projects/ProjectsScreen.tsx`.
- Create Chat wizard in `src/features/projects/NewProjectScreen.tsx`.
- Backend orchestration in `src/main/services/projects-service.ts`.
- Persistence through Postgres repositories.

## Stage 6 Current Scope

- Provider adapters in `src/main/providers`.
- Provider settings in `src/main/services/providers-service.ts`.
- OpenAI-compatible first-run setup in `src/main/services/setup-service.ts`.
- Secrets are redacted from renderer DTOs.

## Stage 7 Current Scope

- Chat screen and composer in `src/features/chat`.
- Streaming runtime in `src/main/services/chat-runtime-service.ts`.
- Recent window and context assembler in `src/main/chat`.
- UI-only chat draft state in `src/features/chat/state/chat-ui-store.ts`.

## Stage 8 Current Scope

- Message pagination in `src/main/db/repositories/messages.ts`.
- Postgres search in `src/main/db/postgres-search.ts` and `src/main/search/message-search.ts`.
- Search overlay in `src/features/chat/ChatSearchOverlay.tsx`.
- Virtualized history in `src/features/chat/VirtualizedMessageList.tsx`.
