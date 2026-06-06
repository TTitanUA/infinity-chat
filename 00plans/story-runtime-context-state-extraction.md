# Story Runtime Context State Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move `storyRuntime:getContextState` read-path logic out of the IPC service facade and into the
Story backend domain.

**Architecture:** `src/main/services/story-runtime-service.ts` should parse IPC input and delegate to a
Story domain use case. `src/main/story/story-runtime-context-state.ts` owns Story context-state assembly,
latest context assembly journal lookup, and the existing fallback to regular chat context for draft or
unprepared Story scenes.

**Tech Stack:** Electron main process, TypeScript, Vitest, Story runtime repositories, Story context
assembly, chat context-state fallback.

---

## Task 1: Domain Read Path

**Files:**

- Create: `src/main/story/story-runtime-context-state.ts`
- Create: `tests/main/story/story-runtime-context-state.test.ts`
- Modify: `src/main/services/story-runtime-service.ts`

- [x] Add a failing domain test that imports `getStoryRuntimeContextState` from the new Story module and
      verifies a prepared Story scene includes the `storyCanon` preview segment without creating a story
      state snapshot.
- [x] Run `npm test -- tests/main/story/story-runtime-context-state.test.ts` and confirm it fails because
      the new module does not exist.
- [x] Implement `getStoryRuntimeContextState` in `src/main/story/story-runtime-context-state.ts` by moving
      the current `getContextState` preparation flow from `story-runtime-service.ts`.
- [x] Keep the existing fallback: ordinary `RangeError` from prepared-scene validation returns
      `buildChatContextState`, while Story entity reference errors still throw.
- [x] Delegate `storyRuntime:getContextState` from `story-runtime-service.ts` to the new domain function.
- [x] Run `npm test -- tests/main/story/story-runtime-context-state.test.ts` and
      `npm test -- tests/main/services/story-runtime-service.errors-context.test.ts`.

## Task 2: Documentation And Memory

**Files:**

- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Update KB project bucket: `infinity-chat`

- [x] Update the refactor backlog to record that context-state read path now lives in
      `story-runtime-context-state.ts`.
- [x] Update current hotspots so the remaining backend runtime split points at narrator trace/journal
      helpers instead of service context-state.
- [x] Save/update KB entries describing Story runtime context-state ownership and the thinner
      `story-runtime-service.ts` facade.

## Task 3: Verification And Commit

**Files:**

- Verify changed backend, docs, and tests.

- [x] Run `npm test -- tests/main/story/story-runtime-context-state.test.ts`.
- [x] Run `npm test -- tests/main/services/story-runtime-service.context-canon.test.ts`.
- [x] Run `npm test -- tests/main/services/story-runtime-service.errors-context.test.ts`.
- [x] Run `npm run test:story:runtime`.
- [x] Run `npm run test:story`.
- [x] Run `npm run audit:story-files`.
- [x] Run `npm run typecheck`.
- [x] Run `npm run lint`.
- [x] Run `npm run build`.
- [x] Run `npm exec prettier -- --check 00plans/story-runtime-context-state-extraction.md
00plans/domain-architecture-test-scope-foundation.md 00docs/domain-architecture-and-test-scope.md
src/main/services/story-runtime-service.ts src/main/story/story-runtime-context-state.ts
tests/main/story/story-runtime-context-state.test.ts`.
- [x] Run `git diff --check`.
- [x] Commit with message `Extract Story context state read path`.
