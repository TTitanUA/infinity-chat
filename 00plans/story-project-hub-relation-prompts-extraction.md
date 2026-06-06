# Story Project Hub Relation Prompts Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move large Story Hub relation prompt builders and relation audit matrices out of
`StoryProjectHub.tsx`.

**Architecture:** Keep relation extraction orchestration, IPC calls, UI state and persistence in
`StoryProjectHub.tsx`. Create a Story-domain prompt module that owns scout/validation/profile prompt
construction, relation matrices, existing-relation formatting and the relation normalization tool name.

**Tech Stack:** React renderer Story feature modules, TypeScript, Vitest.

---

## Task 1: Relation Prompt Builders

**Files:**

- Create: `src/features/story/story-project-hub-relation-prompts.ts`
- Create: `tests/app/story-project-hub-relation-prompts.test.ts`
- Modify: `src/features/story/StoryProjectHub.tsx`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] Add a failing focused unit test for scout prompts, validation prompts, profile normalization prompts
      and existing-relation formatting.
- [x] Move relation prompt builders, category rules, matrices and relation prompt formatting helpers into
      `story-project-hub-relation-prompts.ts`.
- [x] Import the moved prompt builders and `STORY_RELATIONS_NORMALIZE_TOOL_NAME` into `StoryProjectHub.tsx`.
- [x] Keep relation extraction pipeline handlers and relation UI in `StoryProjectHub.tsx`.
- [x] Update docs and KB ownership note.
- [x] Verify with focused prompt tests, Story relation tests, `test:story:ui`, `test:story`, `typecheck`,
      `lint`, `build`, `audit:story-files`, `prettier --check`, and `git diff --check`.
- [x] Commit.

## Result

- `StoryProjectHub.tsx`: 8837 -> 8025 lines.
- `src/features/story/story-project-hub-relation-prompts.ts`: 835 lines.
- Relation scout/validation/profile prompt construction, audit matrices, existing-relation prompt formatting
  and the relation normalization tool name are now outside the hub component.
- Next hub split should target extraction pipeline handlers or layer-specific prompt builders.
