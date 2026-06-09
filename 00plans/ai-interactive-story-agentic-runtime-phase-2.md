# Agentic Story Runtime Phase 2 Implementation Plan

Status: completed implementation record.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make prepared scenes persist `sceneSetup.actors` from the scene preparation flow and verify replacement branches rerun the agentic runtime stages.

**Architecture:** Phase 1 already gates the new runtime on non-empty `sceneSetup.actors`. This phase keeps legacy `participants` and `npcAgents` as compatibility fields, then derives `actors` deterministically from the same scene preparation draft: the selected player character becomes `controller: 'player'`, selected NPC agents become `controller: 'ai-personal'`, and all other participants default to `controller: 'ai-personal'` so every character in the scene has an owner.

**Tech Stack:** TypeScript, React, Electron IPC contracts, Vitest, React Testing Library.

---

## Files

- Modify: `src/features/projects/story-scene-preparation-model.ts`
  - Build `actors` inside `buildStoryScenePreparationPayload`.
  - Derive draft text from `actors` only as a fallback when legacy fields are absent.
- Modify: `src/features/projects/StoryScenePreparationScreen.tsx`
  - Keep selected character agents enabled using `preparation.actors` or `preparation.npcAgents`.
  - Preserve existing UI while it writes the new actor contract.
- Modify: `tests/app/story-scene-preparation-screen.test.tsx`
  - Add RED tests for payload actor derivation and UI persistence.
- Modify: `tests/main/services/story-runtime-service.test.ts`
  - Add RED regression proving rollback/regenerate replacement branches rerun planner, personal agents, composer, and writer with fresh agentic metadata.
- Update: `00plans/ai-interactive-story-agentic-runtime-phase-2.md`
  - Check off steps as they complete.

## Task 1: Scene Preparation Writes Actors

**Files:**

- Modify: `src/features/projects/story-scene-preparation-model.ts`
- Modify: `src/features/projects/StoryScenePreparationScreen.tsx`
- Test: `tests/app/story-scene-preparation-screen.test.tsx`

- [x] **Step 1: Write failing model tests**

Add a test near `parses comma and newline separated lists and builds an update payload`:

```ts
it('builds agentic actors while preserving legacy participants and npc agents', () => {
  const payload = buildStoryScenePreparationPayload(
    {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      participantsText: 'CH_PLAYER_1, CH_MILA_1, CH_COOK_1',
      npcAgentsText: 'CH_MILA_1',
      openingSituation: 'Чайник свистит.',
      playerRoleEntityId: 'CH_PLAYER_1',
      playerRoleLabel: 'Игрок',
      playerRoleMode: 'character',
    },
    [
      storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
      storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      storyEntity({ id: 'npc-cook', label: 'Повар', refSlug: 'CH_COOK_1' }),
    ],
  );

  expect(payload.participants).toEqual(['player', 'mila', 'npc-cook']);
  expect(payload.npcAgents).toEqual([{ entityId: 'mila', enabled: true, agentMode: 'manual' }]);
  expect(payload.actors).toEqual([
    { controller: 'player', entityId: 'player', instructions: '', roleLabel: 'Игрок' },
    { controller: 'ai-personal', entityId: 'mila', instructions: '', roleLabel: '' },
    { controller: 'ai-personal', entityId: 'npc-cook', instructions: '', roleLabel: '' },
  ]);
});
```

- [x] **Step 2: Run the model test and verify RED**

Run:

```bash
npm test -- tests/app/story-scene-preparation-screen.test.tsx
```

Expected: FAIL because `payload.actors` is missing or empty.

- [x] **Step 3: Implement actor derivation**

In `buildStoryScenePreparationPayload`:

```ts
const participants = resolveStorySceneReferenceList(draft.participantsText, referenceIndex);
const npcAgentIds = resolveStorySceneReferenceList(draft.npcAgentsText, referenceIndex);
const playerRoleEntityId = resolveStoryScenePlayerRoleValue(
  draft.playerRoleEntityId,
  entityReferences,
  referenceIndex,
);
const actors = buildStorySceneActors({
  participants,
  npcAgentIds,
  playerRoleEntityId,
  playerRoleLabel,
  playerRoleMode,
});
```

Add a helper that returns unique actors in participant order:

```ts
function buildStorySceneActors(input: {
  readonly participants: readonly string[];
  readonly npcAgentIds: readonly string[];
  readonly playerRoleEntityId: string | null;
  readonly playerRoleLabel: string;
  readonly playerRoleMode: StoryScenePreparationDraft['playerRoleMode'];
}): PreparationPayload['actors'] {
  const npcAgentIds = new Set(input.npcAgentIds);
  const actors: NonNullable<PreparationPayload['actors']> = [];

  for (const entityId of input.participants) {
    const isPlayer = input.playerRoleMode === 'character' && input.playerRoleEntityId === entityId;

    actors.push({
      controller: isPlayer ? 'player' : 'ai-personal',
      entityId,
      instructions: '',
      roleLabel: isPlayer ? input.playerRoleLabel : '',
    });
    npcAgentIds.delete(entityId);
  }

  for (const entityId of npcAgentIds) {
    actors.push({ controller: 'ai-personal', entityId, instructions: '', roleLabel: '' });
  }

  return actors;
}
```

- [x] **Step 4: Add persisted actors fallback test**

Add a model test proving old text fields can be derived from `actors` if legacy fields are empty:

```ts
it('derives legacy draft lists from persisted actors when old fields are absent', () => {
  const draft = deriveStoryScenePreparationDraft(
    session({
      settings: {
        story: {
          sessionKind: 'scene',
          phase: 'draft',
          preparationRequired: true,
          sceneSetup: {
            confirmed: false,
            confirmedAt: null,
            location: 'Кухня',
            participants: [],
            actors: [
              { entityId: 'player', controller: 'player', roleLabel: 'Игрок', instructions: '' },
              { entityId: 'mila', controller: 'ai-personal', roleLabel: '', instructions: '' },
            ],
            npcAgents: [],
            openingSituation: 'Чайник свистит.',
            possibleDevelopments: [],
            playerRoleEntityId: 'player',
            playerRoleLabel: 'Игрок',
            playerRoleMode: 'character',
            playerRoleInstructions: 'Игрок действует через персонажа.',
            softLengthTarget: { unit: 'turns', value: null, note: '' },
            references: { fileIds: [], memoryItemIds: [], storyEntityIds: [], storyEventIds: [] },
          },
        },
      },
    }),
    [
      storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
      storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
    ],
  );

  expect(draft.participantsText).toBe('CH_PLAYER_1\nCH_MILA_1');
  expect(draft.npcAgentsText).toBe('CH_MILA_1');
});
```

- [x] **Step 5: Add UI persistence test**

Update `starts a scene after selecting an internal player character id` or add a nearby test to assert:

```ts
actors: [
  { controller: 'ai-personal', entityId: 'player', instructions: '', roleLabel: '' },
  { controller: 'player', entityId: 'mila', instructions: '', roleLabel: 'Мила' },
];
```

This reflects the existing UI case where the player controls `mila` and `player` remains a scene participant controlled by AI unless explicitly chosen as player role.

- [x] **Step 6: Run task tests and verify GREEN**

Run:

```bash
npm test -- tests/app/story-scene-preparation-screen.test.tsx
```

Expected: PASS.

## Task 2: Agentic Replacement Branch Regression

**Files:**

- Modify: `tests/main/services/story-runtime-service.test.ts`
- Modify production runtime only if the RED test exposes stale metadata or skipped stages.

- [x] **Step 1: Write failing replacement test**

Add a test after `runs agentic actor scenes through planner agents composer and final writer`:

```ts
it('reruns agentic stages when rollback and regenerate replace a narrator branch', async () => {
  // Use a ready scene with actors:
  // player actor = currentDefaultParticipantId
  // ai-personal actor = new Mila story entity with enabled character agent config.
  // Mock provider returns JSON for planner, character agent, composer, mechanics,
  // and distinct prose for each writer call.
  // First sendTurn => writer "Ответ 1"
  // rollbackToMessage => writer "Ответ 2" and metadata agentic.planner.planId "rollback-plan"
  // regenerateAssistantMessage => writer "Ответ 3" and metadata agentic.planner.planId "regen-plan"
  // Assert provider call stage sequence includes planner/agent/composer/writer for each branch.
}
```

The test must prove:

- replacement assistant content is fresh;
- replacement assistant metadata contains fresh `story.agentic.planner`, `story.agentic.personalAgents`, `story.agentic.composer`, and `story.agentic.writer`;
- replaced metadata does not contain stale plan/composer ids from the previous branch;
- regenerate instructions are not persisted into final messages.

- [x] **Step 2: Run the replacement test and verify RED**

Run:

```bash
npm test -- tests/main/services/story-runtime-service.test.ts -t "reruns agentic stages"
```

Expected: FAIL if replacement branches skip an agentic stage or do not store fresh metadata. If it already passes, keep the regression and record that runtime code needed no change.

- [x] **Step 3: Fix runtime only if needed**

If RED fails, inspect `createNarratorResponse` call sites for `rollbackToMessage` and `regenerateAssistantMessage`. The fix should route replacement branches through the same agentic setup as `sendTurn`, using the replacement user message and replacement assistant id.

- [x] **Step 4: Run task test and verify GREEN**

Run:

```bash
npm test -- tests/main/services/story-runtime-service.test.ts -t "reruns agentic stages"
```

Expected: PASS.

## Task 3: Verification, Review, and Commits

**Files:**

- Update: `00plans/ai-interactive-story-agentic-runtime-phase-2.md`
- Possibly update: `00plans/ai-interactive-story-agentic-runtime-phase-1.md` follow-up checkbox if the rollback/regenerate assertion is now covered.

- [x] **Step 1: Run targeted tests**

Run:

```bash
npm test -- tests/app/story-scene-preparation-screen.test.tsx tests/main/services/story-runtime-service.test.ts tests/shared/ipc-contracts.test.ts
```

- [x] **Step 2: Run project gates**

Run:

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```

If full `npm run test` times out, rerun with a longer timeout before treating the gate as failed.

- [x] **Step 3: Run formatting and whitespace checks**

Run:

```bash
npm exec -- prettier --check src/features/projects/story-scene-preparation-model.ts src/features/projects/StoryScenePreparationScreen.tsx tests/app/story-scene-preparation-screen.test.tsx tests/main/services/story-runtime-service.test.ts 00plans/ai-interactive-story-agentic-runtime-phase-2.md --ignore-unknown
git diff --check
```

- [x] **Step 4: Request subagent review**

Dispatch a reviewer subagent with the diff and plan requirements. Fix Critical and Important issues before committing.

- [x] **Step 5: Commit**

Commit the plan and implementation in a small number of commits with messages that identify the runtime slice.
