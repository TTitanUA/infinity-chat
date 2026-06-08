# Story Draft Assistant Runtime Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move Story Draft Assistant window-backed session/runtime orchestration out of `StoryDraftAssistantDrawer.tsx`.

**Architecture:** `StoryDraftAssistantDrawer.tsx` remains the React container for UI state, user events, stream state and JSX. The new `story-draft-assistant-runtime.ts` module owns assistant session lookup/creation, draft route resolution, discussion/patch send flows, regeneration flows, worker-session cleanup, fallback assistant-message replacement and provider chat-model loading.

**Tech Stack:** React, TypeScript, Vitest, Electron preload `window.infinity` APIs, Story app test lane.

---

## Task 1: Extract Story Draft Assistant Runtime

**Files:**

- Create: `src/features/story/story-draft-assistant-runtime.ts`
- Create: `tests/app/story-draft-assistant-runtime.test.ts`
- Modify: `src/features/story/StoryDraftAssistantDrawer.tsx`
- Modify: `scripts/story-test-suite.mjs`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Write the failing runtime test**

Create `tests/app/story-draft-assistant-runtime.test.ts` importing `createDraftAssistantSession`, `ensureDraftAssistantSession`, `loadChatModels`, and `sendDraftPatchPipelineMessage` from `@features/story/story-draft-assistant-runtime`.

Cover:

- existing draft assistant sessions are reused;
- new sessions are created with the `storyDraftAssistant` marker and discussion prompt;
- chat-model loading filters non-chat models;
- patch pipeline creates and deletes a worker session, sends no streaming options, updates the visible assistant session with formatter prompt, and returns the formatter send result.

- [x] **Step 2: Run the RED test**

Run:

```text
npm test -- tests/app/story-draft-assistant-runtime.test.ts
```

Expected: fail because `@features/story/story-draft-assistant-runtime` does not exist yet.

- [x] **Step 3: Move runtime orchestration into the new module**

Move these functions from `StoryDraftAssistantDrawer.tsx` into `src/features/story/story-draft-assistant-runtime.ts` and export them:

- `ensureDraftAssistantSession`
- `createDraftAssistantSession`
- `resolveDraftAssistantRoute`
- `sendDraftDiscussionMessage`
- `sendDraftPatchPipelineMessage`
- `regenerateDraftDiscussionMessage`
- `regenerateDraftPatchPipelineMessage`
- `runDraftWorkerCompletion`
- `replaceAssistantMessageContent`
- `loadChatModels`

Keep existing prompt/runtime helpers in `story-draft-assistant-drawer-model.ts`.

- [x] **Step 4: Rewire the drawer imports**

Update `StoryDraftAssistantDrawer.tsx` to import the runtime functions from `story-draft-assistant-runtime.ts`.
Remove now-unused imports: `IpcResponse`, prompt builders, runtime constants, worker kind and runtime settings type.

- [x] **Step 5: Register and run tests**

Add `tests/app/story-draft-assistant-runtime.test.ts` to `storyTestSuites.app` in `scripts/story-test-suite.mjs`.

Run:

```text
npm test -- tests/app/story-draft-assistant-runtime.test.ts
npm run test:story:ui
npm run test:story
npm run audit:story-files
npm run typecheck
npm run lint
npm run build
git diff --check
```

- [x] **Step 6: Document and commit**

Update the Story hotspot docs and foundation plan with the new runtime split and current line counts, write/update the KB ownership note, then commit:

```text
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-draft-assistant-runtime-split-plan.md scripts/story-test-suite.mjs src/features/story/StoryDraftAssistantDrawer.tsx src/features/story/story-draft-assistant-runtime.ts tests/app/story-draft-assistant-runtime.test.ts
git commit -m "Extract Story draft assistant runtime"
```
