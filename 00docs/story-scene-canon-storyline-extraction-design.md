# Story Scene Canon & Storyline Extraction

Status: design draft for implementation planning.
Updated: 2026-06-14.

## Problem

Playing a scene currently produces nothing in the `Канон` (`rule`) layer or the `Линии истории`
(`quest`) layer. Scene completion only re-surfaces codex events that already exist for the session,
and nothing creates those events during play:

- `buildStorySceneCompletionReview` builds `canonEvents` solely from
  `repositories.storyCodex.listEvents({ projectId, sessionId })`
  (`src/main/story/story-scene-completion.ts`).
- The narrator runtime never calls `createEvent`; story events are only created at completion-apply,
  in the Codex drawer, or via Story Hub draft extraction. A normally played scene therefore has zero
  session events.
- Result: the review's `Канон` section is empty, finalize writes nothing structured to canon, and no
  storyline is created or updated.

The only durable artifact today is the approved **scene summary**, which is written as a
project story event `kind: 'scene-summary'` (`src/main/services/story-scenes-service.ts`). That is a
single timeline summary, not the structured `rule` canon facts a user sees in the `Канон` layer, and
not a storyline.

Scene completion therefore needs an LLM extraction step that proposes structured canon facts and
storyline updates from the played scene, review-first.

## Goals

- At scene completion, propose **new and refined canon facts** as `rule` entity candidates.
- At scene completion, propose **new storylines and updates to existing storylines** as `quest`
  entity candidates.
- Show existing matching canon/storyline next to the new candidate so the user can compare.
- Keep everything review-first: the user edits, approves, or rejects each candidate; only approved
  candidates persist.
- Auto-run one extraction pass during `complete()` and persist results into the stored review packet;
  re-fetching the review reads the stored packet without re-running the model.
- Support regenerating a canon-fact or storyline candidate with user instructions, like the existing
  scene-summary and memory-reflection regenerators.
- Persist approved canon facts as `rule` entities and storylines as `quest` entities through the
  existing codex repositories, so they appear in the Hub layers and open in the dedicated screens
  (`StoryCanonScreen`, `StoryStorylineScreen`).
- Reuse the existing injected-LLM-pass pattern and the Hub canon/storyline extraction prompt/parser
  concepts.

## Non-Goals

- Do not create game mechanics, op-DSL resolution, or objective world ticks. Extracted facts/lines are
  editorial review aids (see `00docs/ai-interactive-story-story-first-guardrails.md`).
- Do not auto-apply anything during scene play or without explicit user approval.
- Do not rewrite source lore files or existing canon automatically; updates are explicit per-candidate
  `update` actions on selected existing entities.
- Do not replace the existing `canonEvents` (timeline events) or `scene-summary` event. Canon facts are
  additive and separate.
- Do not build a full temporal/causal storyline graph in this slice.

## Relationship To Existing Completion Data

The review packet keeps its current fields. Two new arrays are added:

- `canonEvents` (existing) -> project story **events** (timeline). Unchanged.
- `canonFacts` (new) -> `rule` **entities** (the `Канон` layer cards). The thing users expect after a
  scene.
- `storylineUpdates` (new) -> `quest` **entities** (the `Линии истории` layer cards).

`memoryPromotions` / `memoryReflections` remain the memory path and are untouched.

## Extraction Subject Model

Each extracted candidate carries a `relation` against current project canon/storylines:

- `new`: no meaningful existing entity matched.
- `refinement`: matches an existing entity and only adds/sharpens detail.
- `evolution` (storylines only): the line's current state changed while history stays useful.
- `duplicate`: repeats an existing entity; default action `skip`.
- `conflict`: the model is unsure or the candidate contradicts existing canon; needs user decision.

Matching against existing entities uses `refSlug` first, then narrative name (`attributes.name`),
then summary/text overlap. Narrative names follow the existing rule: read from `attributes.name`, not
from UI labels (`00docs/story-entity-identity-display-design.md`).

Each candidate has an `action`:

- canon facts: `create` (new `rule`), `update` (patch matched `rule`), `skip`.
- storylines: `create` (new `quest`), `update` (patch matched `quest`), `skip`.

## Review Packet Additions

`StoryCompletionReviewPacket` (in `src/shared/story-completion.ts`) gets two optional, defaulted
arrays.

`StoryCompletionCanonFact`:

```ts
{
  id: string;
  relation: 'new' | 'refinement' | 'duplicate' | 'conflict';
  action: 'create' | 'update' | 'skip';
  existingEntity: {
    id: string;
    refSlug: string | null;
    label: string;
    name: string;
    fact: string;
  } | null;
  result: {
    name: string;        // attributes.name (narrative)
    label: string;       // entity.label (UI)
    summary: string;     // entity.summary
    fact: string;        // attributes.fact
    status: string;      // принято | секрет | гипотеза | отклонено
    scope: string;
    source: string;
    implications: string;
    contradictions: string;
  };
  decision: 'approved' | 'rejected';
  appliedEntityId?: string;
}
```

`StoryCompletionStorylineUpdate`:

```ts
{
  id: string;
  relation: 'new' | 'refinement' | 'evolution' | 'duplicate' | 'conflict';
  action: 'create' | 'update' | 'skip';
  existingEntity: {
    id: string;
    refSlug: string | null;
    label: string;
    name: string;
    state: string;
  } | null;
  result: {
    name: string;
    label: string;
    summary: string;
    dramatic_question: string;
    engine: string;
    stakes: string;
    entry_point: string;
    beats: string;
    resolution_options: string;
    related_entities: string;
    state: string;
  };
  decision: 'approved' | 'rejected';
  appliedEntityId?: string;
}
```

The `result` shapes intentionally mirror `story-canon-screen-model.ts` and
`story-storyline-screen-model.ts` so the same attribute-building logic can be shared with the editor
screens.

The review step enum gains `canon-facts` and `storylines`. The apply-input schema gains matching
`canonFacts` / `storylineUpdates` arrays carrying per-item `decision`, `action`, edited `result`, and
the selected `existingEntity.id` for updates.

## Extraction Pass

Two injected dependencies, each modeled on
`createStorySceneCompletionSummaryRegenerator` (`adapterRegistry` ->
`resolveStoryResponsePlan` -> `ProviderAdapter.completeChat` -> strict JSON envelope):

- `src/main/story/story-scene-canon-extractor.ts` -> `StorySceneCanonExtractor`.
- `src/main/story/story-scene-storyline-extractor.ts` -> `StorySceneStorylineExtractor`.

Each extractor receives:

- session title, scene setup (location, opening situation);
- checkpoint summaries and/or the recent transcript (memory-visible projection);
- the existing project canon facts / storylines (compact directory for dedupe + update detection);
- optional user instructions (for regeneration).

Each extractor returns a list of structured candidates with `relation`, `action`, `result`, and the
matched `existingEntity` when any. Prompt builders and JSON parsers are adapted from the Hub canon /
storyline extraction modules (`story-project-hub-canon-prompts.ts`,
`story-project-hub-canon-profile-parser.ts`, and the storyline equivalents) but scene-input shaped.

The extractors are optional dependencies on `StoryScenesService`. When absent (unit tests, no provider
configured), `complete()` builds the packet with empty `canonFacts` / `storylineUpdates`, exactly like
the other optional LLM passes degrade today.

Quality bias follows `interactive-story-ai-workflow-priorities`: prefer model reasoning and multi-pass
clarity over token thrift; do not replace extraction with brittle regex. The deterministic layer only
classifies `relation`/`action` defaults and matches existing entities; the prose is the model's.

## Apply Flow

On `applyCompletionReviewStep` / finalize, for each approved candidate whose action is not `skip`:

Canon facts:

- `create`: `storyCodex.createEntity({ kindId: 'rule', label, summary, visibility, attributes })`
  where attributes are built by the shared canon attribute builder (name, profileStatus,
  fact/status/scope/source/implications/contradictions, sourceNodeId, storyCanonProfileVersion).
- `update`: `storyCodex.updateEntity` on `existingEntity.id`, merging the edited result into existing
  attributes (preserve unknown keys, like the editor screens do).
- Record `appliedEntityId`; never re-apply an already applied candidate.
- Re-index the created/updated `rule` entity through `storyCanonSemanticIndexer`.

Storylines: same shape against `kindId: 'quest'` using the shared storyline attribute builder, and
storyline semantic indexing if/where applicable.

Finalizing the completion review must refuse to finalize while approved canon/storyline candidates
remain unapplied (consistent with the memory-reflection finalize guard).

## Regeneration

New IPC + service handlers mirroring `regenerateCompletionSummary` /
`regenerateCompletionMemoryReflection`:

- `storyScenes:regenerateCompletionCanonFact` (per `canonFactId` + instructions).
- `storyScenes:regenerateCompletionStoryline` (per `storylineId` + instructions).

Each reruns its extractor for that single candidate with the user instructions and returns an updated
draft `result` + suggested `relation`/`action`. The user still approves the final result. Durable
canon/storylines are not touched by regeneration.

## Completion Review UI

`StorySceneCompletionReviewScreen` gains two sections, between `Канон` (events) and `Patch notes`:

- `Факты канона` — per candidate: relation/action chips, existing `rule` card (when matched), editable
  result fields (label, name, fact, status select, scope, source, implications, contradictions,
  summary), `Сохранить`/`Перегенерировать с указаниями`/`Отклонить`.
- `Сюжетные линии` — per candidate: relation/action chips, existing `quest` card (when matched),
  editable storyline fields, same action buttons.

`story-completion-review-sections-model.ts` section summaries grow from a fixed 4-tuple to include the
two new sections (switch to a variable-length section list).

## Testing

Backend:

- packet build includes empty extraction arrays when no extractor is injected;
- packet build maps extractor output into `canonFacts` / `storylineUpdates` with correct
  relation/action defaults (stub extractor);
- apply `create` canon fact -> one new `rule` entity with correct attributes; `update` -> patched
  existing `rule`, unknown attribute keys preserved; `skip`/`rejected` -> no write;
- apply `create`/`update` storyline -> `quest` entity; finalize refuses while approved candidates are
  unapplied; created entities are semantically indexed;
- canon/storyline prompt builders and JSON parsers (deterministic parse tests like the Hub parser
  tests), including dedupe/update matching by refSlug and narrative name.

Frontend:

- review screen renders both new sections, groups existing-vs-proposed, toggles decision/action, edits
  result fields, and triggers regeneration without mutating durable data.

Lanes: `npm run test:story` plus typecheck/lint/build. App/shared changes also covered by
`npm run test:story:ui` / `:shared`.

## Migration Policy

No SQL migration. Canon facts (`rule`) and storylines (`quest`) already exist as codex entity kinds,
and the review packet is stored as JSON. New packet fields are additive and default to empty, so old
stored packets keep working.
