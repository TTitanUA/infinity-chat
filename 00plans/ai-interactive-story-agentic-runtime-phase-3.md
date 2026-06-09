# Agentic Story Runtime Phase 3 Implementation Plan

Status: completed implementation record.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make actor controller assignment explicit in the scene editor and teach the scene assistant to propose the same assignment without exposing internal ids.

**Architecture:** Phase 2 already persists `sceneSetup.actors` by deriving them from participants, player role, and legacy NPC-agent fields. Phase 3 keeps the persistence schema unchanged: UI controls and assistant patches still write `StoryScenePreparationDraft`, and `buildStoryScenePreparationPayload()` remains the only place that materializes `actors`.

**Tech Stack:** TypeScript, React, CSS Modules, Vitest, React Testing Library.

---

## Files

- Modify: `src/features/story/StorySceneScreen.tsx`
  - Add explicit participant controller controls.
  - Start scenes by enabling character agents for all `ai-personal` actors.
- Modify: `src/features/story/StoryCharacterScreen.module.css`
  - Add compact actor controller row styles consistent with existing scene editor surfaces.
- Modify: `src/features/story/story-scene-assistant-tools.ts`
  - Parse actor-controller patch aliases from AI tool calls.
- Modify: `src/features/story/story-scene-proposals.ts`
  - Map actor-controller proposals into existing form fields.
- Modify: `src/features/story/story-scene-assistant-prompt.ts`
  - Document `actorControllers` as the preferred scene tool shape.
- Modify: `tests/app/story-scene-preparation-screen.test.tsx`
  - Add RED/GREEN coverage for UI controller assignment, actor-aware agent enabling, parser/proposal/apply behavior, and prompt text.

## Task 1: Scene Editor Controller UI

**Files:**

- Modify: `src/features/story/StorySceneScreen.tsx`
- Modify: `src/features/story/StoryCharacterScreen.module.css`
- Test: `tests/app/story-scene-preparation-screen.test.tsx`

- [x] **Step 1: Write failing UI tests**

Add tests near the existing `StoryScenePreparationScreen` / `StorySceneScreen` block:

```ts
it('shows explicit actor controller controls and saves player assignment from them', async () => {
  mockBridge({
    characterEntities: [
      storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
      storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
    ],
    loadedSession: session({
      settings: { story: { sessionKind: 'scene', phase: 'draft', preparationRequired: true } },
    }),
  });

  renderStoryScene();

  fireEvent.click(await screen.findByLabelText('Участник Игрок (CH_PLAYER_1)'));
  fireEvent.click(screen.getByLabelText('Участник Мила (CH_MILA_1)'));
  fireEvent.click(screen.getByLabelText('Игрок управляет Мила (CH_MILA_1)'));
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить сцену' }));

  await waitFor(() => {
    expect(window.infinity.storyScenes.updatePreparation).toHaveBeenCalledWith({
      sessionId: 'session-1',
      preparation: expect.objectContaining({
        participants: ['player', 'mila'],
        actors: [
          { controller: 'ai-personal', entityId: 'player', instructions: '', roleLabel: '' },
          {
            controller: 'player',
            entityId: 'mila',
            instructions: 'Игрок действует через выбранного персонажа сцены.',
            roleLabel: 'Мила',
          },
        ],
        playerRoleEntityId: 'mila',
        playerRoleMode: 'character',
      }),
    });
  });
});
```

Add a second test proving start uses `actors` to enable AI-personal agents:

```ts
it('starts a scene after enabling agents for ai-personal actors from controller assignments', async () => {
  mockBridge({
    characterEntities: [
      storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
      storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
    ],
    characterAgents: [
      characterAgent({
        id: null,
        entityId: 'player',
        refSlug: 'CH_PLAYER_1',
        characterName: 'Игрок',
        displayName: 'Игрок',
        enabled: false,
      }),
      characterAgent({
        id: null,
        entityId: 'mila',
        refSlug: 'CH_MILA_1',
        characterName: 'Мила',
        displayName: 'Мила',
        enabled: false,
      }),
    ],
  });

  renderStoryScene();
  // select both participants, set Мила as player, fill required fields, start.
  // Expect updatePreparation actors has player=Мила and ai-personal=Игрок.
  // Expect storyCharacterAgents.update called for Игрок but not for player-controlled Мила.
});
```

- [x] **Step 2: Verify RED**

Run:

```bash
npm test -- tests/app/story-scene-preparation-screen.test.tsx -t "actor controller"
```

Expected: fail because controller controls do not exist and start still enables only legacy `npcAgents`.

- [x] **Step 3: Implement minimal controller controls**

In `StorySceneScreen.tsx`:

- Add a helper that reads selected participant entities from `form.participantsText`.
- Add `updateActorController(character, controller)`:
  - `player` sets:
    - `playerRoleMode: 'character'`
    - `playerRoleEntityId: character.id`
    - `playerRoleLabel: character.label`
    - `playerRoleInstructions: 'Игрок действует через выбранного персонажа сцены.'`
  - `ai-personal` clears `playerRoleEntityId` only when that character is currently the player role:
    - `playerRoleMode: 'observer'`
    - `playerRoleEntityId: null`
    - `playerRoleLabel: 'Наблюдатель'`
    - default observer instructions.
- Render a compact row for each selected participant:
  - radio `aria-label="Игрок управляет ${formatStoryEntityRef(character)}"`
  - radio `aria-label="AI управляет ${formatStoryEntityRef(character)}"`

- [x] **Step 4: Start scenes with actor-aware agent enabling**

In `handleStartScene`, compute the preparation once and pass all `ai-personal` actor entity ids plus enabled legacy npc agents to `ensureSelectedCharacterAgentsEnabled`.

- [x] **Step 5: Run task tests**

Run:

```bash
npm test -- tests/app/story-scene-preparation-screen.test.tsx -t "actor controller|starts a scene"
```

Expected: PASS.

## Task 2: Assistant Actor Controller Aliases

**Files:**

- Modify: `src/features/story/story-scene-assistant-tools.ts`
- Modify: `src/features/story/story-scene-proposals.ts`
- Modify: `src/features/story/story-scene-assistant-prompt.ts`
- Test: `tests/app/story-scene-preparation-screen.test.tsx`

- [x] **Step 1: Write failing assistant tests**

Add parser/proposal tests near the existing `story scene assistant tools` describe:

```ts
it('parses actorControllers from scene patch tool calls', () => {
  expect(
    parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Контроллеры сцены',
        actorControllers: [
          { refSlug: 'CH_MAKSIM_1', controller: 'player' },
          { refSlug: 'CH_ALINA_1', controller: 'ai-personal' },
        ],
      }),
    )?.patch,
  ).toMatchObject({
    actorControllers: [
      { refSlug: 'CH_MAKSIM_1', controller: 'player' },
      { refSlug: 'CH_ALINA_1', controller: 'ai-personal' },
    ],
  });
});
```

Add proposal/apply test:

```ts
it('applies actorControllers proposals through participant and player role fields', () => {
  const toolCall = parseSceneProfilePatchToolCall(/* actorControllers JSON */)!;
  const proposal = createSceneProfileProposal(toolCall, form, characters);
  const nextForm = proposal!.changes.reduce(applySceneProposalChange, form);

  expect(nextForm.participantsText).toBe('CH_MAKSIM_1\nCH_ALINA_1');
  expect(nextForm.playerRoleMode).toBe('character');
  expect(nextForm.playerRoleEntityId).toBe('maksim');
  expect(nextForm.playerRoleLabel).toBe('Максим');
  expect(nextForm.playerRoleInstructions).toBe('Игрок действует через выбранного персонажа сцены.');
});
```

Add prompt test:

```ts
expect(prompt).toContain('actorControllers');
expect(prompt).toContain('controller');
expect(prompt).not.toContain('UUID');
```

- [x] **Step 2: Verify RED**

Run:

```bash
npm test -- tests/app/story-scene-preparation-screen.test.tsx -t "actorControllers|Scene assistant"
```

Expected: fail because the tool parser/prompt do not know `actorControllers`.

- [x] **Step 3: Implement parser alias**

Add to `SceneProfilePatchToolCall['patch']`:

```ts
readonly actorControllers?: readonly {
  readonly controller: 'ai-personal' | 'player';
  readonly refSlug: string;
}[];
```

Parse only valid records:

- `refSlug` must be non-empty string.
- `controller` must be `player` or `ai-personal`.
- Deduplicate by refSlug, last valid controller wins or first wins; choose first wins for stability.

- [x] **Step 4: Map aliases in proposals**

In `createSceneProfileProposal`:

- If `patch.actorControllers` exists:
  - create/update `participantsText` from every controller refSlug.
  - find the first `controller: 'player'`.
  - create/update `playerRoleMode` to `character` if a player ref exists, otherwise `observer`.
  - create/update `playerRoleEntityId` from the player ref.
  - create/update `playerRoleLabel` from the resolved player entity label.
  - create/update `playerRoleInstructions` to the standard selected-character instruction when player ref exists.
- Do not require `npcAgentRefSlugs`; AI-personal actor configs are enabled from `actors` during start.
- Unknown refSlug should keep current value and surface `Неизвестная ссылка на сущность истории.` through the affected proposal change.

- [x] **Step 5: Update prompt**

Make `actorControllers` the preferred tool field for controller assignment and leave legacy `participantRefSlugs`, `npcAgentRefSlugs`, `playerRoleRefSlug` as supported compatibility fields. Emphasize refSlug-only input.

- [x] **Step 6: Run task tests**

Run:

```bash
npm test -- tests/app/story-scene-preparation-screen.test.tsx -t "actorControllers|Scene assistant"
```

Expected: PASS.

## Task 3: Verification, Review, and Commits

**Files:**

- Update: `00plans/ai-interactive-story-agentic-runtime-phase-3.md`

- [x] **Step 1: Run targeted tests**

Run:

```bash
npm test -- tests/app/story-scene-preparation-screen.test.tsx tests/shared/ipc-contracts.test.ts
```

- [x] **Step 2: Run project gates**

Run:

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```

- [x] **Step 3: Run formatting and whitespace checks**

Run:

```bash
npm exec -- prettier --check src/features/story/StorySceneScreen.tsx src/features/story/StoryCharacterScreen.module.css src/features/story/story-scene-assistant-tools.ts src/features/story/story-scene-proposals.ts src/features/story/story-scene-assistant-prompt.ts tests/app/story-scene-preparation-screen.test.tsx 00plans/ai-interactive-story-agentic-runtime-phase-3.md --ignore-unknown
git diff --check
```

- [x] **Step 4: Request subagent review**

Dispatch a reviewer subagent over the full diff. Fix Critical and Important findings before committing.

- [x] **Step 5: Commit**

Commit docs/plan separately from implementation if both changed.
