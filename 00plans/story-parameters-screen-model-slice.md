# Story Parameters Screen Model Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move pure Story Parameters screen option and display model helpers out of `StoryParametersScreen.tsx`.

**Architecture:** Keep `StoryParametersScreen.tsx` responsible for loading the project, React state,
assistant overlay wiring, user interactions and `window.infinity` save orchestration. Add a Story-only model
module for option metadata, grouped/filtered choices, summary/proposal rows, project-safe parameter
normalization and save-error fallback text.

**Tech Stack:** React, TypeScript, Vitest, Story frontend domain modules.

---

## Task 1: Story Parameters Screen Model

**Files:**

- Create: `src/features/story/story-parameters-screen-model.ts`
- Create: `tests/app/story-parameters-screen-model.test.ts`
- Modify: `src/features/story/StoryParametersScreen.tsx`
- Modify: `scripts/story-test-suite.mjs`
- Modify: `tests/main/packaging/story-dev-workflow-scripts.test.ts`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Write the failing model test**

Create `tests/app/story-parameters-screen-model.test.ts` and import the future module:

```ts
import {
  createParametersProposalRows,
  createStoryParametersSummaryRows,
  filterOptionsForProject,
  formatGenreDynamicsSummary,
  genreOptions,
  getStoryParametersErrorMessage,
  groupOptionsByCategory,
  normalizeParametersForProject,
} from '@features/story/story-parameters-screen-model';
```

Cover:

- non-NSFW projects filter NSFW genre options while NSFW projects keep them;
- choice options can be grouped by category and summary rows use the same labels as the screen;
- proposal rows include only changed fields and fall back to `Без изменений`;
- project normalization removes NSFW genres for safe projects and falls back to default safe genres when needed;
- error-message fallback keeps explicit `Error.message` and otherwise returns the localized save error.

- [x] **Step 2: Verify RED**

Run:

```text
npm test -- tests/app/story-parameters-screen-model.test.ts
```

Expected: fail because `@features/story/story-parameters-screen-model` does not exist yet.

- [x] **Step 3: Extract the pure model**

Create `src/features/story/story-parameters-screen-model.ts` and move these pure items from
`StoryParametersScreen.tsx`:

- `ParametersProposal`;
- `ParametersProposalRow`;
- `ParameterOption`;
- `genreOptions`, `toneOptions`, `paceOptions`;
- `perspectiveOptions`, `detailLevelOptions`, `agencyModeOptions`, `ratingOptions`;
- `genreDynamicFields`;
- `selectedLabels`;
- `findOptionLabel`;
- `formatGenreDynamicsSummary`;
- `createParametersProposalRows`;
- `createParametersProposalRow`;
- `createVocabularyOptions`;
- `filterOptionsForProject`;
- `groupOptionsByCategory`;
- `normalizeParametersForProject`;
- `getStoryParametersErrorMessage`.

Add `createStoryParametersSummaryRows(parameters)` so the screen no longer builds summary rows inline.

Keep in `StoryParametersScreen.tsx`:

- React state and effects;
- assistant overlay open/close logic;
- project load/save commands;
- proposal accept/reject state transitions;
- form rendering and event handlers.

- [x] **Step 4: Include focused test in Story app suite**

Add `tests/app/story-parameters-screen-model.test.ts` to `scripts/story-test-suite.mjs` near
`story-parameters-assistant-tools.test.ts` and add the packaging expectation.

- [x] **Step 5: Verify GREEN and Story gates**

Run:

```text
npm test -- tests/app/story-parameters-screen-model.test.ts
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
to `00plans/domain-architecture-test-scope-foundation.md`. Save a KB responsibility entry for
`story-parameters-screen-model.ts` after verification.

- [x] **Step 7: Commit**

Stage the touched files and commit:

```text
git add 00plans/story-parameters-screen-model-slice.md 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md scripts/story-test-suite.mjs tests/main/packaging/story-dev-workflow-scripts.test.ts src/features/story/StoryParametersScreen.tsx src/features/story/story-parameters-screen-model.ts tests/app/story-parameters-screen-model.test.ts
git commit -m "Extract Story parameters screen model"
```
