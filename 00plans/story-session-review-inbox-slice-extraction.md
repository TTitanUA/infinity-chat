# Story Session Review Inbox Slice Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Reduce `StorySessionScreen.tsx` by extracting the subjective proposal review inbox dialog into
the Story session frontend slice.

**Architecture:** Keep `StorySessionScreen.tsx` responsible for opening/closing the inbox, loading pending
proposals, resetting the source filter on close, and calling apply/reject mutations. Move only the rendered
dialog into `src/features/story/session/StorySubjectiveProposalInboxDialog.tsx`; keep render-only
filtering/grouping in `story-subjective-inbox-model.ts` and do not add backend/IPC filtering.

**Tech Stack:** React, TypeScript, Vitest, React Testing Library, Electron typed bridge.

---

## Task 1: Review Inbox Component

**Files:**

- Create: `src/features/story/session/StorySubjectiveProposalInboxDialog.tsx`
- Create: `tests/app/story-subjective-inbox-dialog.test.tsx`
- Modify: `src/features/story/StorySessionScreen.tsx`

- [x] Add a red component test importing `StorySubjectiveProposalInboxDialog` from the new
      session-slice module.
- [x] Test that the dialog groups proposals by holder label, filters by source without mutating data, and
      calls `onApply` with the original proposal id.
- [x] Move `SubjectiveProposalInboxDialog` from `StorySessionScreen.tsx` into the new component file.
- [x] Keep existing labels, source filter buttons, badges, refresh state, apply/reject states, and
      error/empty-state behavior unchanged.
- [x] Import the existing `StorySessionScreen.module.css` classes until the larger session CSS split.

## Task 2: Story Lane Wiring

**Files:**

- Modify: `scripts/story-test-suite.mjs`
- Modify: `tests/main/packaging/story-dev-workflow-scripts.test.ts`

- [x] Add `tests/app/story-subjective-inbox-dialog.test.tsx` to the curated Story UI lane.
- [x] Keep `StorySessionScreen` tests as integration coverage for backend query/mutation behavior and
      close-filter reset.

## Verification

- [x] `npm test -- tests/app/story-subjective-inbox-dialog.test.tsx`
- [x] `npm test -- tests/app/story-session-screen.test.tsx`
- [x] `npm test -- tests/main/packaging/story-dev-workflow-scripts.test.ts`
- [x] `npm run test:story:ui`
- [x] `npm run test:story`
- [x] `npm run audit:story-files`
- [x] `npm run typecheck`
- [x] `npm run lint`
- [x] `npm run build`
- [x] `git diff --check`
