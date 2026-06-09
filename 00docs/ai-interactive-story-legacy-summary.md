# AI Interactive Story Legacy Summary

Date: 2026-06-10

Status: routing summary for old Story plans after the agentic runtime pivot.

This document keeps the useful history from the original `AI Interactive Story` MVP plans without letting
those plans compete with the current Story direction. New Story work must start from the current source of
truth below, then use old plans only as implementation history or compatibility context.

## Current Source Of Truth

Use these documents for new Story architecture and product decisions:

- `00docs/ai-interactive-story-agentic-runtime-pivot.md` - actor-first runtime direction.
- `00docs/ai-interactive-story-subjective-runtime-roadmap.md` - psyche, phantom and review-first subjective
  state direction.
- `00docs/ai-interactive-story-story-first-guardrails.md` - product boundary after the mechanics audit.
- `00docs/domain-architecture-and-test-scope.md` - Story domain ownership and verification lanes.
- `00plans/ai-interactive-story-rework-plan.md` - live repair/product-quality index.
- `00plans/ai-interactive-story-rework-defects.md` and
  `00plans/ai-interactive-story-rework-completed-slices.md` - defect history and shipped repair slices.

## Original MVP Intent

The old plan built the first shipped Story MVP:

- Story project creation;
- scene preparation;
- playable Story session screen;
- separate choice generation;
- lightweight scene-state compatibility;
- manual Codex and canon context;
- character agents as an optional extension;
- scene completion review and approved canon/memory promotion;
- narrative semantic retrieval;
- wiki, smoke tests and release verification.

That work remains valuable as shipped foundation, but its product model was still close to:

```text
user input -> narrator-centered response -> optional agents/debug/state around it
```

The current direction is actor-first:

```text
player input/OOC -> planner -> personal agents -> composer -> final writer -> review-first extractors
```

## Reusable Foundation

Keep and reuse these old-MVP pieces unless a focused stage replaces them:

- project/session/message persistence;
- Story project creation and template gate;
- draft canvas and draft assistant;
- Story Hub canvas, layers and node workbenches;
- ref-slug entity references for model-visible Story entities;
- profile field schemas and kind-specific profile fields;
- characters, locations, groups, canon notes, storylines and relations as DB-backed Story Codex objects;
- scene editor and scene lifecycle;
- character-agent isolation and sanitized debug metadata;
- manual scene completion review;
- semantic canon indexing/retrieval;
- Story-specific test lanes and file-size audit.

## Superseded Direction

Do not use old plans as approval for:

- narrator as the central brain that decides for every NPC;
- optional NPC agents as a side feature instead of actor controllers;
- model-visible UUID references for Story entities;
- project-level player role replacing scene-level actor/controller assignment;
- automatic durable canon updates;
- mechanics-heavy state updates as game rules;
- dice, social contests, inventory/combat/quests/economy, schedules, world ticks or off-screen life loop;
- hidden choice hooks that decide outcomes outside user-visible story/review surfaces.

Any future feature in those areas needs a new product decision against
`00docs/ai-interactive-story-story-first-guardrails.md`.

## Legacy Plan Classification

These files are legacy/history. They should not be used as active implementation plans for new work:

| File                                                                     | Classification                                                                           |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `00docs/ai-interactive-story-product-spec.md`                            | Original MVP product spec; useful history, superseded by pivot/guardrails for new work.  |
| `00plans/ai-interactive-story-rough-plan.md`                             | Rough historical index; superseded.                                                      |
| `00plans/ai-interactive-story-rough-architecture.md`                     | Rough historical architecture; superseded where it conflicts with pivot/guardrails.      |
| `00plans/ai-interactive-story-rough-stages-and-risks.md`                 | Historical stage/risk notes; not an active stage list.                                   |
| `00plans/ai-interactive-story-stage-1-product-spec-and-acceptance.md`    | Completed old-MVP stage history.                                                         |
| `00plans/ai-interactive-story-stage-2-enable-story-project-creation.md`  | Completed old-MVP stage history.                                                         |
| `00plans/ai-interactive-story-stage-3-scene-preparation.md`              | Completed old-MVP stage history; scene UX is now governed by rework/pivot plans.         |
| `00plans/ai-interactive-story-stage-4-story-runtime-skeleton.md`         | Completed old-MVP stage history; active runtime direction is agentic.                    |
| `00plans/ai-interactive-story-stage-5-lightweight-mechanics-state.md`    | Legacy compatibility only after Stage 6.18 mechanics audit.                              |
| `00plans/ai-interactive-story-stage-6-story-ui-mvp.md`                   | Completed old-MVP stage history; active UI repair lives in the rework plan.              |
| `00plans/ai-interactive-story-stage-7-character-agent-mvp.md`            | Completed old-MVP stage history; active direction is actor controllers.                  |
| `00plans/ai-interactive-story-stage-8-codex-read-write-ui.md`            | Completed old-MVP stage history; current Codex work uses Story Hub/workbenches.          |
| `00plans/ai-interactive-story-stage-9-story-context-runtime.md`          | Completed old-MVP stage history; current context work uses agentic/subjective contracts. |
| `00plans/ai-interactive-story-stage-10-scene-completion-canon-update.md` | Completed old-MVP stage history; manual review rule remains active.                      |
| `00plans/ai-interactive-story-stage-11-session-memory-extraction.md`     | Completed or historical extraction plan; new extraction must be review-first.            |
| `00plans/ai-interactive-story-stage-12-narrative-semantic-retrieval.md`  | Completed old-MVP stage history; retrieval foundation remains reusable.                  |
| `00plans/ai-interactive-story-stage-13-polish-docs-e2e.md`               | Completed old-MVP release gate history.                                                  |

## Current Plan Classification

These files remain relevant, but with narrower roles:

| File                                                                   | Classification                                                                                                                       |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `00plans/ai-interactive-story-agentic-runtime-phase-1.md`              | Completed implementation record for the first actor-first runtime slice.                                                             |
| `00plans/ai-interactive-story-agentic-runtime-phase-2.md`              | Completed implementation record for scene preparation writing `actors`.                                                              |
| `00plans/ai-interactive-story-agentic-runtime-phase-3.md`              | Completed implementation record for explicit scene controller UI and assistant aliases.                                              |
| `00plans/subjective-runtime-stage-*.md`                                | Granular subjective-runtime implementation records/backlog notes. Use the roadmap and guardrails before reviving any unchecked item. |
| `00plans/subjective-runtime-stage-6-18-story-first-mechanics-audit.md` | Completed guardrail/audit record; its decisions remain active.                                                                       |
| `00plans/ref-slug-ai-references-plan.md`                               | Completed implementation record for model-visible Story entity references.                                                           |
| `00plans/story-profile-fields-implementation-plan.md`                  | Completed implementation record for project-scoped Story profile schemas.                                                            |
| `00plans/story-groups-faction-implementation-plan.md`                  | Completed implementation record for group/faction Story entities.                                                                    |
| `00plans/story-scenes-editor-role-plan.md`                             | Historical design for the current scene editor/player-role direction.                                                                |
| `00plans/story-lines-readiness-audit-plan.md`                          | Completed implementation record for storylines and readiness audit.                                                                  |

## Next Planning Rule

Before starting a new Story code stage:

1. Check `00docs/development-rules-v1.md`,
   `00docs/domain-architecture-and-test-scope.md`, and
   `00docs/ai-interactive-story-story-first-guardrails.md`.
2. Check this summary to avoid reviving superseded MVP mechanics.
3. Add or update a focused active plan in `00plans` for the specific slice being implemented.
4. Keep services thin, Story domain logic in `src/main/story`, renderer access through typed
   `window.infinity`, and UI orchestration split from window-free helpers.
