# Story Scene Completion Review Merge Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move pure Story scene completion review merge helpers out of `story-scenes-service.ts` into the Story
domain layer while preserving IPC service behavior.

**Architecture:** Add a small `src/main/story` module for completion review apply-input merging and memory type
promotion. Keep `src/main/services/story-scenes-service.ts` as the IPC/service facade that validates requests,
loads sessions/projects, persists approved items and calls semantic indexing.

**Tech Stack:** TypeScript, Vitest node tests, Story backend service/domain modules.

---

## Task 1: Extract Completion Review Merge Helpers

**Files:**

- Create: `src/main/story/story-scene-completion-review-merge.ts`
- Create: `tests/main/story/story-scene-completion-review-merge.test.ts`
- Modify: `src/main/services/story-scenes-service.ts`

- [x] **Step 1: Write the failing test**

Add focused node coverage that imports the future domain helpers directly:

- `mergeStoryCompletionReview(review, input)`
- `toProjectCompletionMemoryType(type)`

The tests should prove that selected review edits merge into the packet, untouched items stay unchanged,
unknown ids throw `RangeError`, and `session-state` memory promotions persist as `project-state`.

- [x] **Step 2: Run RED**

Run:

```text
npm test -- tests/main/story/story-scene-completion-review-merge.test.ts
```

Expected: FAIL because `story-scene-completion-review-merge.ts` does not exist yet.

- [x] **Step 3: Extract the domain module**

Move `mergeCompletionReview`, `assertKnownIds` and `projectMemoryType` behavior from
`src/main/services/story-scenes-service.ts` into `src/main/story/story-scene-completion-review-merge.ts` as
exported `mergeStoryCompletionReview` and `toProjectCompletionMemoryType` plus private helpers.

- [x] **Step 4: Wire the service facade**

Update `src/main/services/story-scenes-service.ts` to import and use the new helpers. Do not move repository
calls, IPC parsing, session/project validation, event construction or semantic indexing in this slice.

- [x] **Step 5: Verify the slice**

Run:

```text
npm test -- tests/main/story/story-scene-completion-review-merge.test.ts tests/main/services/story-scenes-service-completion.test.ts
npm run audit:story-files
```

Expected: tests PASS and `src/main/services/story-scenes-service.ts` drops below the warning threshold.
