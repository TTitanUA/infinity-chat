# Story Debug Diagnostics Summary Rework Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Make Story turn debug summary rows expose the actionable scene-state and subjective-proposal
diagnostics that already exist in sanitized metadata.

**Architecture:** Keep the slice renderer-only and window-free by extending
`src/features/story/session/story-debug-sections-model.ts`. `StoryDebugDialog.tsx` keeps rendering the section
model output and raw sanitized JSON; no preload, IPC, runtime, service, canon, memory, or state-write behavior
changes are part of this plan.

**Tech Stack:** React renderer model helpers, TypeScript, Vitest, React Testing Library, npm Story test lanes.

---

## Task 1: Scene State Diagnostic Summary

**Files:**

- Modify: `tests/app/story-debug-sections-model.test.ts`
- Modify: `src/features/story/session/story-debug-sections-model.ts`

- [ ] **Step 1: Write the failing model test**

Add expectations to the scene-state test so rejected changes include a readable first rejected path/reason and
scene extraction errors are summarized:

```ts
const sceneState: StoryMechanicsDebug = {
  stateBeforeSnapshotId: 'snapshot-before',
  stateAfterSnapshotId: 'snapshot-after',
  rejectedChanges: [
    { path: 'stats.energy', reason: 'out of range' },
    { path: 'inventory.keys', reason: 'unknown item' },
  ],
  extractionError: 'Unable to parse scene delta.',
};

expect(section.summaryRows).toEqual(
  expect.arrayContaining([
    'Снимки: snapshot-before -> snapshot-after',
    'Отклоненные изменения: 2',
    'Отклонено: stats.energy - out of range',
    'Еще отклонений: 1',
    'Ошибка состояния: Unable to parse scene delta.',
  ]),
);
```

- [ ] **Step 2: Run the focused test and verify RED**

Run:

```text
npm test -- tests/app/story-debug-sections-model.test.ts
```

Expected: FAIL because `Отклонено`, `Еще отклонений`, and `Ошибка состояния` rows are not emitted yet.

- [ ] **Step 3: Implement the minimal scene-state summary helpers**

In `story-debug-sections-model.ts`, add helpers that:

- read `error` or `extractionError` as trimmed strings and emit `Ошибка состояния: <value>`;
- read `rejectedChanges` defensively as records;
- format the first rejected change as `Отклонено: <path> - <reason>` when both fields exist, or with whichever
  field is present;
- emit `Еще отклонений: N` when more than one rejected change exists;
- keep the raw `sceneState` block unchanged.

- [ ] **Step 4: Run the focused test and verify GREEN**

Run:

```text
npm test -- tests/app/story-debug-sections-model.test.ts
```

Expected: PASS.

## Task 2: Subjective Proposal Diagnostic Summary

**Files:**

- Modify: `tests/app/story-debug-sections-model.test.ts`
- Modify: `src/features/story/session/story-debug-sections-model.ts`

- [ ] **Step 1: Write the failing model test**

Extend the subjective proposals model test with mixed review statuses, an error string, and sanitized quality
metadata:

```ts
const subjectiveProposals: StorySubjectiveProposalsDebug = {
  status: 'error',
  error: 'Extractor timeout.',
  items: [
    { /* proposal-1 */, status: 'pending' },
    { /* proposal-2 */, status: 'applied' },
    { /* proposal-3 */, status: 'rejected' },
  ],
  quality: {
    input: 5,
    kept: 3,
    suppressed: { confidence: 1, weak: 1, cap: 0 },
    bySource: { manual: 1, agent: 1, extractor: 1, system: 0 },
    byKind: { sentiment: 2, currentThought: 1 },
  },
};

expect(section.summaryRows).toEqual(
  expect.arrayContaining([
    'Статус: error',
    'Предложений: 3',
    'Статусы: pending 1, applied 1, rejected 1',
    'Ошибка предложений: Extractor timeout.',
    'Качество: kept 3 / input 5',
    'Отфильтровано: confidence 1, weak 1, cap 0',
  ]),
);
```

- [ ] **Step 2: Run the focused test and verify RED**

Run:

```text
npm test -- tests/app/story-debug-sections-model.test.ts
```

Expected: FAIL because status, error, and quality summary rows are not emitted yet.

- [ ] **Step 3: Implement the minimal subjective summary helpers**

In `story-debug-sections-model.ts`, add helpers that:

- count item `status` values and emit a deterministic row ordered as `pending`, `applied`, `approved`,
  `rejected`;
- emit `Ошибка предложений: <error>` when sanitized metadata includes a non-empty `error`;
- emit `Качество: kept <kept> / input <input>` when `quality.input` and `quality.kept` are numbers;
- emit `Отфильтровано: confidence <n>, weak <n>, cap <n>` when `quality.suppressed` contains numeric counts;
- leave raw `subjectiveProposals` unchanged.

- [ ] **Step 4: Run the focused test and verify GREEN**

Run:

```text
npm test -- tests/app/story-debug-sections-model.test.ts
```

Expected: PASS.

## Task 3: Dialog Integration Coverage And Completion

**Files:**

- Modify: `tests/app/story-session-screen-turn-debug.test.tsx`
- Modify: `00plans/ai-interactive-story-rework-completed-slices.md`
- Delete: `00plans/story-debug-diagnostics-summary-rework.md`

- [ ] **Step 1: Write the failing dialog test expectations**

In the existing `opens turn debug details from hidden mechanics and choices metadata` test, add metadata and
assertions proving the dialog displays the new summary rows through `StoryDebugDialog`:

```ts
expect(within(dialog).getByText('Отклонено: stats.energy - out of range')).toBeInTheDocument();
expect(screen.getByText('Статусы: pending 1, applied 1, rejected 1')).toBeInTheDocument();
expect(screen.getByText('Качество: kept 3 / input 5')).toBeInTheDocument();
expect(screen.getByText('Отфильтровано: confidence 1, weak 1, cap 0')).toBeInTheDocument();
```

- [ ] **Step 2: Run the focused dialog test and verify RED**

Run:

```text
npm test -- tests/app/story-session-screen-turn-debug.test.tsx
```

Expected: FAIL until the model implementation from Tasks 1 and 2 is present.

- [ ] **Step 3: Verify dialog integration after model GREEN**

Run:

```text
npm test -- tests/app/story-debug-sections-model.test.ts tests/app/story-session-screen-turn-debug.test.tsx
```

Expected: PASS.

- [ ] **Step 4: Update completed-slice docs and remove the shipped plan**

Add one concise completed-slice entry explaining that Story debug summaries now surface scene-state rejection
details, extraction errors, proposal status counts, and proposal quality counts. Delete this implementation
plan after the slice ships, per `00docs/development-rules-v1.md`.

- [ ] **Step 5: Run final gates**

Run:

```text
npm exec -- prettier --check 00docs 00plans src/features/story/session/story-debug-sections-model.ts tests/app/story-debug-sections-model.test.ts tests/app/story-session-screen-turn-debug.test.tsx --ignore-unknown
git diff --check
npm run audit:story-files
npm run test:story:ui
npm run typecheck
npm run lint
npm run test:story
npm run build
```

Expected: all commands pass; `npm run audit:story-files` reports only `ok` rows.
