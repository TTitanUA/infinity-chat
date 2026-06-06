# Subjective Runtime Stage 6.18 Story-First Mechanics Audit Plan

## Goal

Freeze new psyche mechanics long enough to audit game-leaning surfaces and keep `AI Interactive Story`
story-first. This stage should turn the 2026-06-06 audit into concrete code/documentation decisions before
Stage 6.19+ work resumes.

## Current Context

- Stage 6.15-6.17 tightened subjective identity, currentThought lifecycle markers and review inbox apply
  hints.
- The subjective runtime is still review-first: drafts become pending proposals, apply is manual, and
  hidden LLM calls use `completeChat`.
- The audit found two drift risks:
  - legacy `storyMechanicsState` / `story-state-delta-extractor`;
  - image-poise confidence scoring growing into social resolution.
- `00docs/ai-interactive-story-story-first-guardrails.md` now defines the product boundary.

## Architecture Decisions

- Treat `simple-story` as a psyche/phantom semantic donor, not as product architecture.
- Do not add world tick, schedules, LOD life loop, op-DSL resolution, inventory/combat/quests, social dice,
  social stats, ranks/groups gameplay mechanics, or deterministic social win/lose resolution.
- Keep image-poise as a review-first proposal helper. Confidence is proposal quality, not success chance.
- Legacy mechanics state must be explicitly classified before more stages build on it.

## Task 1: Mechanics Surface Inventory

Read and classify all current story mechanics surfaces:

- `src/shared/story-state.ts`;
- `src/main/story/story-state-delta-extractor.ts`;
- `src/main/services/story-runtime-service.ts` mechanics metadata/update path;
- generated choice `mechanicHooks`;
- story setup mechanics settings and Slice-of-life stat defaults;
- renderer debug labels that present mechanics/state deltas.

Deliverable:

- a short inventory section in docs or this plan with each surface marked `keep`, `rename/constrain`,
  `disable`, or `retire`.

## Task 2: Product Decision For Legacy Mechanics

Choose one direction:

- **Constrain:** keep mechanics as hidden editorial scene-state hints, not player-facing rules;
- **Rename:** replace `mechanics` wording with `sceneState` / `storyState` where feasible;
- **Disable:** stop running state-delta extraction in the new agentic path;
- **Retire:** plan migration/removal of mechanics snapshots/deltas from active story runtime.

Acceptance:

- decision is documented in `00docs`;
- active plans no longer imply crunchy or game-facing mechanics;
- no visible prose should mention mechanics/debug unless explicitly requested.

## Task 3: Image-Poise Guardrail

Audit image-poise implementation and docs:

- confidence must stay a quality gate for proposals;
- summaries must stay probabilistic (`may read`, `might perceive`);
- no success/failure labels, dice, stats, skill checks, rank/group mechanics or auto-apply;
- details must remain safe factor flags, not private thought/value diffs.

Acceptance:

- docs and prompts use editorial/review wording;
- tests should keep proof that image-poise creates only pending `phantom` proposals.

## Task 4: Backlog Cleanup

Update future backlog:

- remove old social-resolution backlog wording;
- keep named drive slots only after UX volume is proven;
- keep versioned apply/preconditions as review safety, not game conflict resolution;
- keep TTL/story-time only after a story-time model exists and without world tick semantics.

Acceptance:

- `00docs/ai-interactive-story-psyche-v1.md` and roadmap agree on next stages;
- no active plan points at social contest implementation.

## Task 5: KB And Verification

After decisions are made:

- update KB with `project_id="infinity-chat"`;
- run appropriate checks for changed files;
- commit the audit/update as its own commit before implementation work resumes.

## Non-Goals

- No database migration.
- No runtime behavior change unless Task 2 explicitly chooses `disable` and the user approves implementation.
- No new UI.
- No new LLM provider call.
- No social contest, world tick, schedule, rank/group, combat/inventory/quest, or op-DSL work.

## Acceptance

- Story-first guardrails are present in `00docs`.
- Stage 6.18 has an implementation/audit plan in `00plans`.
- Active roadmap points to Stage 6.18 before Stage 6.19+.
- Legacy mechanics and image-poise have explicit audit criteria.
- The next implementation step is clear and bounded.
