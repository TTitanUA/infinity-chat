# Story Codex Context Clarity Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Make Story Codex rows and edit forms explain whether they enter narrator Story canon context without
changing backend canon retrieval or persistence rules.

**Architecture:** Extend the existing window-free Codex drawer model with context-presence descriptors for
entities, events and relations, then render those descriptors in `StoryCodexDrawer.tsx` and human-readable
form option copy in `story-codex-drawer-dialogs.tsx`. Keep `StoryCodexDrawer.tsx` as the React Query/IPC
container, keep the model React-free/window-free, and do not touch `src/main/story/story-canon-context.ts`.

**Tech Stack:** React, CSS Modules, shared Badge/StatusChip/IconButton primitives, TypeScript, Vitest, React
Testing Library.

---

## Task 1: Codex Context Status Model

**Files:**

- Modify: `src/features/story/story-codex-drawer-model.ts`
- Modify: `tests/app/story-codex-drawer-model.test.ts`

- [x] **Step 1: Write RED model tests**

Add focused tests for these future helpers:

- `describeStoryCodexEntityContext(entity)`;
- `describeStoryCodexEventContext(event, currentSessionId)`;
- `describeStoryCodexRelationContext(relation, entitiesById)`;
- `getStoryCodexVisibilityOptionLabel(visibility)`;
- `getStoryCodexEventStatusOptionLabel(status)`.

Expected behavior:

- active `assistant-visible` and `user-visible` entities are included in Story canon context;
- private or archived entities are excluded;
- canon project events and canon current-scene events are included;
- draft, alternate, archived, and other-scene events are excluded from the current narrator context;
- active non-private relations are included only when both endpoints are included entities;
- raw option values are still saved, but labels explain effect, for example
  `assistant-visible - narrator sees this`, `private - hidden from narrator`, `canon - enters Story canon`.

Run:

```text
npm test -- tests/app/story-codex-drawer-model.test.ts
```

Expected: FAIL because the helpers do not exist yet.

- [x] **Step 2: Implement the pure helpers**

Add exported descriptor types and helpers to `story-codex-drawer-model.ts`. The descriptors should contain:

- `label`: short Russian UI label;
- `description`: one-sentence Russian explanation;
- `tone`: `success`, `warning`, or `muted`.

The module must remain React-free, window-free, electron-free and node-free.

- [x] **Step 3: Run GREEN model tests**

Run:

```text
npm test -- tests/app/story-codex-drawer-model.test.ts
```

Expected: PASS.

## Task 2: Codex Drawer Context Badges

**Files:**

- Modify: `src/features/story/StoryCodexDrawer.tsx`
- Modify: `src/features/story/StoryCodexDrawer.module.css`
- Create: `src/features/story/story-codex-drawer-lists.tsx`
- Create: `tests/app/story-codex-drawer-context.test.tsx`

- [x] **Step 1: Write RED drawer UI tests**

Create a focused render test for `StoryCodexDrawer` with a mocked `window.infinity` bridge. Render characters,
events and relations that cover included and excluded context states. Assert that:

- included characters show `В контексте нарратора`;
- private characters show `Не входит в контекст`;
- canon current-scene events show `В контексте сцены`;
- draft events show `Черновик`;
- relations with a private endpoint show `Не входит в контекст`;
- opening/editing behavior is not required for this test.

Run:

```text
npm test -- tests/app/story-codex-drawer-context.test.tsx
```

Expected: FAIL because the drawer does not render the new context badges yet.

- [x] **Step 2: Render model descriptors in list rows**

Use the model helpers through the drawer list presentation module:

- character rows show visibility and context descriptor;
- event rows show event status descriptor and current-session/project scope where relevant;
- relation rows show relation context descriptor based on endpoint visibility/status.

Keep `StoryCodexDrawer.tsx` as the state/IPC container, and keep row actions, archive/edit/agent enable
behavior, and existing IPC contracts unchanged. Relation rows may load the existing all-entities list without
`kindId` so non-character endpoints use the same inclusion rules as backend canon context.

- [x] **Step 3: Run GREEN drawer UI tests**

Run:

```text
npm test -- tests/app/story-codex-drawer-context.test.tsx tests/app/story-codex-drawer-model.test.ts
```

Expected: PASS.

## Task 3: Dialog Option Copy

**Files:**

- Modify: `src/features/story/story-codex-drawer-dialogs.tsx`
- Modify: `tests/app/story-codex-drawer-dialogs.test.tsx`

- [x] **Step 1: Write RED dialog option tests**

Extend existing dialog tests so visibility/status selects render human-readable option labels that explain
context effects, while emitted `onChange` values remain raw contract values:

- selecting `private` still emits `{ visibility: 'private' }`;
- selecting `alternate` still emits `{ status: 'alternate' }`;
- the visible option text contains narrator/canon context hints.

Run:

```text
npm test -- tests/app/story-codex-drawer-dialogs.test.tsx
```

Expected: FAIL because option text is still raw enum values.

- [x] **Step 2: Use model option labels in dialogs**

Import `getStoryCodexVisibilityOptionLabel` and `getStoryCodexEventStatusOptionLabel` from the model and use
them for `<option>` text only. Do not change `<option value>`.

- [x] **Step 3: Run GREEN dialog tests**

Run:

```text
npm test -- tests/app/story-codex-drawer-dialogs.test.tsx
```

Expected: PASS.

## Task 4: Verification, Docs, And KB

**Files:**

- Modify: `00plans/ai-interactive-story-rework-plan.md`
- Modify: `00plans/ai-interactive-story-rework-completed-slices.md`
- Modify: `00wiki/ai-interactive-story.md`

- [x] **Step 1: Verify the Story UI lane**

Run:

```text
npm run test:story:ui
```

Expected: PASS.

- [x] **Step 2: Update user-facing documentation**

Update `00wiki/ai-interactive-story.md` to mention that Codex rows now show narrator-context inclusion and that
private/archived/draft/other-scene rows remain inspectable without entering current narrator context.

- [x] **Step 3: Record implementation history**

Append a concise completed-slice note to `00plans/ai-interactive-story-rework-completed-slices.md`, then
update `00plans/ai-interactive-story-rework-plan.md` Next Action so this Stage H slice is no longer active.

- [x] **Step 4: Run final gates**

Run:

```text
npm exec -- prettier --check 00plans/story-codex-context-clarity-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/features/story/StoryCodexDrawer.tsx src/features/story/StoryCodexDrawer.module.css src/features/story/story-codex-drawer-lists.tsx src/features/story/story-codex-drawer-model.ts src/features/story/story-codex-drawer-dialogs.tsx tests/app/story-codex-drawer-model.test.ts tests/app/story-codex-drawer-dialogs.test.tsx tests/app/story-codex-drawer-context.test.tsx --ignore-unknown
git diff --check
npm run audit:story-files
npm run typecheck
npm run lint
npm run test:story
npm run build
```

Expected: all commands PASS and `npm run audit:story-files` reports only `ok`.

- [x] **Step 5: Save KB ownership note**

Use `kb_remember` with `project_id="infinity-chat"` to record that `story-codex-drawer-model.ts` owns Codex
context-presence labels and option copy, while `StoryCodexDrawer.tsx` owns renderer list placement and
`story-codex-drawer-dialogs.tsx` owns form option rendering.
