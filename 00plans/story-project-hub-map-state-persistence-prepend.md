# Story Project Hub Map State Persistence Prepend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extract repeated Story Hub map-load-state prepend updates used after selected-profile persistence.

**Architecture:** Add a small React-free `story-project-hub-map-state.ts` module for pure `StoryMapLoadState` transformations. `StoryProjectHub.tsx` still owns `setMapLoadState`, IPC/persistence calls, relation deletion, manual create actions, session create actions and UI status wiring.

**Tech Stack:** TypeScript, Vitest, Electron/React renderer domain modules.

---

### Task 1: Map State Helper Module

**Files:**

- Create: `src/features/story/story-project-hub-map-state.ts`
- Create: `tests/app/story-project-hub-map-state.test.ts`

- [x] **Step 1: Write failing tests**

Create `tests/app/story-project-hub-map-state.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  prependStoryHubMapEntities,
  prependStoryHubMapRelations,
  type StoryMapLoadState,
} from '@features/story/story-project-hub-map-state';

type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];
type StoryCodexRelation = IpcResponse<'storyCodex:listRelations'>[number];
type StoryHubSession = IpcResponse<'sessions:list'>[number];

const storyEntity = (overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity => ({
  attributes: {},
  createdAt: '2026-05-18T07:50:00.000Z',
  id: 'entity-1',
  kindId: 'character',
  label: 'Ника',
  projectId: 'project-1',
  refSlug: 'CH_NIKA_1',
  status: 'active',
  summary: 'Персонаж.',
  updatedAt: '2026-05-18T07:50:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const storyRelation = (overrides: Partial<StoryCodexRelation> = {}): StoryCodexRelation => ({
  attributes: {},
  createdAt: '2026-05-18T07:52:00.000Z',
  id: 'relation-1',
  projectId: 'project-1',
  relationType: 'друг',
  sourceEntityId: 'entity-1',
  status: 'active',
  strength: 30,
  targetEntityId: 'entity-2',
  updatedAt: '2026-05-18T07:52:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const storySession = (overrides: Partial<StoryHubSession> = {}): StoryHubSession => ({
  archivedAt: null,
  createdAt: '2026-05-18T08:00:00.000Z',
  id: 'session-1',
  projectId: 'project-1',
  settings: {},
  summary: null,
  title: 'Сцена 1',
  updatedAt: '2026-05-18T08:00:00.000Z',
  ...overrides,
});

const mapState = (overrides: Partial<StoryMapLoadState> = {}): StoryMapLoadState => ({
  entities: [storyEntity({ id: 'existing-entity', label: 'Старая карточка' })],
  relations: [storyRelation({ id: 'existing-relation' })],
  sessions: [storySession()],
  status: 'loading',
  ...overrides,
});

describe('story-project-hub-map-state', () => {
  it('prepends created entities and marks map state loaded', () => {
    const current = mapState();
    const created = [
      storyEntity({ id: 'created-1', label: 'Новая карточка 1' }),
      storyEntity({ id: 'created-2', label: 'Новая карточка 2' }),
    ];

    expect(prependStoryHubMapEntities(current, created)).toEqual({
      ...current,
      entities: [...created, ...current.entities],
      status: 'loaded',
    });
  });

  it('prepends created relations and marks map state loaded', () => {
    const current = mapState({ status: 'error' });
    const created = [
      storyRelation({ id: 'created-relation-1' }),
      storyRelation({ id: 'created-relation-2' }),
    ];

    expect(prependStoryHubMapRelations(current, created)).toEqual({
      ...current,
      relations: [...created, ...current.relations],
      status: 'loaded',
    });
  });
});
```

- [x] **Step 2: Run focused RED test**

Run:

```bash
npm test -- tests/app/story-project-hub-map-state.test.ts
```

Expected: FAIL because `story-project-hub-map-state.ts` does not exist.

- [x] **Step 3: Implement helper module**

Create `src/features/story/story-project-hub-map-state.ts`:

```ts
import type {
  StoryCodexEntity,
  StoryCodexRelation,
  StoryHubSession,
} from './story-project-hub-map-model';

export type StoryMapLoadState = {
  readonly entities: readonly StoryCodexEntity[];
  readonly relations: readonly StoryCodexRelation[];
  readonly sessions: readonly StoryHubSession[];
  readonly status: 'error' | 'loaded' | 'loading';
};

export function prependStoryHubMapEntities(
  current: StoryMapLoadState,
  entities: readonly StoryCodexEntity[],
): StoryMapLoadState {
  return {
    ...current,
    entities: [...entities, ...current.entities],
    status: 'loaded',
  };
}

export function prependStoryHubMapRelations(
  current: StoryMapLoadState,
  relations: readonly StoryCodexRelation[],
): StoryMapLoadState {
  return {
    ...current,
    relations: [...relations, ...current.relations],
    status: 'loaded',
  };
}
```

- [x] **Step 4: Run focused GREEN test**

Run:

```bash
npm test -- tests/app/story-project-hub-map-state.test.ts
```

Expected: PASS.

### Task 2: Hub Wiring

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`

- [x] **Step 1: Import helpers and map state type**

Add:

```ts
import {
  prependStoryHubMapEntities,
  prependStoryHubMapRelations,
  type StoryMapLoadState,
} from './story-project-hub-map-state';
```

Remove the local `StoryMapLoadState` type. Keep local `StoryLayerAssistantSession` if it is still used.

- [x] **Step 2: Replace selected-profile persistence map prepends**

Replace each non-relation persistence success block:

```ts
setMapLoadState((current) => ({
  ...current,
  entities: [...result.createdEntities, ...current.entities],
  status: 'loaded',
}));
```

with:

```ts
setMapLoadState((current) => prependStoryHubMapEntities(current, result.createdEntities));
```

Replace relation persistence success:

```ts
setMapLoadState((current) => ({
  ...current,
  relations: [...result.createdRelations, ...current.relations],
  status: 'loaded',
}));
```

with:

```ts
setMapLoadState((current) => prependStoryHubMapRelations(current, result.createdRelations));
```

Do not change relation deletion, manual entity creation or scene creation in this stage.

- [x] **Step 3: Verify replacement scope**

Run:

```bash
rg -n -C 2 "prependStoryHubMap(Entities|Relations)|createdEntities|createdRelations|type StoryMapLoadState" src/features/story/StoryProjectHub.tsx
```

Expected: five `prependStoryHubMapEntities` calls, one `prependStoryHubMapRelations` call, no local `type StoryMapLoadState` declaration.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-project-hub-map-state-persistence-prepend.md`

- [x] **Step 1: Update docs**

Run:

```bash
npm run audit:story-files
```

Update the `StoryProjectHub.tsx` line count and document that `story-project-hub-map-state.ts` owns pure map-load-state prepend helpers, while Hub still owns setters, IPC, relation deletion and manual create flows.

- [x] **Step 2: Update KB**

Create or update a KB entry for `story-project-hub-map-state.ts` ownership with `project_id="infinity-chat"`.

- [x] **Step 3: Run verification**

Run:

```bash
npm test -- tests/app/story-project-hub-map-state.test.ts
npm test -- tests/app/project-screen.test.tsx
npm run test:story:ui
npm run test:story
npm run typecheck
npm run lint
npm run build
git diff --check
```

Expected: all pass.

- [x] **Step 4: Commit**

Run:

```bash
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-map-state-persistence-prepend.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-map-state.ts tests/app/story-project-hub-map-state.test.ts
git commit -m "Extract Story hub map state persistence prepends"
```
