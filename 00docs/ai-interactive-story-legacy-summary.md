# AI Interactive Story Legacy Summary

Date: 2026-06-11

Status: routing summary for old Story plans after the agentic runtime pivot and `00plans` cleanup.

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
- `00plans/ai-interactive-story-rework-plan.md` - retained completed repair/product-quality index.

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

## Archived Plan Classification

The detailed rough plans, old MVP stage plans, agentic runtime phase plans, subjective runtime stage plans and
per-slice implementation plans were removed from active `00plans` after the rework closed. They are retained
in git history only. Treat them as implementation history, not active approval for new work.

The only retained active-plan file is:

- `00plans/ai-interactive-story-rework-plan.md` - completed rework index and final status record.

## Next Planning Rule

Before starting a new Story code stage:

1. Check `00docs/development-rules-v1.md`,
   `00docs/domain-architecture-and-test-scope.md`, and
   `00docs/ai-interactive-story-story-first-guardrails.md`.
2. Check this summary to avoid reviving superseded MVP mechanics.
3. Add a new focused plan only when there is a concrete new slice; do not restore deleted historical plans as
   active work.
4. Keep services thin, Story domain logic in `src/main/story`, renderer access through typed
   `window.infinity`, and UI orchestration split from window-free helpers.
