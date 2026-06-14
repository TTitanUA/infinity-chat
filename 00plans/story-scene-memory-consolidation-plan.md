# Story Scene Memory Consolidation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a scene-completion memory reflection step that consolidates new scene memory with existing active memory and softly marks superseded rows.

**Architecture:** Keep raw `memoryPromotions` as source material and backward compatibility, then add `memoryReflections` as the user-facing memory apply layer for new completion packets. Applying a reflection creates one consolidated project memory item and marks selected old memory rows with `metadata.superseded = true`. Normal memory retrieval excludes superseded rows.

**Tech Stack:** TypeScript, Electron IPC, Kysely/Postgres repositories, existing `memory_items` metadata JSON, React, TanStack Query, Vitest, Testing Library.

---

## File Map

- `00docs/story-scene-memory-consolidation-design.md`
  - Design source of truth for reflection, supersession, and UI rules.
- `src/shared/story-completion.ts`
  - Add reflection schemas and apply-step input shapes.
- `src/main/story/story-scene-memory-reflection.ts`
  - New pure builder for reflection groups from existing memory and new promotions.
- `src/main/story/story-scene-memory-reflection-regenerator.ts`
  - Optional provider-backed regeneration helper for one reflection result.
- `src/main/story/story-scene-completion.ts`
  - Build `memoryReflections` after `memoryPromotions`.
- `src/main/db/repositories/memory.ts`
  - Add superseded filtering and helper to soft-supersede memory rows while preserving metadata.
- `src/main/db/repositories/story-completion.ts`
  - Persist reflection memory items and supersede selected existing memory rows in one transaction.
- `src/main/services/story-scenes-service.ts`
  - Apply `memory-reflections` step, regenerate one reflection, and keep old raw-promotion flow for legacy packets.
- `src/shared/ipc/contracts.ts`
  - Add regenerate reflection IPC contract if the regenerator is included in the first slice.
- `src/preload/index.ts`
  - Expose regenerate reflection API.
- `src/features/story/StorySceneCompletionReviewScreen.tsx`
  - Add `Рефлексия памяти` section grouped by subject and topic.
- `src/features/story/StorySceneCompletionReviewScreen.module.css`
  - Layout for grouped reflection cards.
- `tests/main/story/story-scene-memory-reflection.test.ts`
  - Pure grouping and relation tests.
- `tests/main/services/story-scenes-service-completion.test.ts`
  - Review packet and apply-flow tests.
- `tests/main/services/memory-service.test.ts`
  - Superseded filtering tests if repository behavior is surfaced through service.
- `tests/main/services/chat-runtime-service.test.ts`
  - Context retrieval does not include superseded memory.
- `tests/app/story-scene-completion-review-screen.test.tsx`
  - Reflection section UI tests.
- `tests/shared/ipc-contracts.test.ts`
  - Contract schema coverage.
- `tests/preload/domain-api.test.ts`
  - Preload API coverage.

## Task 1: Shared Reflection Schema

**Files:**

- Modify: `src/shared/story-completion.ts`
- Test: `tests/shared/ipc-contracts.test.ts`

- [ ] **Step 1: Add failing schema tests**

Add cases that parse a completion review with:

```ts
memoryReflections: [
  {
    id: 'reflection-1',
    subject: { kind: 'character', entityId: 'character-alina', label: 'Алина', refSlug: 'CH_SESTRA_1' },
    topic: 'планы в деревне',
    relation: 'evolution',
    action: 'merge',
    existingMemory: [
      {
        id: 'old-memory',
        content: 'Алина планирует читать в саду.',
        type: 'note',
        subject: { kind: 'character', entityId: 'character-alina', label: 'Алина', refSlug: 'CH_SESTRA_1' },
        selectedForSupersede: true,
      },
    ],
    candidatePromotionIds: ['promotion-new'],
    result: {
      content: 'Алина изначально ехала читать в саду, но теперь готова попробовать речку и лес без принуждения к алкоголю.',
      type: 'note',
      priority: 0,
      pinned: false,
      confidence: 0.8,
    },
    decision: 'approved',
    supersededMemoryItemIds: [],
  },
]
```

Expected before implementation: schema rejects unknown `memoryReflections`.

- [ ] **Step 2: Implement schemas**

Add:

- `storyCompletionMemoryReflectionRelationSchema`;
- `storyCompletionMemoryReflectionActionSchema`;
- `storyCompletionExistingMemorySchema`;
- `storyCompletionMemoryReflectionResultSchema`;
- `storyCompletionMemoryReflectionSchema`;
- `memoryReflections` default `[]` on `storyCompletionReviewPacketSchema`;
- apply-step enum value `memory-reflections`;
- apply input schema for reflection edits with `id`, `decision`, `action`, `result`, `existingMemory`.

- [ ] **Step 3: Run schema tests**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts
```

Expected: pass.

## Task 2: Memory Reflection Builder

**Files:**

- Create: `src/main/story/story-scene-memory-reflection.ts`
- Modify: `src/main/story/story-scene-completion.ts`
- Test: `tests/main/story/story-scene-memory-reflection.test.ts`
- Test: `tests/main/services/story-scenes-service-completion.test.ts`

- [ ] **Step 1: Write failing pure builder tests**

Create tests:

- old Alina plan plus new changed Alina plan creates one `evolution` reflection with `action = 'merge'`;
- near identical content creates `duplicate` with `action = 'reject'`;
- no existing memory creates `new` with `action = 'create'`;
- two different subjects do not get grouped together;
- group subject `Артем и Алина` is kept separate from single-character `Алина`.

- [ ] **Step 2: Implement deterministic builder**

Implement:

```ts
export function buildStorySceneMemoryReflections(input: {
  readonly existingMemory: readonly MemoryItemRow[];
  readonly memoryPromotions: readonly StoryCompletionMemoryPromotion[];
}): StoryCompletionMemoryReflection[]
```

Rules:

- ignore existing rows with `metadata.superseded === true`;
- use promotion subject as the primary grouping key;
- infer existing subject from `metadata.subject`, `metadata.storyMemorySubject`, or the existing fallback content matcher already used for completion subjects;
- topic can be the first stable keyword phrase, capped at 80 characters;
- if normalized content similarity is high, relation `duplicate`, action `reject`;
- if same subject and shared topic terms contain plan/state verbs, relation `evolution`, action `merge`;
- otherwise relation `refinement`, action `merge` when there is related existing memory, or `new`, action `create` when none exists.

- [ ] **Step 3: Wire review builder**

In `buildStorySceneCompletionReview`:

- load active project memory for the project;
- build `memoryPromotions` exactly once;
- call `buildStorySceneMemoryReflections`;
- set `review.memoryReflections`.

Do not remove `memoryPromotions`.

- [ ] **Step 4: Run builder and completion tests**

Run:

```powershell
npm test -- tests/main/story/story-scene-memory-reflection.test.ts tests/main/services/story-scenes-service-completion.test.ts
```

Expected: pass.

## Task 3: Superseded Filtering and Persistence

**Files:**

- Modify: `src/main/db/repositories/memory.ts`
- Modify: `src/main/db/repositories/story-completion.ts`
- Modify: `src/main/chat/memory-context-retriever.ts`
- Test: `tests/main/services/memory-service.test.ts`
- Test: `tests/main/services/story-scenes-service-completion.test.ts`
- Test: `tests/main/services/chat-runtime-service.test.ts`

- [ ] **Step 1: Write failing superseded filtering tests**

Tests:

- `listActiveMemory` excludes a row whose `metadata_json.superseded` is `true`;
- `listProjectMemory` excludes superseded rows by default;
- context retrieval drops superseded rows even if semantic search returns their ids.

- [ ] **Step 2: Add repository filtering**

Add a helper:

```ts
function excludeSupersededMemory<T extends { metadata_json: unknown }>(query: T): T
```

Use SQL predicate:

```sql
metadata_json ->> 'superseded' IS DISTINCT FROM 'true'
```

Apply it to:

- `listActiveMemory`;
- `listProjectMemory`;
- `listMemoryItemsForReindex`.

Keep `getMemoryItem` and `listMemoryItemsByIds` unfiltered so audit/debug and semantic-drop logic can inspect rows.

- [ ] **Step 3: Add soft-supersede repository helper**

Add to `MemoryRepository`:

```ts
supersedeMemoryItems(input: {
  readonly ids: readonly string[];
  readonly supersededByMemoryItemId: string;
  readonly reviewId: string;
  readonly sessionId: string;
  readonly reason: string;
  readonly supersededInto: string;
}): Promise<readonly MemoryItemRow[]>
```

Implementation:

- load rows by id;
- merge metadata object;
- set supersession keys;
- update `updated_at`;
- insert `memory.superseded` events.

- [ ] **Step 4: Persist reflection apply**

Extend story completion persistence so approved reflection items:

- create one project memory item from `result`;
- store metadata:

```ts
{
  source: 'story-scene-completion-reflection',
  reviewId,
  sourceSessionId,
  subject,
  candidatePromotionIds,
  relation,
  action,
}
```

- for `merge` and `replace`, supersede selected old memory ids after the new memory id is known;
- mark review reflection as applied with `appliedMemoryItemId` and `supersededMemoryItemIds`.

Legacy packets without reflections keep using raw `memoryPromotions`.

- [ ] **Step 5: Run persistence tests**

Run:

```powershell
npm test -- tests/main/services/memory-service.test.ts tests/main/services/story-scenes-service-completion.test.ts tests/main/services/chat-runtime-service.test.ts
```

Expected: pass.

## Task 4: Completion Review UI

**Files:**

- Modify: `src/features/story/StorySceneCompletionReviewScreen.tsx`
- Modify: `src/features/story/StorySceneCompletionReviewScreen.module.css`
- Test: `tests/app/story-scene-completion-review-screen.test.tsx`

- [ ] **Step 1: Write failing UI tests**

Tests:

- renders `Рефлексия памяти`;
- groups cards by subject and topic;
- shows existing active memory and new candidate ids/content separately;
- allows editing `result.content`;
- allows changing action to `keep-both`, `merge`, `replace`, `reject`;
- allows toggling `selectedForSupersede` on existing memory;
- apply button sends `step: 'memory-reflections'`;
- old packets without `memoryReflections` still show the existing raw memory section.

- [ ] **Step 2: Implement reflection section**

Add a section before legacy memory promotions:

- header `Рефлексия памяти`;
- counters `выбрано/всего`;
- chips `От лица`, `Тема`, `Связь`, `Действие`;
- existing memory cards;
- new scene candidate list from `candidatePromotionIds`;
- textarea for consolidated result;
- checkbox per existing row for supersession;
- action select.

When `memoryReflections.length > 0`, hide raw memory promotions behind a collapsed debug/details block or omit
the old memory section from the main apply flow.

- [ ] **Step 3: Run UI tests**

Run:

```powershell
npm test -- tests/app/story-scene-completion-review-screen.test.tsx
```

Expected: pass.

## Task 5: Regenerate One Reflection With Instructions

**Files:**

- Create: `src/main/story/story-scene-memory-reflection-regenerator.ts`
- Modify: `src/main/services/story-scenes-service.ts`
- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/features/story/StorySceneCompletionReviewScreen.tsx`
- Test: `tests/main/services/story-scenes-service-completion.test.ts`
- Test: `tests/shared/ipc-contracts.test.ts`
- Test: `tests/preload/domain-api.test.ts`
- Test: `tests/app/story-scene-completion-review-screen.test.tsx`

- [ ] **Step 1: Write failing regeneration tests**

Tests:

- IPC accepts `projectId`, `sessionId`, `reviewId`, `reflectionId`, `instructions`;
- service updates only the chosen reflection result/action/relation;
- applied reflections cannot be regenerated;
- UI sends user instructions and updates local/query data after success.

- [ ] **Step 2: Implement regenerator**

Provider prompt input:

- subject;
- topic;
- relation/action;
- existing memory selected for supersession;
- new candidate contents;
- checkpoint summary snippets;
- user instructions.

Output can be plain text for the consolidated result in the first slice. Keep relation/action unchanged unless the
service parser receives an explicit JSON object in a future slice.

- [ ] **Step 3: Wire IPC and UI**

Add button `Перегенерировать с указаниями` per reflection. Use the same UX pattern as scene summary regeneration.

- [ ] **Step 4: Run regeneration tests**

Run:

```powershell
npm test -- tests/main/services/story-scenes-service-completion.test.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/app/story-scene-completion-review-screen.test.tsx
```

Expected: pass.

## Task 6: Verification

**Files:**

- Modify: `00wiki/ai-interactive-story.md` after implementation.

- [ ] **Step 1: Run focused tests**

Run:

```powershell
npm test -- tests/main/story/story-scene-memory-reflection.test.ts tests/main/services/story-scenes-service-completion.test.ts tests/main/services/memory-service.test.ts tests/main/services/chat-runtime-service.test.ts tests/app/story-scene-completion-review-screen.test.tsx tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts
```

Expected: all pass.

- [ ] **Step 2: Run project checks**

Run:

```powershell
npm run typecheck
npm run lint
git diff --check
```

Expected: all pass.

- [ ] **Step 3: Manual acceptance**

Use a test scene where Alina first plans quiet reading and later accepts a river/forest/company plan.

Expected result:

- completion page shows one `Алина / планы в деревне` reflection with relation `evolution`;
- proposed consolidated memory preserves both original and changed plan;
- applying reflection creates one active memory;
- old Alina plan has `metadata.superseded = true`;
- new scene prompt/RAG does not include the superseded old plan as an independent active memory.
