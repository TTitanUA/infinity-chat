# Story Scene Canon & Storyline Extraction — Implementation Plan

Source design: `00docs/story-scene-canon-storyline-extraction-design.md`.
Updated: 2026-06-14.

Each stage ends with `npm run typecheck`, `npm run lint`, `npm run test:story`, `npm run build`, then a
commit and a KB update when a boundary is non-obvious. No SQL migration is required.

## Stage 1 — Contracts + apply skeleton (no model)

Goal: make the canon-fact / storyline pipeline real end-to-end with an injected stub extractor, so it
is fully testable without a provider.

Tasks:

- `src/shared/story-completion.ts`: add `storyCompletionCanonFactSchema` and
  `storyCompletionStorylineUpdateSchema`; add `canonFacts` / `storylineUpdates` (default `[]`) to the
  packet; extend the review-step enum with `canon-facts`, `storylines`; add matching apply-input arrays
  (`decision`, `action`, edited `result`, `existingEntityId`).
- `src/main/story/story-scene-completion.ts`: thread optional extractor results into the built packet;
  with no extractor, arrays stay empty.
- Apply logic (extend `story-scene-completion-review-merge.ts` or a new
  `story-scene-completion-codex-apply.ts`): map approved non-`skip` canon facts to
  `storyCodex.createEntity`/`updateEntity` (`rule`) and storylines to `quest`, using shared attribute
  builders extracted from `story-canon-screen-model.ts` / `story-storyline-screen-model.ts` (move the
  pure attribute-build helpers to a shared module reachable from both renderer and main, or duplicate
  the minimal builder in main with a shared test).
- `src/main/services/story-scenes-service.ts`: wire the new step into
  `createCompletionReviewStepPlan`, apply input handling, finalize guard, and `appliedEntityId`
  bookkeeping.

Acceptance:

- packet build yields empty `canonFacts` / `storylineUpdates` without an extractor;
- apply `create`/`update`/`skip` for both kinds behaves per design (unit tests with stub data);
- finalize refuses while approved candidates are unapplied;
- created/updated `rule`/`quest` entities are semantically indexed.

## Stage 2 — LLM extractors

Goal: actually extract canon facts and storylines from the played scene.

Tasks:

- `src/main/story/story-scene-canon-extractor.ts` and
  `src/main/story/story-scene-storyline-extractor.ts`, modeled on
  `story-scene-completion-summary-regenerator.ts` (adapter registry -> `completeChat` -> strict JSON).
- Prompt builders + parsers adapted from `story-project-hub-canon-prompts.ts` /
  `story-project-hub-canon-profile-parser.ts` and the storyline equivalents, but shaped for scene
  input (setup, checkpoint summaries / transcript, existing canon/storyline directory).
- Deterministic `relation`/`action` defaults + existing-entity matching (refSlug -> narrative name ->
  text overlap).
- Inject both extractors into `StoryScenesService`; run them once in `complete()` and persist into the
  stored packet.

Acceptance:

- with extractors injected, `complete()` populates candidates with correct relation/action defaults;
- prompt builder + parser unit tests (deterministic), including dedupe/update matching;
- absent provider/extractor degrades to empty arrays (no throw).

## Stage 3 — Regeneration with instructions

Goal: let the user regenerate a single candidate with instructions.

Tasks:

- IPC contracts + handlers `storyScenes:regenerateCompletionCanonFact` and
  `storyScenes:regenerateCompletionStoryline`, mirroring the summary / memory-reflection regenerators.
- Service methods reuse the Stage 2 extractors for a single candidate + instructions; return an updated
  draft `result` and suggested `relation`/`action` without touching durable data.

Acceptance:

- regenerate updates only the in-packet candidate draft;
- handler validation matches the existing regenerate handlers; unit tests cover success + invalid id.

## Stage 4 — Completion review UI

Goal: expose both sections in the completion review screen.

Tasks:

- `StorySceneCompletionReviewScreen` + supporting modules: add `Факты канона` and `Сюжетные линии`
  sections with existing-vs-proposed cards, editable result fields (canon `status` as a select),
  action/decision toggles, and `Сохранить` / `Перегенерировать с указаниями` / `Отклонить`.
- `story-completion-review-sections-model.ts`: move section summaries from a fixed 4-tuple to a
  variable-length list and add the two new sections.
- Keep the screen an orchestration shell; pure model/UI helpers in focused `story-*` modules per the
  file-size rules.

Acceptance:

- screen renders, edits, approves/rejects, and regenerates both new candidate kinds;
- focused app-lane tests (`tests/app/story-*`) cover rendering + interactions.

## Stage 5 — Polish + docs

Tasks:

- Verify end-to-end manually (docker stack up): play a scene, complete it, confirm canon facts and
  storylines appear as candidates, approve, and see them in the Hub layers + dedicated screens.
- Update `00wiki/story-guide/running-scenes.md` (completion now proposes canon facts + storylines).
- KB: add responsibility entries for the extractors, apply module, and review sections.
- Remove this plan after the work ships (per `00docs/development-rules-v1.md`).

## Open implementation decisions (resolve during Stage 1-2)

- Shared attribute builders: move pure canon/storyline attribute builders into a `src/shared`-reachable
  module vs. a small main-side duplicate with a shared test. Prefer extraction to shared if it does not
  pull renderer-only imports.
- Extractor input: checkpoint summaries first; fall back to recent transcript when summaries are
  missing (reuse `mapStorySceneCheckpointSummariesForCompletion` + memory-visible projection).
- Whether canon facts and storylines run as two passes (clarity) or one combined tool-call (fewer
  round-trips). Default: two passes, per quality-over-tokens.
