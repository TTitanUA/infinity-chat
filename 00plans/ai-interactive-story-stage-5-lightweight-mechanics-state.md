# AI Interactive Story - Stage 5 Lightweight Mechanics State

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> Superseded note (2026-06-06): Stage 6.18 disabled the active post-turn mechanics delta path. This
> document remains a historical/storage reference only; do not use it as the basis for new Story behavior
> unless it is rewritten against `00docs/ai-interactive-story-story-first-guardrails.md`.

**Goal:** Add DB-backed session mechanics state for interactive-story scenes and apply validated state deltas after narrator turns.

**Architecture:** Store story mechanics as append-only session snapshots plus per-turn deltas in Postgres. The story runtime reads the latest session snapshot into narrator context, runs the narrator normally, then performs a compact non-visible mechanics extraction request and applies the validated delta to session state only. Rollback/regenerate rely on message-linked cascade deletion plus fresh snapshots so branch state is restored predictably.

**Tech Stack:** Electron backend, TypeScript, Zod, Kysely/Postgres migrations, provider adapters, Vitest Postgres integration tests.

---

## Stage Scope

This stage is backend/runtime mechanics state only. It does not build story UI, choice generation, character-agent orchestration, canon promotion, semantic retrieval, or scene completion.

Required behavior:

- Create structured story state schemas for Slice of life mechanics.
- Persist initial and per-turn session state snapshots in Postgres.
- Persist applied story state deltas linked to the user and assistant messages that produced them.
- Include current story state in narrator provider context.
- After a completed narrator turn, request a compact mechanics delta from the model, parse it, validate it, clamp stat updates, and apply it to session state.
- Store mechanics debug metadata on the assistant message without changing visible prose.
- If mechanics extraction fails, keep the narrator turn complete and record non-fatal mechanics error metadata without changing state.
- Rollback/regenerate must delete obsolete branch-linked deltas/snapshots and apply a new branch state deterministically.
- Mechanics remain session-scoped. Project memory/canon must not be updated in this stage.

Out of scope:

- Generated choices.
- Production story debug UI.
- Character agent mechanics.
- Automatic event/entity extraction.
- Scene completion/canon promotion.
- Semantic retrieval over story state.

## Data Model

Add two tables:

- `story_state_snapshots`
  - `id`
  - `project_id`
  - `session_id`
  - `source_message_id` nullable, references `messages(id) ON DELETE CASCADE`
  - `revision`
  - `state_json`
  - `created_at`
  - unique `(session_id, revision)`
  - unique `source_message_id` where non-null

- `story_state_deltas`
  - `id`
  - `project_id`
  - `session_id`
  - `user_message_id`, references `messages(id) ON DELETE CASCADE`
  - `assistant_message_id`, references `messages(id) ON DELETE CASCADE`
  - `base_snapshot_id`, references `story_state_snapshots(id) ON DELETE SET NULL`
  - `resulting_snapshot_id`, references `story_state_snapshots(id) ON DELETE CASCADE`
  - `delta_json`
  - `created_at`
  - unique `assistant_message_id`

The initial snapshot for a scene uses `source_message_id = null` and `revision = 0`. It is derived from `projects.settings_json.story.mechanics.stats` and confirmed scene preparation.

## Shared State Shape

Create `src/shared/story-state.ts` with Zod schemas:

- `storyMechanicsStatStateSchema`
- `storyMechanicsStateSchema`
- `storyMechanicsStateDeltaSchema`
- `createInitialStoryMechanicsState(projectSettings, sceneSetup)`
- `applyStoryMechanicsDelta(state, delta)`

State shape:

```ts
{
  version: 1,
  stats: [
    { id, label, min, max, value, note? }
  ],
  flags: Record<string, boolean | string | number>,
  scene: {
    location: string,
    participants: string[],
    timeBlock: string | null,
    toneTags: string[],
    objective: string | null
  }
}
```

Delta shape:

```ts
{
  version: 1,
  stats: [
    { id: string, delta?: number, value?: number, reason?: string }
  ],
  flags: [
    { id: string, value: boolean | string | number, reason?: string }
  ],
  scene?: {
    location?: string,
    timeBlock?: string | null,
    toneTags?: string[],
    objective?: string | null
  },
  debug: {
    mechanicsUsed: string[],
    rationale: string
  }
}
```

Rules:

- Unknown stat ids are ignored but recorded in debug metadata as rejected changes.
- Stat values are clamped to their configured `min`/`max`.
- Either `delta` or `value` can be used for a stat change. If both are provided, `value` wins.
- Flags are session state only.
- Scene updates are session state only.

## Task 1: Story State Schemas, Migration, Repository

**Files:**

- Create: `src/shared/story-state.ts`
- Create: `migrations/postgres/0014_story_state.sql`
- Modify: `src/main/db/postgres-migrations.ts`
- Modify: `src/main/db/schema.ts`
- Create: `src/main/db/repositories/story-state.ts`
- Modify: `src/main/db/repositories/index.ts`
- Test: `tests/shared/story-state.test.ts`
- Test: `tests/main/story/story-state-repository.test.ts`

- [x] **Step 1: Write failing shared state tests**

Add tests proving:

- initial state is derived from Slice of life project stats and scene setup;
- stat delta updates clamp to min/max;
- explicit stat value wins over delta;
- unknown stat changes are ignored and returned as rejected debug entries;
- flags and scene fields are applied without touching project settings.

Run:

```powershell
npm run test -- tests/shared/story-state.test.ts
```

Expected RED: `@shared/story-state` is missing.

- [x] **Step 2: Implement shared state schemas and apply helper**

Implement Zod schemas plus:

- `createInitialStoryMechanicsState({ projectSettings, sceneSetup })`;
- `applyStoryMechanicsDelta({ state, delta })`.

The apply helper returns:

```ts
{
  state: StoryMechanicsState;
  appliedDelta: StoryMechanicsStateDelta;
  rejectedChanges: {
    kind: string;
    id: string;
    reason: string;
  }
  [];
}
```

- [x] **Step 3: Write failing repository/migration tests**

Add tests proving:

- migration creates `story_state_snapshots` and `story_state_deltas`;
- `getOrCreateInitialSnapshot` creates one revision-0 snapshot per session;
- `applyDelta` creates a delta row and a new snapshot linked to the assistant message;
- deleting messages after a target user message cascades branch snapshots/deltas;
- current snapshot after rollback/regenerate branch deletion returns the expected earlier state.

Run:

```powershell
npm run test -- tests/main/story/story-state-repository.test.ts
```

Expected RED: repository/tables are missing.

- [x] **Step 4: Implement migration, schema, repository**

Add migration `0014_story_state.sql`, register it in `postgres-migrations.ts`, update `InfinityDatabase`, and add `createStoryStateRepository(db)` to `createRepositories`.

Repository methods:

- `getOrCreateInitialSnapshot(input)`;
- `getCurrentSnapshot(input)`;
- `applyDelta(input)`;
- `listDeltasForSession(sessionId)`.

Use DB constraints and message foreign keys for branch cleanup.

- [x] **Step 5: Verify Task 1**

Run:

```powershell
npm run test -- tests/shared/story-state.test.ts tests/main/story/story-state-repository.test.ts
npm run typecheck
```

Expected GREEN.

## Task 2: Runtime Context And Mechanics Extraction

**Files:**

- Modify: `src/main/story/story-runtime-context.ts`
- Create: `src/main/story/story-state-delta-extractor.ts`
- Modify: `src/main/services/story-runtime-service.ts`
- Test: `tests/main/story/story-state-delta-extractor.test.ts`
- Test: `tests/main/services/story-runtime-service.test.ts`

- [x] **Step 1: Write failing extractor tests**

Add tests proving:

- extractor calls the provider with a strict JSON-only mechanics prompt;
- streamed extractor JSON is accumulated and parsed;
- invalid JSON or invalid schema returns a non-fatal extraction failure result;
- extraction result includes validated delta and raw provider text for debug metadata.

Run:

```powershell
npm run test -- tests/main/story/story-state-delta-extractor.test.ts
```

Expected RED: extractor is missing.

- [x] **Step 2: Implement non-visible delta extractor**

Create `extractStoryStateDelta(input)` that uses the same provider adapter as narrator but does not emit runtime stream events.

Input includes:

- current state before the turn;
- user action;
- narrator prose;
- project/session ids for debug context;
- provider/model/settings.

Output is a discriminated result:

- `{ ok: true, delta, rawText }`
- `{ ok: false, error, rawText }`

The extractor must not throw for provider/schema/JSON failures. It returns `ok: false` so story narration remains complete.

- [x] **Step 3: Add current state to narrator context**

Update `buildStoryRuntimeContext` to accept `state?: StoryMechanicsState` and include a compact "Current session mechanics state" section in the system prompt.

Add service tests proving provider context includes:

- current stat ids/values;
- flags;
- scene state.

- [x] **Step 4: Apply mechanics after completed narrator turns**

Update `story-runtime-service.ts`:

- before narrator call, load or create current state snapshot;
- pass current state into story context;
- on completed provider response, run extractor;
- if extractor succeeds, apply the delta through `repositories.storyState.applyDelta`;
- update assistant message metadata with:
  - `story.mechanics.stateBeforeSnapshotId`;
  - `story.mechanics.deltaId`;
  - `story.mechanics.stateAfterSnapshotId`;
  - `story.mechanics.delta`;
  - `story.mechanics.rejectedChanges`;
  - `story.mechanics.extractionRawText`;
- if extractor fails, update assistant message metadata with:
  - `story.mechanics.stateBeforeSnapshotId`;
  - `story.mechanics.error`;
  - `story.mechanics.extractionRawText`.

Do not modify visible assistant prose.

- [x] **Step 5: Verify Task 2**

Run:

```powershell
npm run test -- tests/main/story/story-state-delta-extractor.test.ts tests/main/services/story-runtime-service.test.ts tests/main/runtime/conversation-runner.test.ts tests/main/services/chat-runtime-service.test.ts
npm run typecheck
```

Expected GREEN.

## Task 3: Rollback/Regenerate State Safety

**Files:**

- Modify: `src/main/services/story-runtime-service.ts`
- Test: `tests/main/services/story-runtime-service.test.ts`

- [x] **Step 1: Write failing rollback/regenerate state tests**

Add tests proving:

- two completed story turns produce revision 0, 1, and 2 snapshots;
- rollback to the first user message deletes branch-linked snapshots/deltas and new response creates revision 1 from the initial state;
- regenerate deletes the old assistant-linked delta/snapshot and creates a replacement delta/snapshot;
- failed narrator turns do not apply mechanics deltas;
- failed mechanics extraction keeps the story turn complete and current state unchanged.

Run:

```powershell
npm run test -- tests/main/services/story-runtime-service.test.ts
```

Expected RED for missing rollback/regenerate state handling.

- [x] **Step 2: Implement missing rollback/regenerate state safety**

If FK cascade is not sufficient for a test case, add explicit repository cleanup by message order after `deleteMessagesAfter`. Keep this cleanup scoped to the session and do not touch project-level story data.

- [x] **Step 3: Verify Task 3**

Run:

```powershell
npm run test -- tests/main/services/story-runtime-service.test.ts tests/main/story/story-state-repository.test.ts
npm run typecheck
```

Expected GREEN.

## Final Verification

Run:

```powershell
npm run test -- tests/shared/story-state.test.ts tests/main/story/story-state-repository.test.ts tests/main/story/story-state-delta-extractor.test.ts tests/main/runtime/conversation-runner.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/services/story-runtime-service.test.ts tests/main/db/postgres-migration-runner.test.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
npm run typecheck
npm run lint
npm exec prettier -- --check 00plans/ai-interactive-story-stage-5-lightweight-mechanics-state.md src/shared/story-state.ts migrations/postgres/0014_story_state.sql src/main/db/postgres-migrations.ts src/main/db/schema.ts src/main/db/repositories/story-state.ts src/main/db/repositories/index.ts src/main/story/story-runtime-context.ts src/main/story/story-state-delta-extractor.ts src/main/services/story-runtime-service.ts tests/shared/story-state.test.ts tests/main/story/story-state-repository.test.ts tests/main/story/story-state-delta-extractor.test.ts tests/main/services/story-runtime-service.test.ts
git diff --check
```

Expected GREEN.
