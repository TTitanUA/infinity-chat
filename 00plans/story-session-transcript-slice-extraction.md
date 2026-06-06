# Story Session Transcript Slice Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move Story session transcript rendering out of `StorySessionScreen` into a focused session-slice component.

**Architecture:** `StorySessionScreen` remains the owner of runtime queries, mutations, dialogs, composer
state, and header placement. `StorySessionTranscript.tsx` owns read-only rendering of the message list,
empty/loading states, the scene length indicator implementation, assistant diagnostics actions, and choice
buttons through callback props.

**Tech Stack:** React, Vitest, Testing Library, existing Story session model helpers, shared UI components.

---

### Task 1: Transcript Component Test

**Files:**

- Create: `tests/app/story-session-transcript.test.tsx`

- [x] **Step 1: Write the failing test**

Create a component-level test that imports `StorySessionTranscript` from `@features/story/session/StorySessionTranscript`. The test should render user and assistant messages, assert the scene length indicator text, click `Детали хода`, click `Сгенерировать варианты`, and click an existing choice button.

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/app/story-session-transcript.test.tsx`

Expected: FAIL because `@features/story/session/StorySessionTranscript` does not exist yet.

### Task 2: Extract Transcript Slice

**Files:**

- Create: `src/features/story/session/StorySessionTranscript.tsx`
- Modify: `src/features/story/StorySessionScreen.tsx`

- [x] **Step 1: Implement `StorySessionTranscript`**

Move the current `StoryMessageItem` and `SceneLengthIndicator` behavior into the new slice file. Keep
`StorySessionLengthIndicator` rendered from the header and keep CSS class usage in
`StorySessionScreen.module.css` unchanged to avoid visual churn.

- [x] **Step 2: Replace inline transcript JSX in `StorySessionScreen`**

Import `StorySessionTranscript` and pass:
`choicePendingForMessageId`, `isLoading`, `isReadOnly`, `latestAssistantId`, `messages`,
`onGenerateChoices`, `onOpenDebug`, `onOpenTrace`, and `onSelectChoice`. Import
`StorySessionLengthIndicator` from the same slice file and keep it in the header action row.

- [x] **Step 3: Keep runtime ownership in the screen**

Do not move query/mutation logic, trace/debug dialog state, composer state, or scene completion behavior into the transcript slice.

### Task 3: Story Lane Registration

**Files:**

- Modify: `scripts/story-test-suite.mjs`
- Modify: `tests/main/packaging/story-dev-workflow-scripts.test.ts`

- [x] **Step 1: Add the new app test to `storyTestSuites.app`**

Register `tests/app/story-session-transcript.test.tsx`.

- [x] **Step 2: Update packaging workflow expectations**

Assert that the curated Story app suite contains the new transcript test.

### Task 4: Docs And KB

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Update: kb-mcp project `infinity-chat`

- [x] **Step 1: Update architecture/test-scope docs**

Refresh the `StorySessionScreen.tsx` row after the extraction and name transcript as an extracted slice.

- [x] **Step 2: Remember the slice boundary**

Create a KB entry that `StorySessionTranscript.tsx` owns transcript rendering, the length indicator
implementation, assistant message actions, and choices, while the screen owns data/mutations/dialog state and
header placement.

### Task 5: Verification And Commit

**Files:**

- All changed files

- [x] **Step 1: Run focused verification**

Run:
`npm test -- tests/app/story-session-transcript.test.tsx`
`npm test -- tests/app/story-session-screen.test.tsx`
`npm test -- tests/main/packaging/story-dev-workflow-scripts.test.ts`

- [x] **Step 2: Run Story/domain verification**

Run:
`npm run test:story:ui`
`npm run test:story`
`npm run audit:story-files`

- [x] **Step 3: Run repo gates**

Run:
`npm run typecheck`
`npm run lint`
`npm run build`
`npm exec prettier -- --check <changed files>`
`git diff --check`

- [ ] **Step 4: Commit**

Commit message: `Extract Story session transcript`
