# Story Parameters Settings Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move Story parameter vocabulary, schemas and normalization helpers out of `src/shared/story-settings.ts`.

**Architecture:** Add `src/shared/story-parameters-settings.ts` as the direct owner of Story parameter
contracts. Keep `src/shared/story-settings.ts` as the compatibility entrypoint that re-exports parameter and
scene contracts while retaining template, mechanics, canvas layout and project setup schemas.

**Tech Stack:** TypeScript, Zod, Vitest, shared Story contracts.

---

## Task 1: Story Parameters Shared Contracts

**Files:**

- Create: `src/shared/story-parameters-settings.ts`
- Create: `tests/shared/story-parameters-settings.test.ts`
- Modify: `src/shared/story-settings.ts`
- Modify: `scripts/story-test-suite.mjs`
- Modify: `tests/main/packaging/story-dev-workflow-scripts.test.ts`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Write the failing shared contract test**

Create `tests/shared/story-parameters-settings.test.ts` and import the future module:

```ts
import {
  createDefaultStoryParameters,
  isStoryParameterGenreNsfw,
  normalizeStoryParameters,
  storyParameterGenreVocabulary,
  storyParameterNsfwGenreValues,
  storyParametersInputSchema,
} from '@shared/story-parameters-settings';
```

Cover:

- defaults still parse to the current Story parameter defaults;
- legacy English ids normalize to current Russian vocabulary values;
- invalid parameter input reports a validation issue through `storyParametersInputSchema`;
- the NSFW genre list agrees with vocabulary entries marked `nsfw: true`.

- [x] **Step 2: Verify RED**

Run:

```text
npm test -- tests/shared/story-parameters-settings.test.ts
```

Expected: fail because `@shared/story-parameters-settings` does not exist yet.

- [x] **Step 3: Extract Story parameter contracts**

Create `src/shared/story-parameters-settings.ts` and move these exports and private helpers from
`src/shared/story-settings.ts`:

- `StoryParameterVocabularyEntry`;
- `storyParameterGenreValues`, `storyParameterToneValues`, `storyParameterPaceValues`;
- `StoryParameterGenreValue`, `StoryParameterToneValue`, `StoryParameterPaceValue`;
- `storyParameterGenreVocabulary`, `storyParameterToneVocabulary`, `storyParameterPaceVocabulary`;
- `storyParameterNsfwGenreValues`;
- all `storyParameter*Schema` parameter schemas;
- `defaultStoryParameterGenreDynamics`, `storyParameterGenreDynamicsSchema`;
- `storyParametersSchema`, `storyParametersInputSchema`;
- `StoryParameters`;
- `createDefaultStoryParameters`, `normalizeStoryParameters`, `isStoryParameterGenreNsfw`;
- private legacy maps and lenient coercion helpers.

Keep in `src/shared/story-settings.ts`:

- `export * from './story-scene-settings';`
- `export * from './story-parameters-settings';`
- template/project setup schemas;
- mechanics settings schemas;
- canvas layout schemas;
- project settings/setup DTO schemas and types.

Import `storyParametersInputSchema` from `./story-parameters-settings` for
`storyProjectDraftSettingsSchema`.

- [x] **Step 4: Include focused test in Story shared suite**

Add `tests/shared/story-parameters-settings.test.ts` to `scripts/story-test-suite.mjs` near
`story-scene-settings.test.ts` and add the packaging expectation.

- [x] **Step 5: Verify GREEN and Story gates**

Run:

```text
npm test -- tests/shared/story-parameters-settings.test.ts tests/shared/story-scene-settings.test.ts tests/shared/story-state.test.ts
npm test -- tests/shared/ipc-contracts.test.ts
npm test -- tests/main/packaging/story-dev-workflow-scripts.test.ts
npm run test:story:shared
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
`story-parameters-settings.ts` after verification.

- [x] **Step 7: Commit**

Stage the touched files and commit:

```text
git add 00plans/story-parameters-settings-split.md 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md scripts/story-test-suite.mjs tests/main/packaging/story-dev-workflow-scripts.test.ts src/shared/story-settings.ts src/shared/story-parameters-settings.ts tests/shared/story-parameters-settings.test.ts
git commit -m "Extract Story parameters settings"
```
