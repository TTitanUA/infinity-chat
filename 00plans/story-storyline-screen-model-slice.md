# Story Storyline Screen Model Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move pure Story storyline editor model logic out of `StoryStorylineScreen.tsx`.

**Architecture:** Keep the React screen responsible for loading, state, handlers, dialogs and JSX. Add a
Story-only model module that owns storyline profile types, default field definitions, legacy normalization,
active profile field selection, save-attribute construction, entity lookup and display/error labels.

**Tech Stack:** React, TypeScript, Vitest, Story domain frontend modules.

---

## Task 1: Storyline Screen Model

**Files:**

- Create: `src/features/story/story-storyline-screen-model.ts`
- Create: `tests/app/story-storyline-screen-model.test.ts`
- Modify: `src/features/story/StoryStorylineScreen.tsx`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Write the failing model test**

Create `tests/app/story-storyline-screen-model.test.ts` and import the future module:

```ts
import {
  createActiveProfileFieldDefinitions,
  createStorylineAttributes,
  createStorylineForm,
  findStorylineEntity,
  profileFieldDefinitions,
} from '@features/story/story-storyline-screen-model';
```

Cover four behaviors:

- legacy attributes normalize into the editable storyline form;
- enabled codex profile fields sort by `sortOrder`/`label`, ignore disabled and unknown fields, and preserve
  fallback row metadata;
- save attributes trim active fields, remove empty current/legacy fields and preserve unrelated attributes;
- `findStorylineEntity` resolves either direct entity id or legacy `sourceNodeId`.

- [x] **Step 2: Verify RED**

Run:

```text
npm test -- tests/app/story-storyline-screen-model.test.ts
```

Expected: fail because `@features/story/story-storyline-screen-model` does not exist yet.

- [x] **Step 3: Extract the model**

Create `src/features/story/story-storyline-screen-model.ts` and move pure logic from
`StoryStorylineScreen.tsx`:

- `StorylineEntity`, `ProfileFieldSchema`, `StorylineProfileStatus`, `StorylineProfileFieldKey`,
  `StorylineAttributesDraft`, `StorylineProfileFieldDefinition`, `StorylineForm`;
- `profileStatusOptions`, `storylineStateOptions`, `profileFieldDefinitions`;
- `createStorylineForm`, `createActiveProfileFieldDefinitions`, `createStorylineAttributes`,
  `findStorylineEntity`, `sortProfileFields`, `describeProfileStatus`, `describeVisibility`,
  `getSourceNodeId`, `getErrorMessage`;
- private JSON/normalization helpers and legacy field key constants.

Update `StoryStorylineScreen.tsx` to import those exports and keep only React state/effects/actions/JSX plus
small presentational components.

- [x] **Step 4: Verify GREEN and Story gates**

Run:

```text
npm test -- tests/app/story-storyline-screen-model.test.ts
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
to `00plans/domain-architecture-test-scope-foundation.md`. Save a KB responsibility entry for the new model
module after verification.

- [x] **Step 6: Commit**

Stage the touched files and commit:

```text
git add 00plans/story-storyline-screen-model-slice.md 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md src/features/story/StoryStorylineScreen.tsx src/features/story/story-storyline-screen-model.ts tests/app/story-storyline-screen-model.test.ts
git commit -m "Extract Story storyline screen model"
```
