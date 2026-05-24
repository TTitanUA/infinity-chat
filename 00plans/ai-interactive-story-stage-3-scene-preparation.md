# AI Interactive Story - Stage 3 Scene Preparation

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a controlled scene preparation flow for `interactive-story` sessions before story runtime starts.

**Architecture:** Keep chat session APIs unchanged. Add story-specific `storyScenes:*` IPC/service methods that persist scene preparation under `sessions.settings_json.story`, then render a dedicated preparation screen for story session routes. Use JSON session settings for Stage 3; no DB migration is required yet.

**Tech Stack:** Electron IPC, TypeScript, Zod, Kysely repositories, React, TanStack Query/Router, Vitest, React Testing Library.

---

## Stage Scope

Stage 3 implements preparation only, not narrator runtime. A story session can be created, edited, explicitly confirmed, and then show a play-start placeholder. No provider call is made.

Required Slice of life preparation fields:

- location;
- participants;
- opening situation.

Optional fields:

- manually selected NPC agents;
- possible development directions;
- soft length target;
- selected references to files, memory/canon placeholders, story entities/events.

Persistence shape:

```ts
{
  story: {
    phase: 'draft' | 'ready' | 'playing' | 'completed';
    preparationRequired: boolean;
    sessionKind: 'scene';
    sceneSetup?: {
      confirmed: boolean;
      confirmedAt: string | null;
      location: string;
      participants: string[];
      npcAgents: Array<{ entityId: string; enabled: boolean; agentMode: 'manual' }>;
      openingSituation: string;
      possibleDevelopments: string[];
      softLengthTarget: { unit: 'turns' | 'words'; value: number | null; note: string };
      references: {
        fileIds: string[];
        memoryItemIds: string[];
        storyEntityIds: string[];
        storyEventIds: string[];
      };
    };
  };
}
```

## Task 1: Story Scene API And Persistence

**Files:**

- Modify: `src/shared/story-settings.ts`
- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/projects/session-configuration.ts`
- Create: `src/main/services/story-scenes-service.ts`
- Modify: `src/main/services/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Test: `tests/shared/ipc-contracts.test.ts`
- Test: `tests/preload/domain-api.test.ts`
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`
- Test: `tests/main/projects/session-configuration.test.ts`
- Test: `tests/main/services/story-scenes-service.test.ts`

- [ ] **Step 1: Write failing contract tests**

Add tests proving:

- `isIpcChannel('storyScenes:create')`, `storyScenes:updatePreparation`, and `storyScenes:confirmPreparation` are true.
- `storyScenes:create` accepts `{ projectId, title }` and defaults title to `Сцена`.
- `storyScenes:updatePreparation` accepts a full preparation payload with arrays trimmed and empty participant entries dropped.
- `storyScenes:updatePreparation` rejects blank required fields for confirmed preparation.
- `storyScenes:confirmPreparation` accepts `{ sessionId }`.

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts
```

Expected RED: missing channels/schemas.

- [ ] **Step 2: Implement shared schemas**

In `src/shared/story-settings.ts`, add:

- `storyScenePhaseSchema`;
- `storyScenePreparationSchema`;
- `confirmedStoryScenePreparationSchema`;
- `storySceneSessionSettingsSchema`;
- defaults helper `createDefaultStorySceneSettings()`.

Normalize arrays with trim/dedupe where local patterns allow. Keep `confirmed=false` for drafts and use stricter validation only for confirmation/service checks.

- [ ] **Step 3: Add IPC contracts and bridge**

Add:

- `storyScenes:create`: `{ projectId, title?, preparation? } -> sessionDto`
- `storyScenes:updatePreparation`: `{ sessionId, preparation } -> sessionDto`
- `storyScenes:confirmPreparation`: `{ sessionId } -> sessionDto`

Expose bridge:

```ts
window.infinity.storyScenes.create(...)
window.infinity.storyScenes.updatePreparation(...)
window.infinity.storyScenes.confirmPreparation(...)
```

Add preload mapping tests.

- [ ] **Step 4: Add session story merge helper**

Extend `session-configuration.ts` with a story branch merge helper that preserves existing `prompts`, `model`, and unknown keys while replacing only `story`.

Add tests proving prompt/model keys survive.

- [ ] **Step 5: Implement `StoryScenesService`**

Create a focused service that:

- creates a story scene only for `interactive-story` projects;
- stores default draft settings on create;
- updates preparation only for story sessions belonging to an interactive-story project;
- confirms preparation only when required Slice of life fields are valid;
- sets `phase: 'ready'`, `preparationRequired: false`, `confirmed: true`, and `confirmedAt` on confirm;
- throws `RangeError` for missing/non-story projects or sessions.

- [ ] **Step 6: Wire service into backend IPC**

Add service to `BackendServices`, `createBackendServices`, and `register-ipc-handlers`.

Add handler registration tests and service tests.

- [ ] **Step 7: Verify Task 1**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/projects/session-configuration.test.ts tests/main/services/story-scenes-service.test.ts
```

Expected GREEN.

## Task 2: Project Hub Creates Story Scenes

**Files:**

- Modify: `src/features/projects/ProjectScreen.tsx`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/project-screen.test.tsx`

- [ ] **Step 1: Write failing ProjectScreen tests**

Add tests proving:

- chat project session creation still calls `sessions.create({ projectId, title: 'Новая сессия' })`;
- interactive-story project creation calls `storyScenes.create({ projectId, title: 'Новая сцена' })`;
- after story scene creation, route navigates to `/projects/:projectId/sessions/:sessionId`.

Run:

```powershell
npm run test -- tests/app/project-screen.test.tsx
```

Expected RED: `storyScenes` bridge missing from mock/implementation and `sessions.create` still used.

- [ ] **Step 2: Implement type-aware session creation**

In `ProjectScreen.handleCreateSession`, branch on loaded `project.type`:

- `chat`: current behavior unchanged.
- `interactive-story`: call `window.infinity.storyScenes.create`.
- `roleplay`: keep disabled/placeholder behavior by setting the existing mutation error.

Add i18n key for story default scene title.

- [ ] **Step 3: Verify Task 2**

Run:

```powershell
npm run test -- tests/app/project-screen.test.tsx
```

Expected GREEN.

## Task 3: Controlled Scene Preparation Screen

**Files:**

- Create: `src/features/projects/story-scene-preparation-model.ts`
- Create: `src/features/projects/StoryScenePreparationScreen.tsx`
- Create: `src/features/projects/StoryScenePreparationScreen.module.css`
- Modify: `src/features/projects/ProjectSessionScreen.tsx`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/project-session-runtime.test.tsx`
- Test: `tests/app/story-scene-preparation-screen.test.tsx`

- [ ] **Step 1: Write failing model/component tests**

Add tests proving:

- Slice of life validation requires location, participants, and opening situation.
- Story session route renders the scene preparation form instead of the old placeholder.
- Chat route still renders `ChatScreen` and loads messages.
- Story route does not call chat message/runtime APIs before preparation is confirmed.
- Clicking start with missing required fields shows validation.
- Filling required fields and optional fields opens a confirmation modal.
- Cancel in the modal does not persist.
- Confirm calls `storyScenes.updatePreparation`, then `storyScenes.confirmPreparation`.
- Confirmed/ready scenes render a play-start placeholder and do not initialize chat runtime.

Run:

```powershell
npm run test -- tests/app/project-session-runtime.test.tsx tests/app/story-scene-preparation-screen.test.tsx
```

Expected RED: screen/model missing.

- [ ] **Step 2: Implement model helpers**

In `story-scene-preparation-model.ts`, add helpers for:

- deriving a draft from `session.settings.story.sceneSetup`;
- validating required Slice of life fields;
- parsing newline/comma separated participants and development directions;
- building the preparation payload for `storyScenes.updatePreparation`.

- [ ] **Step 3: Implement screen**

Build a dedicated screen using shared primitives:

- top back button;
- heading `Подготовка сцены`;
- fields for location, participants, NPC agents, opening situation, possible developments, soft length target, selected file references;
- file references use `files.listProjectFiles({ projectId })` and simple checkboxes;
- submit opens confirmation modal;
- confirm persists update, confirms scene, and refreshes local query state;
- ready scene shows `Сцена готова` play-start placeholder.

- [ ] **Step 4: Integrate routing switch**

In `ProjectSessionScreen`, render:

- `ChatScreen` for chat projects;
- `StoryScenePreparationScreen` for `interactive-story`;
- unsupported placeholder for `roleplay`.

Project loading/error stays in `ProjectSessionScreen`; story session loading/error lives in `StoryScenePreparationScreen`.

- [ ] **Step 5: Verify Task 3**

Run:

```powershell
npm run test -- tests/app/project-session-runtime.test.tsx tests/app/story-scene-preparation-screen.test.tsx
```

Expected GREEN.

## Final Verification

After all tasks:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/projects/session-configuration.test.ts tests/main/services/story-scenes-service.test.ts tests/app/project-screen.test.tsx tests/app/project-session-runtime.test.tsx tests/app/story-scene-preparation-screen.test.tsx
npm run typecheck
npm run lint
npm exec prettier -- --check 00plans/ai-interactive-story-stage-3-scene-preparation.md src/shared/story-settings.ts src/shared/ipc/contracts.ts src/shared/lib/electron-api.ts src/preload/index.ts src/main/projects/session-configuration.ts src/main/services/story-scenes-service.ts src/main/services/index.ts src/main/ipc/register-ipc-handlers.ts src/features/projects/ProjectScreen.tsx src/features/projects/ProjectSessionScreen.tsx src/features/projects/StoryScenePreparationScreen.tsx src/features/projects/StoryScenePreparationScreen.module.css src/features/projects/story-scene-preparation-model.ts src/shared/i18n/resources.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/projects/session-configuration.test.ts tests/main/services/story-scenes-service.test.ts tests/app/project-screen.test.tsx tests/app/project-session-runtime.test.tsx tests/app/story-scene-preparation-screen.test.tsx
git diff --check
```
