# Story Parameters Screen UI Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move Story Parameters screen presentation out of `StoryParametersScreen.tsx` so the screen drops below
the warning threshold without changing behavior.

**Architecture:** Keep `StoryParametersScreen.tsx` responsible for project loading, React state/effects,
assistant overlay lifecycle, proposal accept/reject state transitions, and `window.infinity` save
orchestration. Add a window-free `story-parameters-screen-ui.tsx` module that owns the loaded content JSX,
choice/proposal widgets, summary sidebar, empty/load/error messages and header presentation. Reuse the existing
`StoryParametersScreen.module.css` styles and `@shared/ui` primitives.

**Tech Stack:** React, TypeScript, Vitest, React Testing Library, Story frontend domain modules.

---

## Task 1: Story Parameters Screen UI

**Files:**

- Create: `src/features/story/story-parameters-screen-ui.tsx`
- Create: `tests/app/story-parameters-screen-ui.test.tsx`
- Modify: `src/features/story/StoryParametersScreen.tsx`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-parameters-screen-ui-slice.md`

- [x] **Step 1: Write the failing UI test**

Create `tests/app/story-parameters-screen-ui.test.tsx` and import the future module:

```ts
import {
  StoryParametersScreenHeader,
  StoryParametersScreenContent,
  StoryParametersScreenMessage,
} from '@features/story/story-parameters-screen-ui';
```

Cover:

- header renders project title, save status chips, back/assistant/save controls, and emits callbacks;
- content renders the proposal preview, grouped genre/tone choices, genre dynamics fields, presentation
  option sections, notes textarea and summary sidebar;
- content emits choice, genre dynamic, notes, proposal accept/reject and submit callbacks;
- message component renders loading, error and template-required text without needing `window.infinity`.

- [x] **Step 2: Verify RED**

Run:

```text
npm test -- tests/app/story-parameters-screen-ui.test.tsx
```

Expected: fail because `@features/story/story-parameters-screen-ui` does not exist yet.

- [x] **Step 3: Extract the window-free UI module**

Create `src/features/story/story-parameters-screen-ui.tsx`.

Move these presentational pieces out of `StoryParametersScreen.tsx`:

- screen header JSX, including back, assistant, save button and save-status chips;
- loaded content JSX, including form, proposal preview, parameter blocks, grouped choice grids, dynamic fields,
  notes textarea and summary sidebar;
- `ParameterBlock`, `ChoiceGrid`, `GroupedChoiceGrid`, `ChoiceChip`, `FieldSet`,
  `ParametersProposalPreview`.

The new UI module should receive data and callbacks as props. It must not import `useUiStore`, call
`window.infinity`, load projects, mutate React state directly through screen setters, or import
`StoryParametersAssistantDrawer`.

Keep `StoryParametersScreen.tsx` responsible for:

- `useUiStore` overlay state;
- project loading and template/error status handling;
- `parameters`, `parametersProposal`, `saveStatus` and `saveErrorMessage` state;
- `handleSaveParameters`, `handleBack`, `handleAssistantToggle`, `handleParametersProposal`,
  `handleAcceptParametersProposal`;
- patching/toggling parameters before passing callbacks to the UI module;
- rendering `StoryParametersAssistantDrawer`.

- [x] **Step 4: Verify GREEN**

Run:

```text
npm test -- tests/app/story-parameters-screen-ui.test.tsx
npm test -- tests/app/story-parameters-screen-model.test.ts
```

Expected: both focused tests pass.

- [x] **Step 5: Run Story UI and quality gates**

Run:

```text
npm run format:check
git diff --check
npm run test:story:ui
npm run test:story
npm run typecheck
npm run lint
npm run build
npm run audit:story-files
```

Expected: all commands exit `0`, and `StoryParametersScreen.tsx` is below the 600-line warning threshold.

Result: `git diff --check`, focused tests, `npm run test:story:ui`, `npm run test:story`,
`npm run typecheck`, `npm run lint`, `npm run build`, `npm run audit:story-files`, and touched-file Prettier
checks passed. Full `npm run format:check` currently fails on unrelated pre-existing formatting drift across
the repository; touched files were checked with Prettier.

- [x] **Step 6: Document and persist the ownership boundary**

Update `00docs/domain-architecture-and-test-scope.md` and
`00plans/domain-architecture-test-scope-foundation.md` with the completed split:

- `story-parameters-screen-ui.tsx` owns window-free Story Parameters screen presentation;
- `StoryParametersScreen.tsx` keeps loading, state/effects, assistant overlay wiring, proposal transitions and
  IPC-backed save orchestration.

Saved and updated KB responsibility entries for the UI/model ownership using `project_id="infinity-chat"`.

- [x] **Step 7: Commit**

Stage the touched files and commit:

```text
git add 00plans/story-parameters-screen-ui-slice.md 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md src/features/story/StoryParametersScreen.tsx src/features/story/story-parameters-screen-ui.tsx tests/app/story-parameters-screen-ui.test.tsx
git commit -m "Extract Story parameters screen UI"
```
