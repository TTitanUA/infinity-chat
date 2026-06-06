# Story Project Hub Relation Tools Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move Story Hub relation tool configuration, preconditions and runner content helpers out of
`StoryProjectHub.tsx`.

**Architecture:** Keep UI rendering, relation extraction orchestration and large prompt builders in
`StoryProjectHub.tsx` for this slice. Create a small Story-domain model module that owns relation tool ids,
scout pass configs, focus/precondition helpers, allowed-scope text, runner system prompt and tool-run content
truncation.

**Tech Stack:** React, TypeScript, Vitest, Electron renderer Story domain modules.

---

## Task 1: Relation Tool Model

**Files:**

- Create: `src/features/story/story-project-hub-relation-tools.ts`
- Create: `tests/app/story-project-hub-relation-tools.test.ts`
- Modify: `src/features/story/StoryProjectHub.tsx`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] Add a failing focused unit test for relation tool ids, scout passes, missing-entity preconditions,
      social pass send-message overrides and tool-run prompt truncation.
- [x] Move `RelationScoutPassId`, `RelationToolId`, `RelationScoutPass`, `RelationToolConfig`,
      `RelationScoutResult`, `relationTools`, scout pass config and the small relation-tool helpers.
- [x] Import the moved helpers/types into `StoryProjectHub.tsx`; keep CSS/UI, IPC orchestration,
      relation delete display helpers and large prompt builders local.
- [x] Verify with focused relation tool test and Story Hub integration tests.
- [x] Update docs and KB ownership note.
- [x] Run `test:story:ui`, `test:story`, `typecheck`, `lint`, `build`, `audit:story-files`,
      `prettier --check`, and `git diff --check`.
- [x] Commit.

## Result

- `StoryProjectHub.tsx`: 9057 -> 8837 lines.
- `src/features/story/story-project-hub-relation-tools.ts`: 249 lines.
- Relation tool ids, scout pass config, preconditions, allowed-scope text, runner system prompt and
  tool-run truncation are now independently testable.
- Next hub split should target large relation prompt builders/extraction pipelines or generic layer
  extraction prompts.
