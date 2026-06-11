# Story Narrative Quality Debug Summary Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a lightweight Story debug summary for recent narrator narrative-quality warnings using already loaded transcript messages.

**Architecture:** Keep this as renderer-side, window-free debug derivation. `story-session-model.ts` parses and aggregates existing sanitized `metadata.story.narrativeQuality`, `story-debug-sections-model.ts` renders summary rows, `StoryDebugDialog` receives the current transcript messages from `StorySessionScreen` without new IPC/preload/backend contracts.

**Tech Stack:** React renderer, TypeScript, Vitest, React Testing Library, existing Story debug dialog.

---

## Files

- Modify: `src/features/story/story-session-model.ts`
- Modify: `src/features/story/session/story-debug-sections-model.ts`
- Modify: `src/features/story/session/StoryDebugDialog.tsx`
- Modify: `src/features/story/session/StorySessionDialogs.tsx`
- Modify: `src/features/story/StorySessionScreen.tsx`
- Modify: `tests/app/story-session-model.test.ts`
- Create: `tests/app/story-session-narrative-quality-summary-model.test.ts`
- Modify: `tests/app/story-debug-sections-model.test.ts`
- Modify: `tests/app/story-session-screen-turn-debug.test.tsx`
- Modify: `00wiki/ai-interactive-story.md`
- Modify: `00plans/ai-interactive-story-rework-plan.md`
- Modify: `00plans/ai-interactive-story-rework-completed-slices.md`

## Task 1: Aggregate Recent Quality Metadata

- [x] Add a failing `story-session-model` test for `getStoryNarrativeQualitySummary(messages)`.
- [x] Summary must use only completed assistant messages, keep the latest 10 by `orderIndex`, count inspected turns, count warning turns, and count signal ids.
- [x] Ignore malformed/private `narrativeQuality` metadata through the existing parser.

## Task 2: Render Summary As Debug Section

- [x] Add a failing `story-debug-sections-model` test for a `narrative-quality-summary` section.
- [x] Show rows for inspected turn count, warning turn count and deterministic signal counts.
- [x] Keep the existing selected-turn `Качество прозы` section unchanged.

## Task 3: Wire Dialog Without IPC Changes

- [x] Pass already loaded transcript messages from `StorySessionScreen` through `StorySessionDialogs` into `StoryDebugDialog`.
- [x] Compute the summary in `StoryDebugDialog` and include it in `buildStoryDebugSections`.
- [x] Add/adjust a component test proving the debug dialog renders the recent quality summary.

## Task 4: Documentation, Verification, Commit

- [x] Update wiki and rework logs.
- [x] Run focused tests, Prettier, `git diff --check`, `npm run audit:story-files`, `npm run typecheck`, `npm run lint`, `npm run test:story`, and `npm run build`.
- [x] Request code review and fix any findings before the final commit.
