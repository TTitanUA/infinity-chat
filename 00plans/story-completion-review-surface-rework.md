# Story Completion Review Surface Rework Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Make scene completion review read as a canon decision surface while preserving the existing
completion apply payload and backend promotion rules.

**Architecture:** Keep `StorySessionScreen.tsx` as the IPC/state container and keep backend completion logic
unchanged. Add a window-free renderer model for completion review section metadata and counts, then update
`StorySceneCompletionReviewDialog.tsx` to render grouped scene summary, memory promotion, canon event and
patch note sections with clear durable-effect copy and existing approve/reject/edit behavior.

**Tech Stack:** React, CSS Modules, shared modal/button primitives, TypeScript, Vitest, React Testing Library.

---

## Task 1: Completion Review Section Model

**Files:**

- Create: `src/features/story/story-completion-review-sections-model.ts`
- Create: `tests/app/story-completion-review-sections-model.test.ts`

- [x] **Step 1: Write RED model tests**

Add tests for a future `buildCompletionReviewSections(review)` helper that returns four sections in this
order:

1. `scene-summary` with title `Итог сцены`, approved count `1` when the scene summary is approved and total
   count `1`.
2. `memory-promotions` with title `Память`, approved count from approved memory items and total count from
   `review.memoryPromotions.length`.
3. `canon-events` with title `Канон`, approved count from approved canon events and total count from
   `review.canonEvents.length`.
4. `patch-notes` with title `Patch notes`, approved count from approved patch notes and total count from
   `review.patchNotes.length`.

Also assert that `countApprovedCompletionReviewItems(review)` sums approved scene summary, memory, canon and
patch-note decisions.

Run:

```text
npm test -- tests/app/story-completion-review-sections-model.test.ts
```

Expected: FAIL because `story-completion-review-sections-model.ts` does not exist.

- [x] **Step 2: Implement the model**

Create `src/features/story/story-completion-review-sections-model.ts` with:

- exported type `CompletionReviewSectionId`;
- exported type `CompletionReviewSectionSummary`;
- `buildCompletionReviewSections(review)`;
- `countApprovedCompletionReviewItems(review)`.

The module must import only shared Story completion types, must not import React, CSS, `window`, `electron`,
or `@shared/ui`, and must not mutate the review packet.

- [x] **Step 3: Run GREEN model tests**

Run:

```text
npm test -- tests/app/story-completion-review-sections-model.test.ts
```

Expected: PASS.

## Task 2: Completion Review Dialog Surface

**Files:**

- Modify: `src/features/story/StorySceneCompletionReviewDialog.tsx`
- Modify: `src/features/story/StorySceneCompletionReviewDialog.module.css`
- Create: `tests/app/story-scene-completion-review-dialog.test.tsx`
- Modify: `tests/app/story-session-screen.test.tsx`

- [x] **Step 1: Write RED dialog tests**

Create focused component coverage that renders `StorySceneCompletionReviewDialog` directly with a review
packet containing:

- approved scene summary;
- one approved memory promotion;
- one rejected memory promotion;
- one approved canon event;
- one rejected patch note.

Assert that the dialog:

- is labelled `Завершение сцены`;
- shows the intro copy `Выберите, что станет каноном для следующих сцен.`;
- shows section counters such as `Память: 1/2 выбрано`, `Канон: 1/1 выбрано`, and
  `Patch notes: 0/1 выбрано`;
- keeps rejected items visible;
- calls `onApply` with edited text and rejected decisions preserved.

Run:

```text
npm test -- tests/app/story-scene-completion-review-dialog.test.tsx
```

Expected: FAIL because the new intro/counters are not rendered yet.

- [x] **Step 2: Update the dialog UI**

Use `buildCompletionReviewSections` and `countApprovedCompletionReviewItems` in
`StorySceneCompletionReviewDialog.tsx`. Keep the existing local editable state and the existing `onApply`
payload shape. Render each section with:

- section title;
- section counter;
- one sentence of durable-effect copy;
- the same checkbox and textarea controls as today.

Disable every item checkbox and textarea while `isApplying` is true. Keep the shared `ModalBackdrop`,
`ModalDialog`, `ModalHeader`, `ModalBody`, `ModalFooter` and `Button` primitives.

- [x] **Step 3: Keep session orchestration behavior covered**

Adjust the existing completion review assertions in `tests/app/story-session-screen.test.tsx` only where
accessible labels changed. Do not add new IPC behavior to `StorySessionScreen.tsx`.

- [x] **Step 4: Run GREEN UI tests**

Run:

```text
npm test -- tests/app/story-scene-completion-review-dialog.test.tsx tests/app/story-session-screen.test.tsx
```

Expected: PASS.

## Task 3: Verification, Docs, And KB

**Files:**

- Modify: `00plans/ai-interactive-story-rework-plan.md`
- Modify: `00plans/ai-interactive-story-rework-completed-slices.md`
- Modify: `00wiki/ai-interactive-story.md`

- [x] **Step 1: Verify the Story UI lane**

Run:

```text
npm run test:story:ui
```

Expected: PASS with all Story UI tests green.

- [x] **Step 2: Update user-facing documentation**

Update `00wiki/ai-interactive-story.md` to describe the completion review as sectioned canon decisions:
scene summary, memory promotion, canon events and patch notes. Keep the durable canon rule explicit:
approved items are promoted only after the user confirms the review.

- [x] **Step 3: Record implementation history**

Append a concise completed-slice note to `00plans/ai-interactive-story-rework-completed-slices.md`, then
update `00plans/ai-interactive-story-rework-plan.md` Next Action so Stage G is no longer the active next
slice.

- [x] **Step 4: Run final gates**

Run:

```text
npm exec -- prettier --check 00plans/story-completion-review-surface-rework.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/features/story/StorySceneCompletionReviewDialog.tsx src/features/story/StorySceneCompletionReviewDialog.module.css src/features/story/story-completion-review-sections-model.ts tests/app/story-completion-review-sections-model.test.ts tests/app/story-scene-completion-review-dialog.test.tsx tests/app/story-session-screen.test.tsx --ignore-unknown
git diff --check
npm run audit:story-files
npm run typecheck
npm run lint
npm run test:story
npm run build
```

Expected: all commands PASS and `npm run audit:story-files` reports only `ok`.

- [x] **Step 5: Save KB ownership note**

Use `kb_remember` with `project_id="infinity-chat"` to record that
`story-completion-review-sections-model.ts` owns completion review section metadata and counts, while
`StorySceneCompletionReviewDialog.tsx` owns local editable state and `StorySessionScreen.tsx` owns IPC
orchestration.
