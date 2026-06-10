# Story State Branching Integrity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Lock rollback/regenerate behavior against legacy branch-linked scene-state snapshots so deleted
branches cannot leave forward-only Story state behind.

**Architecture:** Keep the slice backend Story-domain only. `storyRuntime:rollbackToMessage` and
`storyRuntime:regenerateAssistantMessage` already go through `src/main/story/story-runtime-branching.ts` before
calling narrator response creation. This plan adds regression coverage around that boundary and lets the DB
message/snapshot foreign-key cascade remain the cleanup mechanism. No renderer, preload, IPC contract,
provider prompt, canon, memory, subjective proposal, or gameplay mechanics behavior changes are in scope.

**Tech Stack:** Vitest node tests, Story runtime service harness, Postgres test DB, npm Story test lanes.

---

## Task 1: Runtime Story Test Discovery

**Files:**

- Modify: `tests/main/packaging/story-dev-workflow-scripts.test.ts`
- Modify: `scripts/story-test-suite.mjs`

- [ ] **Step 1: Write the failing routing test**

Extend the packaging test helper so it can list Story tests in `tests/main/services`, then assert runtime suite
service files are discovered rather than hand-maintained:

```ts
function listStoryTestFiles(directory: string): readonly string[] {
  return walkFiles(directory)
    .map((path) => path.replaceAll('\\', '/'))
    .filter(
      (path) =>
        /^tests\/(?:app|shared)\/story-.*\.test\.(?:ts|tsx)$/.test(path) ||
        /^tests\/main\/services\/story-.*\.test\.ts$/.test(path),
    )
    .sort();
}

expect([...storyTestSuites.runtime].sort()).toEqual(
  ['tests/main/story', ...listStoryTestFiles('tests/main/services')].sort(),
);
```

- [ ] **Step 2: Run packaging test and verify RED**

Run:

```text
npm test -- tests/main/packaging/story-dev-workflow-scripts.test.ts
```

Expected: FAIL because `scripts/story-test-suite.mjs` still uses a static runtime service list.

- [ ] **Step 3: Implement runtime service discovery**

Change `storyTestSuites.runtime` in `scripts/story-test-suite.mjs` to keep `tests/main/story` plus discovered
`tests/main/services/story-*.test.ts` files:

```js
runtime: [
  'tests/main/story',
  ...discoverStoryTests('tests/main/services', /^tests\/main\/services\/story-.*\.test\.ts$/),
],
```

- [ ] **Step 4: Run packaging test and verify GREEN**

Run:

```text
npm test -- tests/main/packaging/story-dev-workflow-scripts.test.ts
```

Expected: PASS.

## Task 2: Rollback Restores Legacy Scene-State Snapshot

**Files:**

- Create: `tests/main/services/story-runtime-service.scene-state-branching.test.ts`
- Modify if required by RED: `src/main/story/story-runtime-branching.ts`

- [ ] **Step 1: Write the rollback regression test**

Create a node Vitest file that:

- creates a Story project and ready scene through `story-runtime-service.test-harness`;
- manually creates an initial Story state snapshot;
- appends two user/assistant turns and applies a legacy scene-state delta after each assistant;
- verifies the current snapshot is revision `2`;
- calls `storyRuntime.rollbackToMessage` targeting the second user message with changed content;
- asserts messages are now first user, first assistant, changed second user, new narrator response;
- asserts only the first legacy delta remains;
- asserts current snapshot equals the first legacy snapshot/revision `1`;
- asserts the new narrator response has no `story.mechanics` metadata.

- [ ] **Step 2: Run the new rollback test and inspect RED/GREEN**

Run:

```text
npm test -- tests/main/services/story-runtime-service.scene-state-branching.test.ts
```

Expected: If the test fails, fix only the branch cleanup path needed to make it pass. If it passes immediately,
keep it as regression coverage and do not add production code merely for churn.

- [ ] **Step 3: Implement minimal cleanup only if needed**

If RED shows forward scene-state survived rollback, keep the fix in `story-runtime-branching.ts` near the
existing `deleteMessagesAfter` call. Do not add new state mutation rules; prefer relying on message deletion
and existing DB cascades.

- [ ] **Step 4: Run rollback test and verify GREEN**

Run:

```text
npm test -- tests/main/services/story-runtime-service.scene-state-branching.test.ts
```

Expected: PASS.

## Task 3: Regenerate Restores Legacy Scene-State Snapshot

**Files:**

- Modify: `tests/main/services/story-runtime-service.scene-state-branching.test.ts`
- Modify if required by RED: `src/main/story/story-runtime-branching.ts`

- [ ] **Step 1: Write the regenerate regression test**

In the same test file, add a second scenario that seeds the same two legacy deltas, calls
`storyRuntime.regenerateAssistantMessage` for the second assistant, and asserts:

- the second assistant branch is replaced;
- only the first legacy state delta remains;
- current snapshot equals the first legacy snapshot/revision `1`;
- regenerate instructions are passed transiently to the provider but are not persisted in message content;
- the regenerated narrator response has no `story.mechanics` metadata.

- [ ] **Step 2: Run the new regenerate test and inspect RED/GREEN**

Run:

```text
npm test -- tests/main/services/story-runtime-service.scene-state-branching.test.ts
```

Expected: If the test fails, fix only the branch cleanup path needed to make it pass. If it passes immediately,
keep it as regression coverage and do not add production code merely for churn.

- [ ] **Step 3: Implement minimal cleanup only if needed**

If RED shows forward scene-state survived regenerate, keep the fix in `story-runtime-branching.ts` near the
existing `deleteMessagesAfter` call. Preserve current validation and prepared-scene loading behavior.

- [ ] **Step 4: Run branch test and focused runtime tests**

Run:

```text
npm test -- tests/main/services/story-runtime-service.scene-state-branching.test.ts tests/main/services/story-runtime-service.scene-state.test.ts tests/main/story/story-state-repository.test.ts tests/main/story/story-runtime-branching.test.ts
```

Expected: PASS.

## Task 4: Completion Docs And Final Gates

**Files:**

- Modify: `00plans/ai-interactive-story-rework-plan.md`
- Modify: `00plans/ai-interactive-story-rework-completed-slices.md`
- Delete: `00plans/story-state-branching-integrity.md`

- [ ] **Step 1: Update docs after implementation**

Add a completed-slice note explaining that rollback/regenerate now have regression coverage for legacy
branch-linked scene-state snapshots. Update `Next Action` away from this slice after it ships. Delete this
implementation plan per `00docs/development-rules-v1.md`.

- [ ] **Step 2: Run final gates**

Run:

```text
npm exec -- prettier --check 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md scripts/story-test-suite.mjs tests/main/packaging/story-dev-workflow-scripts.test.ts tests/main/services/story-runtime-service.scene-state-branching.test.ts --ignore-unknown
git diff --check
npm run audit:story-files
npm test -- tests/main/packaging/story-dev-workflow-scripts.test.ts
npm test -- tests/main/services/story-runtime-service.scene-state-branching.test.ts tests/main/services/story-runtime-service.scene-state.test.ts tests/main/story/story-state-repository.test.ts tests/main/story/story-runtime-branching.test.ts
npm run test:story:runtime
npm run typecheck
npm run lint
npm run test:story
npm run build
```

Expected: all commands pass; `npm run audit:story-files` reports only `ok` rows.
