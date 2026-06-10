# Story Character Agent Clarity Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Make Story scene preparation distinguish character participation, scene controller choice and
character-agent availability without changing runtime behavior or exposing private agent context.

**Architecture:** Start with a renderer-only clarity slice. The current preparation payload already treats
each participant as an `ai-personal` actor unless the player controls that character; the `npcAgentsText`
field remains the compatible backing field for additional AI character selection. Add a window-free descriptor
model for those states, render it in the existing scene preparation content, and keep `StorySceneScreen.tsx` as
the state/IPC container. Do not change preload, services, runtime prompts, character-agent persistence or debug
metadata in this slice.

**Tech Stack:** React, CSS Modules, shared Button/StatusChip primitives, TypeScript, Vitest, React Testing
Library.

---

## Task 1: Scene Character Agent Status Model

**Files:**

- Create: `src/features/story/story-scene-agent-clarity-model.ts`
- Create: `tests/app/story-scene-agent-clarity-model.test.ts`

- [x] **Step 1: Write RED model tests**

Add focused tests for a future `buildStorySceneAgentClarityRows` helper. Cover these states:

- participant controlled by the player: participates, not selected for an AI personal pass;
- participant controlled by AI with an enabled agent: participates and will run as an AI character;
- participant controlled by AI with a disabled draft agent (`id === null`): participates and will be enabled
  when the scene starts through the existing action helper;
- participant controlled by AI with a disabled saved agent (`id !== null`): participates, selected for AI
  control, but not auto-enabled by the existing action helper;
- character checked only in the additional NPC-agent list: not a participant, but added as an extra AI
  character for the scene;
- character not selected anywhere: available only.

Run:

```text
npm test -- tests/app/story-scene-agent-clarity-model.test.ts
```

Expected: FAIL because the model does not exist yet.

- [x] **Step 2: Implement the pure descriptor model**

Create a React-free, window-free helper that accepts characters, character-agent rows, `participantsText`,
`npcAgentsText`, `playerRoleMode` and `playerRoleEntityId`.

Descriptor rows should include:

- the character entity;
- `isParticipant`;
- `selectedForScene`;
- controller label/description;
- agent availability label/description;
- a tone suitable for `StatusChip` (`success`, `warning`, or `muted`).

Do not include `privateNotes`, raw prompts, provider payloads or hidden debug fields in the descriptor type.

- [x] **Step 3: Run GREEN model tests**

Run:

```text
npm test -- tests/app/story-scene-agent-clarity-model.test.ts
```

Expected: PASS.

## Task 2: Actor Controller Status UI

**Files:**

- Modify: `src/features/story/StorySceneScreen.tsx`
- Modify: `src/features/story/story-scene-screen-content.tsx`
- Modify: `src/features/story/story-scene-screen-ui.tsx`
- Modify: `src/features/story/StoryCharacterScreen.module.css`
- Modify: `tests/app/story-scene-screen-ui.test.tsx`
- Modify: `tests/app/story-scene-screen-content.test.tsx`

- [x] **Step 1: Write RED UI tests**

Extend focused renderer tests so actor controller rows show the new status text while preserving the existing
AI/player radio behavior. Assert that:

- an AI-controlled participant with an enabled agent shows that the AI character will participate;
- a player-controlled participant shows that the player controls the character and no AI pass is selected;
- a disabled draft agent shows that it will be enabled on scene start;
- a disabled saved agent is called out as not auto-enabled;
- changing a radio still calls the existing `onActorControllerChange` callback.

Run:

```text
npm test -- tests/app/story-scene-screen-ui.test.tsx tests/app/story-scene-screen-content.test.tsx
```

Expected: FAIL until the status descriptors are rendered.

- [x] **Step 2: Wire descriptors into scene content**

Pass the existing `agents` state from `StorySceneScreen.tsx` into `StorySceneScreenContent`, derive descriptor
rows in content, and pass the relevant participant rows into `ActorControllerControls`.

Keep the container boundary intact:

- `StorySceneScreen.tsx` owns loading, state, effects and typed `window.infinity` calls;
- `story-scene-screen-content.tsx` composes form sections;
- `story-scene-screen-ui.tsx` renders presentational controls;
- the new descriptor model remains pure and window-free.

- [x] **Step 3: Render compact readable statuses**

Add a small status line or chip group to each actor-controller row. The copy should explain what will happen
when the scene starts without turning the form into a long tutorial.

Do not change `handleStartScene`, `buildStoryScenePreparationPayload` or
`enableMissingSelectedCharacterAgents` in this task.

- [x] **Step 4: Run GREEN UI tests**

Run:

```text
npm test -- tests/app/story-scene-screen-ui.test.tsx tests/app/story-scene-screen-content.test.tsx tests/app/story-scene-agent-clarity-model.test.ts
```

Expected: PASS.

## Task 3: Additional AI Character Checklist Copy

**Files:**

- Modify: `src/features/story/story-scene-screen-content.tsx`
- Modify: `src/features/story/story-scene-screen-ui.tsx`
- Modify: `src/features/story/StoryCharacterScreen.module.css`
- Modify: `tests/app/story-scene-screen-content.test.tsx`

- [x] **Step 1: Write RED copy tests**

Add coverage proving the old `AI-агенты NPC` section no longer reads as the primary participant/agent toggle.
Expected user-facing copy:

- section label: `Дополнительные AI-персонажи`;
- helper text explains that participants controlled by AI already run as scene AI characters;
- helper text says the list adds characters to the scene AI cast without implying a persistence shape change;
- the checklist still remains reversible and keeps the same callback behavior.

Run:

```text
npm test -- tests/app/story-scene-screen-content.test.tsx
```

Expected: FAIL until the copy is updated.

- [x] **Step 2: Update copy without changing saved data shape**

Rename the visible section and `aria-label`, add concise helper text, and keep `form.npcAgentsText` as the
backing field. Do not filter the checklist in this first slice; preserving the existing selection behavior is
safer than changing payload semantics while the UI is being clarified.

- [x] **Step 3: Run GREEN copy tests**

Run:

```text
npm test -- tests/app/story-scene-screen-content.test.tsx
```

Expected: PASS.

## Task 4: Verification, Docs, And KB

**Files:**

- Modify: `00plans/ai-interactive-story-rework-plan.md`
- Modify: `00plans/ai-interactive-story-rework-completed-slices.md`
- Modify: `00wiki/ai-interactive-story.md`

- [x] **Step 1: Verify the focused UI lane**

Run:

```text
npm run test:story:ui
```

Expected: PASS.

- [x] **Step 2: Update user-facing documentation**

Update `00wiki/ai-interactive-story.md` so the scene preparation section describes the three distinct ideas:
participants, player/AI controllers and additional AI characters.

- [x] **Step 3: Record implementation history**

Append a concise Stage I completed-slice note to `00plans/ai-interactive-story-rework-completed-slices.md`,
then update `00plans/ai-interactive-story-rework-plan.md` Next Action so this slice is no longer active.

- [x] **Step 4: Run final gates**

Run:

```text
npm exec -- prettier --check 00plans/story-character-agent-clarity-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/features/story/StorySceneScreen.tsx src/features/story/story-scene-screen-content.tsx src/features/story/story-scene-screen-ui.tsx src/features/story/story-scene-agent-clarity-model.ts src/features/story/StoryCharacterScreen.module.css tests/app/story-scene-agent-clarity-model.test.ts tests/app/story-scene-screen-ui.test.tsx tests/app/story-scene-screen-content.test.tsx --ignore-unknown
git diff --check
npm run audit:story-files
npm run typecheck
npm run lint
npm run test:story
npm run build
```

Expected: all commands PASS and `npm run audit:story-files` reports only `ok`.

- [x] **Step 5: Save KB ownership note**

Use `kb_remember` with `project_id="infinity-chat"` to record that
`story-scene-agent-clarity-model.ts` owns scene agent/controller status descriptors, while
`StorySceneScreen.tsx` remains the IPC/state container and `story-scene-screen-content.tsx` /
`story-scene-screen-ui.tsx` own renderer placement.

## Subagent Split

- Worker A: implement Task 1 model and focused model tests.
- Worker B: implement Task 2/3 UI tests and presentational rendering after the model API lands.
- Main agent: coordinate integration, keep `StorySceneScreen.tsx` below the warning threshold, update docs/KB,
  run final gates and perform the final review pass.
