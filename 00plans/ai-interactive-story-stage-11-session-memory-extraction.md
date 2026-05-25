# Stage 11 - Session Memory Extraction Implementation Plan

## Goal

Connect AI Interactive Story narrator turns to the existing memory extraction job pipeline, while keeping extracted story memory session-scoped until the Stage 10 completion review promotes approved items into project memory/canon.

## Context

- Rough plan: `00plans/ai-interactive-story-rough-plan.md`.
- Stage 10 added manual completion review and project-level promotion.
- Existing chat memory extraction already has:
  - `MemoryExtractionPolicy` for automatic job enqueue/debounce;
  - `memory.extract` jobs;
  - `MemoryExtractionRunner`;
  - `claimAndRunMemoryExtractionJob`;
  - deterministic and LLM memory candidate extractors;
  - `memory_candidates` review UI and repository deduplication.
- Stage 11 should reuse this pipeline instead of adding a story-only queue.

## Decisions

- Do not add a migration.
- Do not add a new story memory review route/drawer in this stage.
- Do not call `memory.approveCandidate` from story completion. Stage 10 remains the only durable promotion path.
- Add story metadata to automatic extraction jobs:
  - `source: "story-narrator-turn"`;
  - `candidateScopeType: "session"`;
  - source `runId`, `userMessageId`, and `assistantMessageId`.
- Keep chat extraction behavior unchanged:
  - default `source: "chat-completion"`;
  - project-scoped candidate behavior remains as-is.
- Normalize story extraction candidates inside the worker to `scopeType: "session"`, `projectId`, and `sessionId` from the claimed job.
- Story extraction jobs are best-effort. Stale story jobs complete successfully with zero candidates instead of failing.
- Stale story job conditions:
  - source user/assistant message missing;
  - wrong project/session;
  - wrong roles or non-complete status;
  - assistant is not after the user message;
  - scene is already `completed` or not a prepared ready/playing story scene.
- For story jobs, duplicate enqueue detection should only block a queued job with the same `assistantMessageId`; an old queued job from a rolled-back turn must not block extraction for a regenerated turn.
- Completion review should include only pending candidates that are explicitly session-scoped and belong to the completed scene.
- Approved session candidates are still promoted only by `storyScenes:applyCompletionReview`, which creates new project memory rows.

## Acceptance Criteria

- Successful story narrator turns enqueue a `memory.extract` job when project story memory is enabled and automatic extraction is enabled.
- Story automatic extraction jobs carry `source: "story-narrator-turn"` and `candidateScopeType: "session"` details.
- Story automatic extraction jobs create only `memory_candidates.scope_type = "session"` rows.
- Story extraction does not create project memory or project-scoped candidates.
- Provider/runtime failures do not enqueue story memory extraction.
- `memoryEnabled: false` in story project settings skips automatic story extraction.
- Disabled app memory automatic extraction skips automatic story extraction.
- A queued extraction for an old story assistant turn does not block a new regenerated assistant turn.
- Stale story jobs complete with zero candidates and `skippedReason: "stale-story-turn"`.
- Story jobs for completed scenes complete with zero candidates.
- Completion review includes pending session-scoped story candidates from the current scene and excludes project/global/other-session candidates.
- Existing chat memory extraction tests continue to pass unchanged.

## Implementation Steps

### 1. Policy source and duplicate behavior

- [x] Extend `MemoryExtractionPolicyInput` with optional `source` and `candidateScopeType`.
- [x] Preserve current default chat behavior and payload shape.
- [x] Add story-specific duplicate detection by `assistantMessageId`.
- [x] Add policy tests for regenerated story turns and same-assistant duplicate blocking.

### 2. Worker story normalization and stale checks

- [x] Add story job detection from `job.details_json.source`.
- [x] Validate story source messages and scene phase before extraction persistence.
- [x] Normalize story candidates to `scopeType: "session"`.
- [x] Complete stale/completed-scene story jobs with zero candidates.
- [x] Add worker tests for session scope, stale message skip, and completed scene skip.

### 3. Story runtime enqueue

- [x] Add `memoryExtractionPolicy` to `StoryRuntimeContextDependencies`.
- [x] Read app memory settings in `createNarratorResponse`.
- [x] After successful narrator completion and mechanics metadata update, call policy with story source/session target.
- [x] Pass the policy from `createBackendServices`.
- [x] Add runtime/backend wiring tests.

### 4. Completion review filtering

- [x] Filter completion review candidates to `scope_type === "session"` and current `session_id`.
- [x] Add service tests that include session candidates and exclude project/global/other-session candidates.

### 5. Wiki

- [x] Update `00wiki/ai-interactive-story.md` to mention automatic session-scoped memory extraction during active scenes and promotion through completion review only.

### 6. Verification and commit

Run targeted checks:

```powershell
npm test -- tests/main/memory/memory-extraction-policy.test.ts tests/main/memory/memory-extraction-worker.test.ts tests/main/services/story-runtime-service.test.ts tests/main/services/backend-services.test.ts tests/main/services/story-scenes-service.test.ts -- --runInBand
npm run typecheck
npm run lint
npm exec -- prettier --check 00plans/ai-interactive-story-stage-11-session-memory-extraction.md 00wiki/ai-interactive-story.md src/main/memory/memory-extraction-policy.ts src/main/memory/memory-extraction-worker.ts src/main/services/story-runtime-service.ts src/main/services/index.ts src/main/story/story-scene-completion.ts tests/main/memory/memory-extraction-policy.test.ts tests/main/memory/memory-extraction-worker.test.ts tests/main/services/story-runtime-service.test.ts tests/main/services/backend-services.test.ts tests/main/services/story-scenes-service.test.ts --ignore-unknown
git diff --check
```

Then run full required checks:

```powershell
npm run test
npm run build
```

Commit after verification:

```powershell
git add 00plans/ai-interactive-story-stage-11-session-memory-extraction.md 00wiki/ai-interactive-story.md src/main/memory/memory-extraction-policy.ts src/main/memory/memory-extraction-worker.ts src/main/services/story-runtime-service.ts src/main/services/index.ts src/main/story/story-scene-completion.ts tests/main/memory/memory-extraction-policy.test.ts tests/main/memory/memory-extraction-worker.test.ts tests/main/services/story-runtime-service.test.ts tests/main/services/backend-services.test.ts tests/main/services/story-scenes-service.test.ts
git commit -m "Add story session memory extraction"
```

## Risks

- Late debounced jobs can finish after scene completion; stale completed-scene skip prevents new candidates from appearing after review.
- If story extraction remains project-scoped, temporary scene facts can leak into long-term continuity. Worker normalization is the guard.
- If duplicate detection stays project/session-wide for story jobs, rollback/regenerate can suppress extraction for the replacement narrator turn.
- The existing memory drawer can show broad project/session candidates. Stage 11 avoids new UI until a narrower story-specific preview is needed.
