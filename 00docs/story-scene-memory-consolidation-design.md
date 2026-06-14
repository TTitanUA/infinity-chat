# Story Scene Memory Consolidation

Status: design draft approved for implementation planning.
Updated: 2026-06-14.

## Problem

Scene completion can produce several correct memory statements that are unsafe as independent active memories.
For example:

- Алина планирует в деревне читать в саду у дедушки, изучать его старые записи по ботанике и слушать тишину.
- Алина готова попробовать дикий образ жизни Артема: речка, лес, компания, если ей не будут навязывать пиво.

Both statements can be true in context. The first captures the original plan. The second captures how the plan
changed during the scene. If both are stored as equal active memories, RAG can surface them as competing current
facts. If the first is simply deleted, the story loses the useful context that Alina did not start from the new
position.

Scene completion therefore needs a reflection and consolidation step before durable memory is written.

## Goals

- Group completion memory by narrative subject and theme, not only by storage scope.
- Let the user see existing active memory next to new scene candidates.
- Let the user approve a consolidated memory statement that preserves evolution without duplicating stale facts.
- Soft-mark superseded memories with metadata instead of deleting them or changing DB status.
- Exclude superseded memory from normal RAG/context assembly.
- Preserve provenance so old memory can be inspected in debug/history views.
- Keep canon/world facts separate from character or group subjective memory.

## Non-Goals

- Do not build a full temporal knowledge graph in this slice.
- Do not physically delete or archive superseded memory rows.
- Do not make the LLM decide silently which memories are removed from active context.
- Do not merge canon events and character memory into one review surface.

## Memory Subject Rule

Every memory reflection item has a subject:

- `character`: one story character, displayed by `attributes.name` when available.
- `group`: a small group such as `Артем и Алина`.
- `world`: objective world/canon memory only.

For characters, the narrative name is read only from `attributes.name`. UI labels such as `Сестра` or
`Протагонист` are fallback/display role labels and must not replace the narrative name in prompts, review, or
RAG-facing text.

## Reflection Relation Types

The review layer classifies the relation between existing memory and new scene memory:

- `new`: no meaningful active memory exists yet.
- `duplicate`: the new candidate repeats an existing active memory.
- `refinement`: the new candidate adds detail without changing the meaning.
- `evolution`: the new candidate changes the current state while the previous state remains useful as history.
- `replacement`: the old memory is now wrong or obsolete.
- `conflict`: the model cannot safely decide; the user must choose.

The Alina example is `evolution`.

## User Actions

Each reflection group has a selected action:

- `create`: create the proposed result as a new active memory.
- `merge`: create one consolidated active memory and mark selected existing memories as superseded.
- `keep-both`: create the new memory and keep existing memory active.
- `replace`: create the new memory and mark selected existing memories as superseded.
- `reject`: do not create the new memory.

For `merge` and `replace`, old memory rows remain in the database with `status = active`, but they are hidden
from normal retrieval by `metadata.superseded = true`.

## Superseded Metadata

Soft supersession metadata is stored on the old memory item:

```json
{
  "superseded": true,
  "supersededAt": "2026-06-14T10:00:00.000Z",
  "supersededByMemoryItemId": "mem_new",
  "supersededByReviewId": "review_id",
  "supersededInSessionId": "scene_session_id",
  "supersededReason": "merged-by-story-scene-completion",
  "supersededInto": "Алина изначально ехала в деревню за тишиной..."
}
```

The metadata is intentionally additive. Existing metadata keys such as `subject`, `source`, `extractor`, and
`storyMemorySubject` must be preserved.

## Review Packet Additions

`StoryCompletionReviewPacket` gets a new optional/defaulted field:

```ts
memoryReflections: StoryCompletionMemoryReflection[]
```

`StoryCompletionMemoryReflection`:

```ts
{
  id: string;
  subject: StoryCompletionMemorySubject;
  topic: string;
  relation: 'new' | 'duplicate' | 'refinement' | 'evolution' | 'replacement' | 'conflict';
  action: 'create' | 'merge' | 'keep-both' | 'replace' | 'reject';
  existingMemory: Array<{
    id: string;
    content: string;
    type: StoryCompletionMemoryType;
    subject: StoryCompletionMemorySubject;
    selectedForSupersede: boolean;
  }>;
  candidatePromotionIds: string[];
  result: {
    content: string;
    type: StoryCompletionMemoryType;
    priority: number;
    pinned: boolean;
    confidence?: number | null;
  };
  decision: 'approved' | 'rejected';
  appliedMemoryItemId?: string;
  supersededMemoryItemIds: string[];
}
```

`memoryPromotions` remains in the packet as raw source material and for backward compatibility with old packets.
When `memoryReflections` is present and non-empty, the completion screen applies memory through the reflection
step, not through raw promotions.

## Reflection Builder

The first implementation should be deterministic and review-first:

1. Build raw `memoryPromotions` from session memory and pending scene candidates.
2. Load active project memory visible to this story project, excluding `metadata.superseded = true`.
3. Infer subject for existing memory from `metadata.subject`, `metadata.storyMemorySubject`, or content.
4. For each new promotion, find related existing memory with the same subject or group overlap.
5. Score relation by normalized text overlap and key Russian verbs such as `планирует`, `готова`, `любит`,
   `считает`, `боится`, `стремится`.
6. Create a reflection group:
   - no related memory: `new` + `create`;
   - near same content: `duplicate` + `reject`;
   - same subject/topic with additive detail: `refinement` + `merge`;
   - old/current-state wording plus changed state: `evolution` + `merge`;
   - direct contradiction: `conflict` + `keep-both` or user review required.

The deterministic builder should prefer safe review over cleverness. If it is uncertain, it should use
`conflict` and keep both active until the user edits or rejects.

## Optional AI Regeneration

The screen should support regenerating a reflection result with user instructions. The model receives:

- subject and topic;
- selected existing memory;
- selected new candidates;
- checkpoint summaries;
- user instructions.

The model returns only the consolidated Russian memory text and a suggested relation/action. The user still
approves the final result.

## Completion Review UI

The completion page gets a section `Рефлексия памяти`.

Grouping:

- first by subject: `Алина`, `Артем`, `Артем и Алина`, `мир`;
- then by topic: `планы в деревне`, `отношение к Артему`, `самообраз Алина`;
- each group shows relation/action chips.

Each group shows:

- existing active memory cards;
- new scene candidates;
- proposed consolidated memory textarea;
- checkboxes for which existing memories will become `superseded`;
- action selector;
- buttons `Сохранить`, `Перегенерировать с указаниями`, `Отклонить`.

For the Alina example the proposed result should be:

```text
Алина изначально ехала в деревню за тишиной, чтением в саду и ботаническими записями деда. После разговора с Артемом она готова попробовать речку, лес и компанию, но не принимает принуждение к алкоголю.
```

## Apply Flow

Applying the memory reflection step:

1. Validate the review is still pending.
2. For each approved reflection whose action is not `reject`:
   - create the consolidated project memory item from `result`;
   - preserve `subject`, `source`, `reviewId`, `sourceSessionId`, and `candidatePromotionIds` in metadata.
3. For `merge` and `replace`, update selected existing memory rows:
   - merge existing metadata;
   - set `superseded = true`;
   - add supersession metadata listed above;
   - add a `memory.superseded` event.
4. Mark the reflection with `appliedMemoryItemId` and `supersededMemoryItemIds`.
5. Do not re-apply an already applied reflection.

Finalizing the completion review must refuse to finalize while approved reflections remain unapplied.

## RAG and Retrieval Rules

Normal memory retrieval excludes superseded memory:

- `listActiveMemory` should exclude `metadata_json ->> 'superseded' = 'true'` by default.
- `listProjectMemory` should also exclude superseded memory by default.
- The context retriever should defensively filter superseded rows before pinned and semantic selection.
- Semantic index hits for old superseded rows may still exist, but they must be dropped after row loading.

Debug or memory-management UI can add an explicit `includeSuperseded` option later. This slice only needs normal
RAG and completion review to avoid using superseded memory.

## Testing

Core tests:

- completion review builds an `evolution` reflection for an old Alina plan plus a changed Alina plan.
- applying a `merge` reflection creates one new memory item and marks the old item as `metadata.superseded`.
- old metadata is preserved while supersession metadata is added.
- superseded memory is excluded from list/retrieval/context assembly by default.
- raw `memoryPromotions` are not applied when `memoryReflections` exist.
- old completion packets without `memoryReflections` still use the existing memory promotion flow.
- UI groups reflections by subject and topic and shows existing vs new memory separately.
- user can edit the consolidated result and select which existing memory rows are superseded.
- regeneration with instructions updates only the reflection draft, not durable memory.
