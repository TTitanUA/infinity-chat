# Story Session Screen Header UI Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move the Story Session screen header/action presentation out of `StorySessionScreen.tsx` so the
screen drops below the warning threshold without changing behavior.

**Architecture:** Keep `StorySessionScreen.tsx` responsible for React Query loading/mutations, stream/cache
updates, dialog state, runtime errors, role draft state, subjective proposal review orchestration and all
`window.infinity` calls. Create a window-free `StorySessionHeader` under `src/features/story/session` that owns
only the title/subtitle, context/role/codex/review/complete actions, pending review action and length
indicator composition. Reuse existing `@shared/ui` primitives and `StorySessionScreen.module.css`.

**Tech Stack:** React, TypeScript, Vitest, React Testing Library, Story frontend session slice.

---

## Task 1: Story Session Header UI

**Files:**

- Create: `src/features/story/session/StorySessionHeader.tsx`
- Create: `src/features/story/session/StorySessionScreenView.tsx`
- Create: `src/features/story/session/StorySessionDialogs.tsx`
- Create: `src/features/story/session/story-session-screen-errors.ts`
- Modify: `src/features/story/StorySessionScreen.tsx`
- Create: `tests/app/story-session-header.test.tsx`
- Create: `tests/app/story-session-screen-view.test.tsx`
- Create: `tests/app/story-session-screen-errors.test.ts`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-session-screen-header-ui-slice.md`

- [x] **Step 1: Write the failing header UI test**

Create `tests/app/story-session-header.test.tsx` and import the future component:

```ts
import { StorySessionHeader } from '@features/story/session/StorySessionHeader';
```

Add focused coverage for:

- title and active/completed subtitle rendering;
- context, player role, codex, subjective review and completion callbacks;
- context, role and completion disabled states;
- pending completion review branch rendering `Открыть завершение`;
- length indicator metrics inside the header.

- [x] **Step 2: Verify RED**

Run:

```text
npm test -- tests/app/story-session-header.test.tsx
```

Expected: fail because `StorySessionHeader` is not exported yet.

Result: failed on unresolved `@features/story/session/StorySessionHeader`, confirming the test is RED before
implementation.

- [x] **Step 3: Extract the window-free header presentation**

Create `src/features/story/session/StorySessionHeader.tsx`.

Move only the header presentation out of `StorySessionScreen.tsx`:

- title/subtitle block;
- context state button;
- player role button;
- codex button;
- subjective proposal inbox button and badge;
- complete/open-completion button branch;
- `StorySessionLengthIndicator` placement.

The component must receive computed labels, booleans, `lengthSignals` and callbacks as props. It must not
import `useUiStore`, use React Query, call `window.infinity`, mutate screen state directly, render dialogs, or
know about IPC DTOs beyond the existing `SceneLengthSignals` UI type.

Keep `StorySessionScreen.tsx` responsible for:

- queries/mutations and cache invalidation;
- stream event handling;
- dialog open/close state;
- role draft state and role save orchestration;
- completion review orchestration;
- subjective proposal review orchestration;
- all `window.infinity` bindings.

- [x] **Step 4: Verify GREEN**

Run:

```text
npm test -- tests/app/story-session-header.test.tsx
npm test -- tests/app/story-session-screen.test.tsx
npm test -- tests/app/story-session-transcript.test.tsx
npm test -- tests/app/story-session-composer.test.tsx
```

Expected: all focused tests pass.

Result: header, screen, transcript and composer focused tests passed, but header-only extraction left
`StorySessionScreen.tsx` at 677 lines, still above the warning threshold.

Header-only extraction left `StorySessionScreen.tsx` above the warning threshold. Add a helper follow-up:

- [x] **Step 4a: Write the failing screen view test**

Create `tests/app/story-session-screen-view.test.tsx` and import the future export:

```ts
import { StorySessionScreenView } from '@features/story/session/StorySessionScreenView';
```

Cover window-free composition of the header, transcript, composer and callback wiring. The screen view receives
already-computed grouped props and does not own queries, mutations or window-backed orchestration.

- [x] **Step 4b: Verify view RED**

Run:

```text
npm test -- tests/app/story-session-screen-view.test.tsx
```

Expected: fail because `StorySessionScreenView` is not exported yet.

Result: failed on unresolved `@features/story/session/StorySessionScreenView`, confirming the view test is RED
before implementation.

- [x] **Step 4c: Extract screen view/dialog composition**

Create `src/features/story/session/StorySessionScreenView.tsx` and
`src/features/story/session/StorySessionDialogs.tsx`.

Move only presentation composition out of `StorySessionScreen.tsx`:

- wrapping `<section>` with `aria-labelledby`;
- `StorySessionHeader`;
- transcript/composer body;
- debug, subjective inbox, context, role, trace and completion dialog conditional rendering.

The screen still computes all labels/errors/query state, owns all mutations and passes callbacks/values down.

Result: `StorySessionScreenView`, `StorySessionDialogs` and `story-session-screen-errors` were extracted.
Focused view/header/error/session tests passed, and `StorySessionScreen.tsx` is now 598 lines.

- [x] **Step 5: Run Story UI and quality gates**

Run:

```text
npx prettier --check 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-session-screen-header-ui-slice.md src/features/story/StorySessionScreen.tsx src/features/story/session/StorySessionHeader.tsx src/features/story/session/StorySessionScreenView.tsx src/features/story/session/StorySessionDialogs.tsx src/features/story/session/story-session-screen-errors.ts tests/app/story-session-header.test.tsx tests/app/story-session-screen-view.test.tsx tests/app/story-session-screen-errors.test.ts
git diff --check
npm run test:story:ui
npm run test:story
npm run typecheck
npm run lint
npm run build
npm run audit:story-files
```

Expected: all commands exit `0`, and `StorySessionScreen.tsx` is below the 600-line warning threshold.

Result: targeted Prettier, `git diff --check`, `test:story:ui` (393/393), `test:story` (640/640),
`typecheck`, `lint`, `build` and `audit:story-files` passed. `StorySessionScreen.tsx` is now 598 lines
and reports `ok`.

- [x] **Step 6: Document and persist the ownership boundary**

Update `00docs/domain-architecture-and-test-scope.md` and
`00plans/domain-architecture-test-scope-foundation.md` with the completed split:

- `StorySessionHeader.tsx` owns the Story Session header/action presentation;
- `StorySessionScreenView.tsx` and `StorySessionDialogs.tsx` own window-free screen/dialog composition;
- `story-session-screen-errors.ts` owns screen error fallback normalization;
- `StorySessionScreen.tsx` keeps React Query, stream/cache updates, dialog state, mutations and window-backed
  orchestration.

Remember/update KB ownership with `project_id="infinity-chat"`.

Result: docs and foundation plan now record the Story Session header/view/dialog/error-helper split, and KB
ownership entries were updated with explicit `project_id="infinity-chat"`.

- [x] **Step 7: Commit**

Stage the touched files and commit:

```text
git add 00plans/story-session-screen-header-ui-slice.md 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md src/features/story/StorySessionScreen.tsx src/features/story/session/StorySessionHeader.tsx src/features/story/session/StorySessionScreenView.tsx src/features/story/session/StorySessionDialogs.tsx src/features/story/session/story-session-screen-errors.ts tests/app/story-session-header.test.tsx tests/app/story-session-screen-view.test.tsx tests/app/story-session-screen-errors.test.ts
git commit -m "Extract Story session screen header UI"
```
