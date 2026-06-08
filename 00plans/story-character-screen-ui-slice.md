# Story Character Screen UI Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move presentational Story character editor UI out of `StoryCharacterScreen.tsx`.

**Architecture:** Keep `StoryCharacterScreen.tsx` responsible for loading, React state, assistant overlay
wiring, IPC-backed save/delete actions and form orchestration. Add a Story-only UI module for dialog,
proposal rendering and summary sidebar components that receive data/callbacks through props and do no
window-backed work.

**Tech Stack:** React, TypeScript, Testing Library, Vitest, Story frontend domain modules.

---

## Task 1: Character Screen UI Components

**Files:**

- Create: `src/features/story/story-character-screen-ui.tsx`
- Create: `tests/app/story-character-screen-ui.test.tsx`
- Modify: `src/features/story/StoryCharacterScreen.tsx`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Write the failing UI test**

Create `tests/app/story-character-screen-ui.test.tsx` and import the future module:

```ts
import {
  CharacterInlineProposal,
  CharacterProfileProposalPreview,
  CharacterSummarySidebar,
  DeleteCharacterDialog,
} from '@features/story/story-character-screen-ui';
```

Cover three UI behaviors:

- proposal preview renders summary, pending count, before/after values, and emits accept/reject callbacks;
- inline proposal renders the suggested value and emits per-field accept/reject callbacks;
- summary sidebar renders character status/visibility/agent/relation fallback data without requiring
  `window.infinity`.

- [x] **Step 2: Verify RED**

Run:

```text
npm test -- tests/app/story-character-screen-ui.test.tsx
```

Expected: fail because `@features/story/story-character-screen-ui` does not exist yet.

- [x] **Step 3: Extract presentational UI**

Create `src/features/story/story-character-screen-ui.tsx` and move these components from
`StoryCharacterScreen.tsx`:

- `DeleteCharacterDialog`;
- `CharacterInlineProposal`;
- `CharacterProfileProposalPreview`;
- `SummaryRow`;
- new `CharacterSummarySidebar` composed from the existing sidebar JSX.

Keep callbacks and state mutation in `StoryCharacterScreen.tsx`. The UI module may import icons, shared UI
components, CSS, `describeProfileStatus`, `describeVisibility`, and model types from
`story-character-screen-model.ts`, but it must not import `window.infinity`, stores or assistant drawers.

- [x] **Step 4: Verify GREEN and Story gates**

Run:

```text
npm test -- tests/app/story-character-screen-ui.test.tsx
npm run test:story:ui
npm run test:story
npm run audit:story-files
npm run typecheck
npm run lint
npm run build
git diff --check
```

- [x] **Step 5: Document and persist the ownership boundary**

Add the completed split to `00docs/domain-architecture-and-test-scope.md` and append the next numbered split
to `00plans/domain-architecture-test-scope-foundation.md`. Save a KB responsibility entry for the new UI
module after verification.

- [x] **Step 6: Commit**

Stage the touched files and commit:

```text
git add 00plans/story-character-screen-ui-slice.md 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md src/features/story/StoryCharacterScreen.tsx src/features/story/story-character-screen-ui.tsx tests/app/story-character-screen-ui.test.tsx
git commit -m "Extract Story character screen UI"
```
