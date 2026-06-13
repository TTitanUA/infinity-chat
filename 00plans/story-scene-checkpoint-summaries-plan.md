# Story Scene Checkpoint Summaries Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add editable story-scene checkpoint summaries that are generated for sealed 2-turn ranges, reviewed by the user in the scene UI, and used as the source for final scene completion summary.

**Architecture:** Store checkpoint summaries in existing `summaries` rows with `kind = 'range'` and `metadata_json.domain = 'story-scene-checkpoint'`. A story-specific checkpoint service owns sealed-turn range selection, job enqueueing, LLM summarization, metadata updates, and IPC DTOs. The scene UI gets a dedicated summaries dialog so users can edit, approve, exclude, and regenerate checkpoints before completion.

**Tech Stack:** TypeScript, Electron IPC, Kysely/Postgres repositories, existing background job queue, React, TanStack Query, Vitest, Testing Library.

---

## File Map

- `00docs/story-scene-checkpoint-summaries-design.md`
  - Keep the design source of truth updated with the editable UI requirement.
- `src/shared/story-scene-checkpoints.ts`
  - New shared Zod schemas and DTO types for checkpoint metadata, status, list/update/regenerate payloads.
- `src/shared/ipc/contracts.ts`
  - Add `storySceneCheckpoints:*` IPC contracts.
- `src/preload/index.ts`
  - Expose `window.infinity.storySceneCheckpoints`.
- `src/main/db/repositories/summaries.ts`
  - Add story checkpoint list/update helpers around existing `summaries` table.
- `src/main/story/story-scene-checkpoint-ranges.ts`
  - Pure sealed-turn range selection.
- `src/main/story/story-scene-checkpoint-summarizer.ts`
  - Provider-backed checkpoint summarizer and prompt/parser.
- `src/main/story/story-scene-checkpoint-worker.ts`
  - Claim and run `story.scene.checkpoint.summary` jobs.
- `src/main/services/story-scene-checkpoints-service.ts`
  - IPC-facing service: list, update, approve, exclude, regenerate, enqueue due checkpoint.
- `src/main/services/story-runtime-service.ts`
  - Enqueue due checkpoint after story turns without including the latest mutable narrator response.
- `src/main/services/story-scenes-service.ts`
  - Use checkpoints for completion `sceneSummary` and enqueue/generate final tail after scene completion locks mutability.
- `src/main/services/index.ts`
  - Wire service and background runner.
- `src/features/story/story-scene-checkpoint-model.ts`
  - Window-free UI model: status labels, counters, mutable tail notice.
- `src/features/story/StorySceneCheckpointDialog.tsx`
  - Dedicated checkpoint review dialog.
- `src/features/story/session/StorySessionToolsSurface.tsx`
  - Add summaries icon/counter to scene tools.
- `src/features/story/StorySessionScreen.tsx`
  - Queries/mutations and dialog wiring.
- `tests/main/story/story-scene-checkpoint-ranges.test.ts`
  - Pure sealed range tests.
- `tests/main/story/story-scene-checkpoint-summarizer.test.ts`
  - Prompt/parser tests.
- `tests/main/services/story-scene-checkpoints-service.test.ts`
  - Service/repository behavior.
- `tests/main/services/story-scenes-service-completion.test.ts`
  - Completion uses checkpoints and handles long scenes.
- `tests/main/services/backend-services.test.ts`
  - Runner wiring.
- `tests/app/story-scene-checkpoint-model.test.ts`
  - UI model tests.
- `tests/app/story-scene-checkpoint-dialog.test.tsx`
  - Dialog behavior.
- `tests/app/story-session-tools-surface.test.tsx`
  - Toolbar icon/counter.
- `tests/app/story-session-screen.test.tsx`
  - Container wiring.
- `scripts/story-test-suite.mjs`
  - Include new curated story tests if needed.
- `tests/main/packaging/story-dev-workflow-scripts.test.ts`
  - Keep curated story test suite expectations in sync if the script changes.

## Task 1: Shared Checkpoint Types and Repository Helpers

**Files:**

- Create: `src/shared/story-scene-checkpoints.ts`
- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/db/repositories/summaries.ts`
- Test: `tests/main/db/repositories.test.ts`

- [x] **Step 1: Write failing shared/repository tests**

Add repository expectations near existing summaries tests in `tests/main/db/repositories.test.ts`:

```ts
it('lists and updates story scene checkpoint range summaries', async () => {
  const { repos, cleanup } = await createMigratedRepositories();

  try {
    const project = await repos.projects.createProject({
      title: 'Story',
      type: 'interactive-story',
    });
    const session = await repos.sessions.createSession({
      projectId: project.id,
      title: 'Scene',
      settings: { story: { sessionKind: 'scene', phase: 'ready', preparationRequired: false } },
    });
    const first = await repos.summaries.createSummary({
      projectId: project.id,
      sessionId: session.id,
      kind: 'range',
      content: 'Что произошло: Алина спорит с Артемом.',
      rangeStartMessageId: 'm1',
      rangeEndMessageId: 'm4',
      metadata: {
        domain: 'story-scene-checkpoint',
        formatVersion: 1,
        reviewStatus: 'pending',
        editedByUser: false,
        excludedFromCompletion: false,
      },
    });
    await repos.summaries.createSummary({
      projectId: project.id,
      sessionId: session.id,
      kind: 'session',
      content: 'Chat summary should not appear.',
    });

    await expect(
      repos.summaries.listStorySceneCheckpoints({
        projectId: project.id,
        sessionId: session.id,
      }),
    ).resolves.toEqual([expect.objectContaining({ id: first.id, kind: 'range' })]);

    await expect(
      repos.summaries.updateStorySceneCheckpoint({
        id: first.id,
        projectId: project.id,
        sessionId: session.id,
        content: 'Что произошло: Пользователь исправил сводку.',
        metadataPatch: { reviewStatus: 'edited', editedByUser: true },
      }),
    ).resolves.toMatchObject({
      id: first.id,
      content: 'Что произошло: Пользователь исправил сводку.',
      metadata_json: expect.objectContaining({
        domain: 'story-scene-checkpoint',
        reviewStatus: 'edited',
        editedByUser: true,
      }),
    });
  } finally {
    await cleanup();
  }
});
```

- [x] **Step 2: Run test to verify it fails**

Run:

```powershell
npx vitest run tests/main/db/repositories.test.ts -t "story scene checkpoint range summaries" --fileParallelism=false
```

Expected: fail because `listStorySceneCheckpoints` and `updateStorySceneCheckpoint` do not exist.

- [x] **Step 3: Implement shared types and repository helpers**

Create `src/shared/story-scene-checkpoints.ts` with:

- `storySceneCheckpointReviewStatusSchema = z.enum(['pending', 'edited', 'approved', 'excluded', 'error'])`;
- metadata schema with `domain: 'story-scene-checkpoint'`, `formatVersion`, `reviewStatus`, `editedByUser`, `excludedFromCompletion`, optional `memoryExtractComparison`, optional `regenerationInstructions`;
- DTO schema with `id`, `projectId`, `sessionId`, `content`, `rangeStartMessageId`, `rangeEndMessageId`, `createdAt`, `updatedAt`, metadata fields;
- IPC input schemas for list/update/approve/exclude/regenerate.

Modify `src/main/db/repositories/summaries.ts`:

- extend `SummariesRepository` with `listStorySceneCheckpoints(input)`;
- extend with `getStorySceneCheckpoint(input)`;
- extend with `updateStorySceneCheckpoint(input)`;
- filter by `project_id`, `session_id`, `kind = 'range'`, and `metadata_json ->> 'domain' = 'story-scene-checkpoint'`;
- merge `metadataPatch` into existing metadata rather than replacing it.

Modify `src/shared/ipc/contracts.ts`:

- import the new schemas;
- add `storySceneCheckpoints:list`, `storySceneCheckpoints:update`, `storySceneCheckpoints:approve`, `storySceneCheckpoints:exclude`, `storySceneCheckpoints:regenerate`.

Modify `src/preload/index.ts`:

- expose `storySceneCheckpoints.list/update/approve/exclude/regenerate`.

- [x] **Step 4: Run test to verify it passes**

Run:

```powershell
npx vitest run tests/main/db/repositories.test.ts -t "story scene checkpoint range summaries" --fileParallelism=false
```

Expected: pass.

## Task 2: Sealed Turn Range Selection and Checkpoint Job Enqueue

**Files:**

- Create: `src/main/story/story-scene-checkpoint-ranges.ts`
- Create: `tests/main/story/story-scene-checkpoint-ranges.test.ts`
- Modify: `src/main/services/story-scene-checkpoints-service.ts`
- Modify: `src/main/services/story-runtime-service.ts`
- Test: `tests/main/services/story-scene-checkpoints-service.test.ts`
- Test: `tests/main/services/story-runtime-service.scene-checkpoints.test.ts`

- [x] **Step 1: Write failing pure range tests**

Create `tests/main/story/story-scene-checkpoint-ranges.test.ts` with cases:

- `selectStorySceneCheckpointRange` returns no range after only `user1, assistant1`;
- after `user1, assistant1, user2, assistant2, user3, assistant3`, it returns `user1 -> assistant2`;
- when the previous checkpoint ended at `assistant2`, after `user3, assistant3, user4, assistant4, user5, assistant5`, it returns `user3 -> assistant4`;
- it never ends at the latest assistant message while that answer is mutable;
- in completion mode, it may include the final assistant message.

- [x] **Step 2: Run pure range test to verify it fails**

Run:

```powershell
npx vitest run tests/main/story/story-scene-checkpoint-ranges.test.ts --fileParallelism=false
```

Expected: fail because the module does not exist.

- [x] **Step 3: Implement range selection**

Implement `selectStorySceneCheckpointRange(input)`:

- input: completed user/assistant messages sorted by `order_index`, optional latest checkpoint end id, `mode: 'play' | 'completion'`, `minClosedTurns = 2`;
- group user/assistant pairs into turns;
- in `play` mode, exclude the last turn if its assistant is the latest completed assistant message;
- in `completion` mode, include the last complete turn;
- start after latest checkpoint end if present;
- return `null` if fewer than 2 sealed turns are available;
- return first contiguous 2-turn range.

- [x] **Step 4: Run pure range tests to verify they pass**

Run:

```powershell
npx vitest run tests/main/story/story-scene-checkpoint-ranges.test.ts --fileParallelism=false
```

Expected: pass.

- [x] **Step 5: Write failing enqueue service tests**

Create `tests/main/services/story-scene-checkpoints-service.test.ts`:

- service lists checkpoints as DTOs;
- `enqueueDueCheckpoint` enqueues `story.scene.checkpoint.summary` only when 2 sealed turns exist;
- no job is enqueued for only one sealed turn;
- duplicate active jobs for the same range are not created.

- [x] **Step 6: Implement service enqueue**

Create `src/main/services/story-scene-checkpoints-service.ts`:

- dependencies: repositories, optional `jobQueue`, optional summarizer/adapter registry for later tasks;
- `list(input)` reads repository checkpoints and maps DTOs;
- `enqueueDueCheckpoint(input)` loads project/session/recent messages/checkpoints/active jobs, uses `selectStorySceneCheckpointRange({ mode: 'play' })`, enqueues job with details `{ projectId, sessionId, rangeStartMessageId, rangeEndMessageId, source: 'background' }`;
- duplicate detection: `jobQueue.listActive()` and match type/session/range details.

Modify `src/main/services/story-runtime-service.ts`:

- accept optional `storySceneCheckpoints` dependency;
- after successful `sendTurn`, call `enqueueDueCheckpoint({ projectId, sessionId })`;
- do not enqueue after rollback/regenerate unless a later turn seals the regenerated answer.

- [x] **Step 7: Run service tests**

Run:

```powershell
npx vitest run tests/main/story/story-scene-checkpoint-ranges.test.ts tests/main/services/story-scene-checkpoints-service.test.ts --fileParallelism=false
```

Expected: pass.

## Task 3: Provider Summarizer and Background Worker

**Files:**

- Create: `src/main/story/story-scene-checkpoint-summarizer.ts`
- Create: `src/main/story/story-scene-checkpoint-worker.ts`
- Modify: `src/main/services/index.ts`
- Modify: `tests/main/services/backend-services.test.ts`
- Test: `tests/main/story/story-scene-checkpoint-summarizer.test.ts`
- Test: `tests/main/story/story-scene-checkpoint-worker.test.ts`

- [x] **Step 1: Write failing summarizer tests**

Create tests for:

- prompt contains Russian-only instruction and stable section names;
- parsed response preserves section text;
- invalid/empty provider response creates a compact fallback with `reviewStatus = 'error'` metadata rather than throwing.

- [x] **Step 2: Implement provider summarizer**

Implement `createStorySceneCheckpointSummarizer({ adapterRegistry, timeoutMs })`:

- resolve runtime chat model with `resolveRuntimeChatModel({ repositories, project, session })`;
- use selected provider/model and `adapter.completeChat`;
- prompt includes message ids, roles, content, scene title/location/opening, and tells the model to return Russian checkpoint sections;
- output is plain text, not JSON, because the UI lets user edit prose sections;
- clamp to shared 5000-char content limit only as defensive validation, not as primary summary strategy.

- [x] **Step 3: Write failing worker tests**

Create `tests/main/story/story-scene-checkpoint-worker.test.ts`:

- claims only `story.scene.checkpoint.summary`;
- loads exact message range and refuses ranges containing mutable-tail messages in background source;
- writes `summaries.kind = 'range'` with checkpoint metadata;
- completes job with summary id;
- marks job failed/retryable when summarizer throws.

- [x] **Step 4: Implement worker and runner wiring**

Implement `claimAndRunStorySceneCheckpointJob`.

Modify `src/main/services/index.ts`:

- create runner using existing `createSummaryRefreshRunner` or a renamed generic runner wrapper if the type stays acceptable;
- wire `storySceneCheckpoints` service;
- include runner in `BackendServices`;
- start/stop it with other runners.

Modify `tests/main/services/backend-services.test.ts`:

- assert runner exists, starts, stops;
- assert a queued `story.scene.checkpoint.summary` job is processed through the runner.

- [x] **Step 5: Run backend worker tests**

Run:

```powershell
npx vitest run tests/main/story/story-scene-checkpoint-summarizer.test.ts tests/main/story/story-scene-checkpoint-worker.test.ts tests/main/services/backend-services.test.ts -t "checkpoint|background runners|queued" --fileParallelism=false
```

Expected: pass.

## Task 4: Checkpoint Completion Summary Integration

**Files:**

- Modify: `src/main/story/story-scene-completion.ts`
- Modify: `src/main/services/story-scenes-service.ts`
- Test: `tests/main/services/story-scenes-service-completion.test.ts`

- [x] **Step 1: Write failing completion tests**

Add tests:

- completion summary uses checkpoint contents when checkpoints exist and does not concatenate raw 30-turn transcript;
- checkpoints with `excludedFromCompletion = true` are omitted;
- pending/edited/approved checkpoints are included;
- long 30+ turn scene with checkpoints completes without `sceneSummary.text` schema failure;
- if final-tail checkpoint generation fails, completion returns a recoverable error and does not write malformed completion review.

- [ ] **Step 2: Implement completion summary builder**

Modify `buildStorySceneCompletionReview` to accept checkpoint summaries:

- load story checkpoints through repository/service;
- build `sceneSummary.text` from checkpoint contents plus final tail checkpoint, not from raw full transcript;
- keep old latest-message fallback only for scenes with no checkpoints and short transcript;
- if fallback would exceed 5000 chars, return a recoverable service error telling UI to generate checkpoints first.

Modify `story-scenes-service.complete`:

- before generating final review, call checkpoint service in completion mode to summarize final sealed tail;
- preserve existing preconditions for active messages and latest player action.

- [x] **Step 3: Run completion tests**

Run:

```powershell
npx vitest run tests/main/services/story-scenes-service-completion.test.ts --fileParallelism=false
```

Expected: pass.

## Task 5: Editable Checkpoint UI

**Files:**

- Create: `src/features/story/story-scene-checkpoint-model.ts`
- Create: `src/features/story/StorySceneCheckpointDialog.tsx`
- Modify: `src/features/story/session/StorySessionToolsSurface.tsx`
- Modify: `src/features/story/StorySessionScreen.tsx`
- Modify: `src/features/story/StorySessionScreen.module.css`
- Test: `tests/app/story-scene-checkpoint-model.test.ts`
- Test: `tests/app/story-scene-checkpoint-dialog.test.tsx`
- Test: `tests/app/story-session-tools-surface.test.tsx`
- Test: `tests/app/story-session-screen.test.tsx`

- [x] **Step 1: Write failing UI model/dialog tests**

Tests cover:

- counts checkpoints needing review (`pending`, `edited`, `error`) and ignores approved/excluded for badge count;
- formats status labels in Russian;
- renders mutable-tail notice when backend reports no checkpoint for latest mutable tail;
- editing a checkpoint calls `update`;
- approve/exclude buttons call correct handlers;
- regeneration opens instructions field and calls `regenerate`.

- [x] **Step 2: Implement model and dialog**

Implement `story-scene-checkpoint-model.ts` with pure label/counter helpers.

Implement `StorySceneCheckpointDialog.tsx` using existing shared UI:

- modal header `Сводки сцены`;
- list of checkpoint cards;
- selected checkpoint editor textarea;
- comparison warning badges;
- actions `Сохранить правку`, `Подтвердить`, `Перегенерировать с указаниями`, `Исключить из финальной сводки`, `Открыть исходные сообщения`;
- loading/error/empty states.

- [x] **Step 3: Wire toolbar and screen**

Modify `StorySessionToolsSurface`:

- add `ScrollText`/`FileText` style icon button for summaries;
- aria label includes count: `Сводки сцены: N`;
- show badge when count > 0.

Modify `StorySessionScreen`:

- query `window.infinity.storySceneCheckpoints.list({ projectId, sessionId })`;
- mutations for update/approve/exclude/regenerate;
- invalidate checkpoint query after story turn send, checkpoint mutation, completion, and regenerate;
- open dialog state.

- [x] **Step 4: Run UI tests**

Run:

```powershell
npx vitest run tests/app/story-scene-checkpoint-model.test.ts tests/app/story-scene-checkpoint-dialog.test.tsx tests/app/story-session-tools-surface.test.tsx tests/app/story-session-screen.test.tsx --fileParallelism=false
```

Expected: pass.

## Task 6: Suite Integration and Verification

**Files:**

- Modify: `scripts/story-test-suite.mjs` if new tests are missing from curated story suites.
- Modify: `tests/main/packaging/story-dev-workflow-scripts.test.ts` if suite membership changes.
- Optional: `00wiki/ai-interactive-story.md` with a short user-facing note after implementation.

- [x] **Step 1: Run focused suites**

Run:

```powershell
npx vitest run tests/main/story/story-scene-checkpoint-ranges.test.ts tests/main/story/story-scene-checkpoint-summarizer.test.ts tests/main/story/story-scene-checkpoint-worker.test.ts tests/main/services/story-scene-checkpoints-service.test.ts tests/main/services/story-scenes-service-completion.test.ts tests/app/story-scene-checkpoint-model.test.ts tests/app/story-scene-checkpoint-dialog.test.tsx tests/app/story-session-tools-surface.test.tsx tests/app/story-session-screen.test.tsx --fileParallelism=false
```

Expected: all pass.

- [x] **Step 2: Run project checks**

Run:

```powershell
npm run typecheck
npm run lint
npm run test:story
git diff --check
```

Expected: all pass.

- [ ] **Step 3: Manual test notes for user**

Report:

- how many checkpoint summaries are generated after 2 sealed turns;
- where to open `Сводки сцены`;
- how to edit/regenerate/exclude;
- how final scene completion uses approved/edited checkpoints.
