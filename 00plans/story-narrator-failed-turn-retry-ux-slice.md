# Story Narrator Failed Turn Retry UX Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Let users recover from a failed Story narrator turn by retrying the failed narrator response from the
playable scene transcript.

**Architecture:** Reuse existing `storyRuntime:regenerateAssistantMessage`; do not add IPC/preload/backend
commands. Keep eligibility/copy in a pure Story session helper, render the transcript action through injected
callbacks, and keep typed `window.infinity` mutation/cache ownership in `StorySessionScreen.tsx`. Backend
coverage only locks the desired branch behavior: failed guardrail output skips post-turn jobs, then a
successful retry replaces that failed branch and runs normal post-turn jobs.

**Tech Stack:** TypeScript, React, TanStack Query, typed preload/window.infinity, Vitest, Story runtime service
tests, Markdown docs.

---

## Task 1: Pure Retry Presentation Model

**Files:**

- Modify: `src/features/story/session/story-session-play-model.ts`
- Modify: `tests/app/story-session-play-model.test.ts`

- [x] **Step 1: Write RED model tests**

Add direct tests for `getStoryNarratorRetryPresentation(input)` with this result shape:

```ts
type StoryNarratorRetryPresentation = {
  readonly canRetry: boolean;
  readonly label: string;
  readonly ariaLabel: string;
};
```

Cover:

- latest assistant `status: 'error'`, non-readonly, no later messages -> `{ canRetry: true, label:
'Повторить ход', ariaLabel: 'Повторить ход нарратора' }`;
- same message while `retryPendingForMessageId` matches -> `{ canRetry: false, label: 'Повторяем...',
ariaLabel: 'Повторяем ход нарратора' }`;
- user messages cannot retry;
- completed assistant messages cannot retry;
- older failed assistant messages cannot retry when `hasLaterMessages=true`;
- read-only completed scenes cannot retry.

Run:

```text
npm exec -- vitest run tests/app/story-session-play-model.test.ts
```

Expected: FAIL because the helper does not exist yet.

- [x] **Step 2: Implement helper**

In `story-session-play-model.ts`, export `StoryNarratorRetryPresentation` and
`getStoryNarratorRetryPresentation`. The helper must stay window-free and return pending copy when
`retryPendingForMessageId === message.id`; otherwise it allows retry only for assistant error messages with no
later messages and `isReadOnly=false`.

- [x] **Step 3: Run GREEN model tests**

Run:

```text
npm exec -- vitest run tests/app/story-session-play-model.test.ts
```

Expected: PASS.

## Task 2: Transcript Retry Affordance

**Files:**

- Modify: `src/features/story/session/StorySessionTranscript.tsx`
- Modify: `tests/app/story-session-transcript.test.tsx`
- Optional modify: `src/features/story/StorySessionScreen.module.css`

- [x] **Step 1: Write RED transcript tests**

Extend `StorySessionTranscript` props with:

```ts
readonly onRetryNarratorTurn: (message: ChatMessage) => void;
readonly retryPendingForMessageId: string | null;
```

Add tests proving:

- latest failed narrator turn renders a `Повторить ход нарратора` button and calls
  `onRetryNarratorTurn(failedAssistant)`;
- older failed narrator turns with later messages do not render the retry action;
- matching `retryPendingForMessageId` renders disabled pending copy `Повторяем...`.

Run:

```text
npm exec -- vitest run tests/app/story-session-transcript.test.tsx
```

Expected: FAIL until the component is wired.

- [x] **Step 2: Implement transcript action**

In `StorySessionTranscript.tsx`, import `RotateCcw` and `getStoryNarratorRetryPresentation`. Pass retry props
through to `StoryMessageItem`. For assistant messages, render a secondary `Button` in `messageActions` when
the helper returns `canRetry=true` or the current message is pending retry. Disable the button when
`canRetry=false`, and guard `onClick` so only retryable messages invoke `onRetryNarratorTurn(message)`.

Do not show choice generation for failed narrator turns; the existing `message.status === 'complete'`
condition should continue to enforce that.

- [x] **Step 3: Run GREEN transcript tests**

Run:

```text
npm exec -- vitest run tests/app/story-session-transcript.test.tsx
```

Expected: PASS.

## Task 3: Story Session Screen Retry Mutation

**Files:**

- Modify: `src/features/story/StorySessionScreen.tsx`
- Modify: `tests/app/story-session-screen.test.tsx`
- Modify if needed: `tests/app/story-session-screen-test-utils.tsx`

- [x] **Step 1: Write RED screen tests**

Add tests proving:

- clicking `Повторить ход нарратора` calls `window.infinity.storyRuntime.regenerateAssistantMessage` with
  `{ projectId, sessionId, assistantMessageId }`;
- successful retry upserts the returned user and assistant messages into the Story transcript;
- retry failure uses fallback copy `Не удалось повторить ход нарратора.` or the supplied
  `userFacing.message`, and leaves the failed assistant visible.

Run:

```text
npm exec -- vitest run tests/app/story-session-screen.test.tsx
```

Expected: FAIL because screen does not pass retry props or mutation yet.

- [x] **Step 2: Add bridge mock**

In `tests/app/story-session-screen-test-utils.tsx`, add `storyRuntime.regenerateAssistantMessage` mock returning
`{ runId, userMessage, assistantMessage }` with a replacement complete narrator message.

- [x] **Step 3: Implement screen mutation**

In `StorySessionScreen.tsx`, add a `useMutation` that calls
`window.infinity.storyRuntime.regenerateAssistantMessage({ projectId, sessionId, assistantMessageId:
message.id })`. On success, clear `runtimeError`, invalidate context state and pending subjective proposals,
and upsert returned user/assistant messages into `queryKey` with existing `upsertMessageIntoPages`. On error,
set `runtimeError` through `toStorySessionUserFacingError(error, 'Не удалось повторить ход нарратора.')`.

Pass transcript props:

```ts
onRetryNarratorTurn: (target) => retryNarratorMutation.mutate(target),
retryPendingForMessageId: retryNarratorMutation.isPending
  ? (retryNarratorMutation.variables?.id ?? null)
  : null,
```

Do not add new preload, IPC, backend service, or shared contract methods.

- [x] **Step 4: Run GREEN screen tests**

Run:

```text
npm exec -- vitest run tests/app/story-session-screen.test.tsx
```

Expected: PASS.

## Task 4: Backend Retry Regression

**Files:**

- Modify: `tests/main/services/story-runtime-service.turn-memory.test.ts`

- [x] **Step 1: Write backend regression**

Add coverage in `story-runtime-service.turn-memory.test.ts` proving:

- first `sendTurn` attempt streams top-level JSON and fails via narrator output guardrail;
- `memoryExtractionPolicy.afterAssistantCompletion` is not called after the failed attempt;
- `regenerateAssistantMessage` on the failed assistant id succeeds when the adapter returns prose on the second
  attempt;
- the replacement assistant is `status: 'complete'`, has a different id, and normal memory extraction is
  called once for the replacement assistant.

Run:

```text
npm exec -- vitest run tests/main/services/story-runtime-service.turn-memory.test.ts
```

Expected: PASS if existing backend branching already supports failed-assistant retry.

- [x] **Step 2: Fix backend only if needed**

If the test fails because failed assistants are rejected, inspect `src/main/story/story-runtime-branching.ts`.
Desired rule: regenerate accepts assistant `complete` and `error`, rejects `streaming`. Do not loosen beyond
that. If the test fails because memory remains skipped after successful retry, inspect
`createStoryNarratorResponse`; only thrown guardrail failures should skip post-turn jobs.

- [x] **Step 3: Run GREEN backend regression**

Run:

```text
npm exec -- vitest run tests/main/services/story-runtime-service.turn-memory.test.ts
```

Expected: PASS.

## Task 5: Docs, KB, Verification And Commit

**Files:**

- Modify: `00wiki/ai-interactive-story.md`
- Modify: `00plans/ai-interactive-story-rework-plan.md`
- Modify: `00plans/ai-interactive-story-rework-completed-slices.md`
- Modify: `00plans/story-narrator-failed-turn-retry-ux-slice.md`

- [x] **Step 1: Update wiki**

Document that a failed narrator turn in the playable scene can be retried, that retry uses existing narrator
regeneration, replaces the failed branch, and only successful replacement runs normal post-turn processing.

- [x] **Step 2: Update rework plan history**

Append a completed Stage J entry to `00plans/ai-interactive-story-rework-completed-slices.md`. Update
`00plans/ai-interactive-story-rework-plan.md` so retry UX is complete and next Stage J recommendation is
softer narrative quality diagnostics.

- [x] **Step 3: Save KB note**

Use `kb_remember` with `project_id="infinity-chat"`:

```text
Story failed narrator retry UX reuses `storyRuntime.regenerateAssistantMessage` from `StorySessionScreen`.
The transcript shows `Повторить ход` only for the latest non-readonly assistant error turn, and successful
replacement follows the normal `createStoryNarratorResponse` post-turn path.
```

- [x] **Step 4: Run focused tests**

Run:

```text
npm exec -- vitest run tests/app/story-session-play-model.test.ts tests/app/story-session-transcript.test.tsx tests/app/story-session-screen.test.tsx tests/main/services/story-runtime-service.turn-memory.test.ts
```

Expected: PASS.

- [x] **Step 5: Run final gates**

Run:

```text
npm run test:story:ui
npm run test:story:runtime
npm exec -- prettier --check 00plans/story-narrator-failed-turn-retry-ux-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/features/story/session/story-session-play-model.ts src/features/story/session/StorySessionTranscript.tsx src/features/story/session/story-session-message-cache.ts src/features/story/session/use-story-session-stream-messages.ts src/features/story/StorySessionScreen.tsx src/features/story/StorySessionScreen.module.css tests/app/story-session-play-model.test.ts tests/app/story-session-transcript.test.tsx tests/app/story-session-screen.test.tsx tests/app/story-session-screen-test-utils.tsx tests/main/services/story-runtime-service.turn-memory.test.ts --ignore-unknown
git diff --check
npm run audit:story-files
npm run typecheck
npm run lint
npm run test:story
npm run build
```

Expected: all commands PASS and `npm run audit:story-files` reports only `ok`.

- [x] **Step 6: Commit**

Commit after verification:

```text
git add 00plans/story-narrator-failed-turn-retry-ux-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/features/story/session/story-session-play-model.ts src/features/story/session/StorySessionTranscript.tsx src/features/story/session/story-session-message-cache.ts src/features/story/session/use-story-session-stream-messages.ts src/features/story/StorySessionScreen.tsx src/features/story/StorySessionScreen.module.css tests/app/story-session-play-model.test.ts tests/app/story-session-transcript.test.tsx tests/app/story-session-screen.test.tsx tests/app/story-session-screen-test-utils.tsx tests/main/services/story-runtime-service.turn-memory.test.ts
git commit -m "Add Story narrator retry action"
```

## Subagent Split

- Worker A: Task 1 pure retry presentation model.
- Worker B: Task 2 transcript retry affordance.
- Worker C: Task 3 Story screen mutation and screen tests.
- Worker D: Task 4 backend retry regression.
- Main agent: Task 5 docs/KB/final verification/final review/commit.
