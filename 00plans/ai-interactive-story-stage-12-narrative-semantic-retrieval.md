# Stage 12 - Narrative Semantic Retrieval Implementation Plan

## Goal

Wire AI Interactive Story canon entities and events into the existing local semantic index, then use semantic hits to prioritize the existing `storyCanon` runtime context segment without changing the visible UI contract.

## Context

- Rough plan: `00plans/ai-interactive-story-rough-plan.md`, Stage 12.
- Stage 9 added the DB-first `Story canon` context segment.
- Stage 10 added user-approved project canon promotion.
- Stage 11 added session-scoped story memory extraction.
- Qdrant collections already exist for `narrative_entities` and `narrative_events`.
- Story entity/event point mappers already exist in `src/main/memory/semantic-memory-index.ts`.
- No new DB migration is needed for this stage.

## Decisions

- Keep the existing `storyCanon` provider message and context segment. Do not add a new segment or UI surface.
- Semantic search is a candidate source only. Final visibility/scoping checks must hydrate rows from Postgres and apply DB rules.
- Relations are not indexed in this stage. Runtime may include relations only when both endpoints are selected/visible entities.
- Index only:
  - active non-private story entities;
  - canon story events.
- Delete narrative vectors when entities/events become archived, draft/alternate/archived, deleted by project deletion, or otherwise not provider-visible.
- Indexing failures should not fail user-facing codex writes or completion review. They should be best-effort at service boundaries.
- Project deletion must delete narrative entity/event vectors before deleting project rows, same as file/memory vectors.
- Reindex behavior for Stage 12 is a backend helper path, not a settings UI change. Runtime retriever may use it once per project as a best-effort retry so pre-existing canon rows are backfilled even when the index is only partially populated.

## Acceptance Criteria

- Story entity/event semantic indexer embeds provider-visible canon text and upserts to `narrative_entities` / `narrative_events`.
- Story indexer deletes vectors for private/archived entities and non-canon events.
- Story codex create/update/archive entity/event paths invoke indexing when the semantic indexer is configured.
- Scene completion review approved canon events are indexed even though they bypass `storyCodexService`.
- Story runtime can use semantic hits to prioritize relevant entities/events in the existing `storyCanon` segment.
- Runtime retrieval filters out stale Qdrant hits by project, session, status, visibility, and current-scene/project event scope.
- Story-only semantic paths ensure Qdrant collections before upsert/search/delete operations.
- Trace redaction continues to redact raw `Story canon context`.
- Project deletion deletes `narrative_entities` and `narrative_events` vectors.
- Existing story canon behavior remains unchanged when semantic dependencies are not configured.

## Implementation Steps

### 1. Semantic Indexer

- [x] Add failing tests in `tests/main/story/story-canon-semantic-indexer.test.ts`.
- [x] Create `src/main/story/story-canon-semantic-indexer.ts`.
- [x] Build entity text from `name`, `kind_id`, and `summary`.
- [x] Build event text from `summary`, `scene_key`, and `story_time`.
- [x] Upsert active non-private entities and canon events.
- [x] Delete non-visible entities/events by id.

### 2. Semantic Retriever

- [x] Add failing tests in `tests/main/story/story-canon-semantic-retriever.test.ts`.
- [x] Create `src/main/story/story-canon-semantic-retriever.ts`.
- [x] Embed the query, search narrative collections with `projectId` filters, over-fetch, hydrate from repository lists, re-check visibility/scopes, and return ordered selected ids/scores.
- [x] Keep Qdrant payload as optimization only; never trust it as final authorization.

### 3. Canon Context Integration

- [x] Extend `buildStoryCanonContext` with optional semantic retrieval input.
- [x] Preserve current DB-first fallback when no retriever/query is provided or search fails.
- [x] Prioritize semantic hit entities/events before applying existing max counts.
- [x] Keep relation inclusion bounded to selected visible entity endpoints.
- [x] Update runtime calls for narrator turns and choice generation to pass a semantic query.
- [x] Preserve context-state preview behavior when no latest query exists.

### 4. Service Wiring

- [x] Add optional story semantic indexer to `createStoryCodexService`.
- [x] Add optional story semantic indexer to `createStoryScenesService` for approved completion events.
- [x] Wire indexer/retriever in `createBackendServices` when `semanticIndex` and `embeddingRuntime` are available.
- [x] Ensure best-effort indexing errors are swallowed/logged rather than breaking codex writes.

### 5. Project Cleanup And Reindex

- [x] Extend project deletion targets with story entity/event vector ids.
- [x] Delete `narrative_entities` and `narrative_events` during project deletion cleanup.
- [x] Add a focused backend reindex helper and retriever retry for pre-existing story canon rows.

### 6. Wiki And Verification

- [x] Update `00wiki/ai-interactive-story.md` with semantic canon retrieval behavior.
- [x] Run targeted tests for story semantic index/retrieval, story runtime, story codex/scenes services, and projects cleanup.
- [x] Run `npm run typecheck`, `npm run lint`, touched-files prettier, `git diff --check`.
- [x] Run full `npm run test` and `npm run build`.
- [x] Commit as `Add story narrative semantic retrieval`.

## Touched Files Forecast

- Create `src/main/story/story-canon-semantic-indexer.ts`.
- Create `src/main/story/story-canon-semantic-retriever.ts`.
- Create `src/main/story/story-canon-semantic-reindexer.ts`.
- Modify `src/main/story/story-canon-context.ts`.
- Modify `src/main/services/story-runtime-service.ts`.
- Modify `src/main/services/story-codex-service.ts`.
- Modify `src/main/services/story-scenes-service.ts`.
- Modify `src/main/services/index.ts`.
- Modify `src/main/db/repositories/projects.ts`.
- Modify `src/main/services/projects-service.ts`.
- Add tests under `tests/main/story/`.
- Extend service tests under `tests/main/services/`.
- Update `00wiki/ai-interactive-story.md`.

## Risks

- Semantic retrieval must not become an authorization layer. Always re-check hydrated DB rows.
- Best-effort indexing can lag behind DB writes; runtime must remain correct with stale or missing vectors.
- Completion review writes canon through a separate repository path, so service wiring must cover it.
- Existing context redaction relies on the `Story canon context:` prefix; keep that prefix stable.
- Large stage scope can sprawl. Keep UI and IPC reindex controls out of this stage unless tests prove a backend-only path is insufficient.
