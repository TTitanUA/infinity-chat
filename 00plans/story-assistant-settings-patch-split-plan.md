# Story Assistant Settings Patch Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move pure Story assistant model-settings patch derivation out of `StoryDraftAssistantDrawer.tsx`.

**Architecture:** Keep optimistic persistence, `settingsRef`, model loading and React event handlers in the drawer. Add pure helper functions to `story-assistant-model-settings.ts` for provider/model select values and custom sampling patches, so Story assistant drawers can share the same patch rules without a broad hook/controller refactor.

**Tech Stack:** React, TypeScript, Vitest, Story app test lane.

---

## Task 1: Extract Pure Story Assistant Settings Patches

**Files:**

- Modify: `src/features/story/story-assistant-model-settings.ts`
- Modify: `src/features/story/StoryDraftAssistantDrawer.tsx`
- Create: `tests/app/story-assistant-model-settings.test.ts`
- Modify: `scripts/story-test-suite.mjs`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Write the failing pure helper test**

Create `tests/app/story-assistant-model-settings.test.ts` importing helper names that do not exist yet:

- `createStoryAssistantProviderSelectionPatch`
- `createStoryAssistantModelSelectionPatch`
- `createStoryAssistantTemperaturePatch`
- `createStoryAssistantTopPPatch`
- `createStoryAssistantExtraSettingsPatch`

Cover provider clearing, provider model fallback, keeping current model when still available, empty model values, numeric clamping and automatic `samplingPreset: 'custom'` for manual edits.

- [x] **Step 2: Run the RED test**

Run:

```text
npm test -- tests/app/story-assistant-model-settings.test.ts
```

Expected: fail because the helper exports do not exist yet.

- [x] **Step 3: Implement helpers in `story-assistant-model-settings.ts`**

Add exported pure helpers:

- `type StoryAssistantSettingsPatch`
- `createStoryAssistantProviderSelectionPatch(providerId, providerModels, currentSettings)`
- `createStoryAssistantModelSelectionPatch(value)`
- `createStoryAssistantTemperaturePatch(currentSettings, value)`
- `createStoryAssistantTopPPatch(currentSettings, value)`
- `createStoryAssistantExtraSettingsPatch(currentSettings, patch)`
- `resolveStoryAssistantModelPill({ models, providers, settings })`

Return `null` when current settings are missing or the numeric value is not finite.

- [x] **Step 4: Rewire `StoryDraftAssistantDrawer.tsx`**

Replace inline settings-patch calculations with the helpers. Keep `persistSettingsPatch`, `loadChatModels`, `settingsRef`, `setModels`, and user-facing runtime-error text in the drawer.

- [x] **Step 5: Register and verify**

Add the new test to `storyTestSuites.app`.

Run:

```text
npm test -- tests/app/story-assistant-model-settings.test.ts tests/app/story-draft-assistant-runtime.test.ts
npm run test:story:ui
npm run test:story
npm run audit:story-files
npm run typecheck
npm run lint
npm run build
git diff --check
```

- [x] **Step 6: Document and commit**

Update docs/KB ownership notes and commit:

```text
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-assistant-settings-patch-split-plan.md scripts/story-test-suite.mjs src/features/story/StoryDraftAssistantDrawer.tsx src/features/story/story-assistant-model-settings.ts tests/app/story-assistant-model-settings.test.ts
git commit -m "Extract Story assistant settings patches"
```
