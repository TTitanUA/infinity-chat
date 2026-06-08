# Story Draft Assistant Drawer UI Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move Story draft assistant message-list presentation out of `StoryDraftAssistantDrawer.tsx`.

**Architecture:** Keep `StoryDraftAssistantDrawer.tsx` responsible for loading, React state, model settings,
stream handling and window-backed assistant orchestration. Add a Story-only UI module for quick-action/message
list rendering that receives messages and callbacks through props and performs no IPC/window work.

**Tech Stack:** React, TypeScript, Testing Library, Vitest, Story frontend domain modules.

---

## Task 1: Draft Assistant Message List UI

**Files:**

- Create: `src/features/story/story-draft-assistant-drawer-ui.tsx`
- Create: `tests/app/story-draft-assistant-drawer-ui.test.tsx`
- Modify: `src/features/story/StoryDraftAssistantDrawer.tsx`
- Modify: `scripts/story-test-suite.mjs`
- Modify: `tests/main/packaging/story-dev-workflow-scripts.test.ts`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Write the failing UI test**

Create `tests/app/story-draft-assistant-drawer-ui.test.tsx` and import the future module:

```ts
import { StoryDraftAssistantMessageList } from '@features/story/story-draft-assistant-drawer-ui';
```

Cover three UI behaviors:

- quick actions and clear confirmation render in the message list and emit `onQuickActionRun`,
  `onClearCancel`, and `onClearConfirm`;
- user/assistant/tool-call messages render with role labels, tool proposals are summarized, and only the
  latest assistant message exposes regenerate;
- pending status renders while a send/regenerate/quick action is in progress.

- [x] **Step 2: Verify RED**

Run:

```text
npm test -- tests/app/story-draft-assistant-drawer-ui.test.tsx
```

Expected: fail because `@features/story/story-draft-assistant-drawer-ui` does not exist yet.

- [x] **Step 3: Extract message-list UI**

Create `src/features/story/story-draft-assistant-drawer-ui.tsx` and move the presentational message-list
logic from `StoryDraftAssistantDrawer.tsx`:

- quick actions block;
- loading/error/empty messages;
- clear confirmation card;
- message card rendering with role labels and tool-call summaries;
- pending "assistant is thinking" status;
- latest-message regenerate button.

Keep `handleQuickAction`, `handleClearAssistantChat`, `handleRegenerateAssistantMessage`, message sorting,
stream handling, settings dialog, composer and all `window.infinity` calls in `StoryDraftAssistantDrawer.tsx`.

- [x] **Step 4: Include focused test in Story app suite**

Add `tests/app/story-draft-assistant-drawer-ui.test.tsx` to `scripts/story-test-suite.mjs` and the packaging
expectation in `tests/main/packaging/story-dev-workflow-scripts.test.ts`.

- [x] **Step 5: Verify GREEN and Story gates**

Run:

```text
npm test -- tests/app/story-draft-assistant-drawer-ui.test.tsx
npm test -- tests/main/packaging/story-dev-workflow-scripts.test.ts
npm run test:story:ui
npm run test:story
npm run audit:story-files
npm run typecheck
npm run lint
npm run build
git diff --check
```

- [x] **Step 6: Document and persist the ownership boundary**

Add the completed split to `00docs/domain-architecture-and-test-scope.md` and append the next numbered split
to `00plans/domain-architecture-test-scope-foundation.md`. Save a KB responsibility entry for the new UI
module after verification.

- [x] **Step 7: Commit**

Stage the touched files and commit:

```text
git add 00plans/story-draft-assistant-drawer-ui-slice.md 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md scripts/story-test-suite.mjs tests/main/packaging/story-dev-workflow-scripts.test.ts src/features/story/StoryDraftAssistantDrawer.tsx src/features/story/story-draft-assistant-drawer-ui.tsx tests/app/story-draft-assistant-drawer-ui.test.tsx
git commit -m "Extract Story draft assistant message UI"
```
