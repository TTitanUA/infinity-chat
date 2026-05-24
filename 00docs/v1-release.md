# Infinity Chat v1 Release

Краткий список готового функционала, вошедшего в текущий v1 release baseline.

## Desktop Foundation

- Electron + React + TypeScript приложение.
- `electron-vite` build pipeline.
- Context-isolated renderer, `nodeIntegration: false`.
- Typed preload IPC с Zod-валидацией контрактов.
- Strict TypeScript configs для main, renderer и e2e.

## Local Backend

- Docker dev/prod stack: Postgres, Qdrant, file-vault, dev pgAdmin.
- Postgres как canonical database.
- Qdrant как rebuildable semantic index.
- file-vault для локальных bytes.
- SQL-first Postgres migrations.
- Durable Postgres background jobs.
- Kysely repository layer.

## UI Shell

- Windows-style title bar.
- TanStack Router routes для setup, health, projects, project/session chat и settings.
- Infinity Dark theme и shared CSS tokens.
- Shared UI primitives для buttons, inputs, composer, modal contract, tabs, list rows, status chips и form patterns.
- Russian i18n baseline.

## Setup And Health

- First-launch setup.
- Data-directory confirmation.
- Optional OpenAI-compatible provider setup.
- Health screen/overlay для Postgres, Qdrant, file-vault, providers, models, capabilities и background jobs.

## Projects And Sessions

- Projects screen.
- Chat project creation wizard.
- Default session creation.
- Project screen/session list.
- Project settings overlay.
- Project search overlay.
- Session prompt editing.
- Session-level chat model override.
- Project/session lifecycle cleanup.

## Providers And Models

- Mock provider для tests/dev.
- OpenAI-compatible adapter.
- Provider list/probe/sync/enable/default-provider.
- External provider warning.
- Manual model add wizard.
- Chat, embedding, vision и reranker model metadata.
- Separate provider model id и display name.
- Tokenizer profile/settings.
- Reranker runtime settings: endpoint, API key, model.

## Chat Runtime

- Streaming chat responses.
- Persistent messages in Postgres.
- Paginated and virtualized history.
- Message search with snippets/context.
- Message edit/delete/regenerate/rollback actions.
- Context assembler with system prompt, project settings, memory, summaries, files and recent messages.
- Context usage dialog with token estimates and include/trim/drop decisions.
- Tokenizer runtime and estimated fallback.

## Files And RAG

- File upload overlay.
- Text RAG for `.txt` and `.md`.
- Image registration metadata for common image formats.
- file-vault byte storage.
- Background ingestion pipeline: parse, chunk, embed, index, status update.
- Broad semantic file retrieval into chat context.
- File-scoped memory candidates from text ingestion.

## Memory

- Memory items, candidates and events in Postgres.
- Manual memory create/update/delete.
- Pin/unpin.
- Candidate approve/reject.
- Candidate edit before approve.
- Pin-on-approve.
- Reject reasons.
- Explicit extraction trigger.
- LLM memory extractor worker with deterministic fallback.
- Semantic memory indexing.
- Runtime memory retrieval with pinned/relevant budgets.
- Optional reranker hook.
- Memory context/debug view.
- Journal-safe memory provenance.

## Observability

- Journal overlay.
- Background jobs overlay.
- Command palette.
- Dev-only assistant message trace button and trace dialog.
- Trace storage in Postgres.
- Trace cleanup on message/session/project deletion.
- Provider settings and memory-derived content redaction.

## Testing And Packaging

- Vitest unit/component coverage across main, shared, preload and renderer.
- Playwright Electron smoke tests.
- Memory smoke for create/extract/review/runtime context.
- Windows packaged directory build.
- Packaged e2e smoke.
- Local v1 backup/export script.

## User Documentation

Full usage documentation is in `00wiki`.
