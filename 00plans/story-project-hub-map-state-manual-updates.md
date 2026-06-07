# Story Project Hub Map State Manual Updates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extract remaining manual Story Hub map-load-state transformations from `StoryProjectHub.tsx`.

**Architecture:** Extend the React-free `story-project-hub-map-state.ts` module with pure helpers for manual entity/session prepend and relation removal. `StoryProjectHub.tsx` still owns `setMapLoadState`, IPC calls, confirmation state, navigation, selected node updates and UI status messages.

**Tech Stack:** TypeScript, Vitest, Electron/React renderer domain modules.

---

### Task 1: Manual Map State Helpers

**Files:**

- Modify: `tests/app/story-project-hub-map-state.test.ts`
- Modify: `src/features/story/story-project-hub-map-state.ts`

- [x] **Step 1: Write failing tests**

Update the map-state import:

```ts
import {
  prependStoryHubMapEntities,
  prependStoryHubMapEntity,
  prependStoryHubMapRelations,
  prependStoryHubMapSession,
  removeStoryHubMapRelation,
  type StoryMapLoadState,
} from '@features/story/story-project-hub-map-state';
```

Append tests:

```ts
it('prepends one manually created entity and marks map state loaded', () => {
  const current = mapState({ status: 'error' });
  const created = storyEntity({ id: 'created-manual-entity', label: 'Новый персонаж' });

  expect(prependStoryHubMapEntity(current, created)).toEqual({
    ...current,
    entities: [created, ...current.entities],
    status: 'loaded',
  });
});

it('prepends one created scene session and marks map state loaded', () => {
  const current = mapState();
  const created = storySession({ id: 'created-scene', title: 'Сцена 2' });

  expect(prependStoryHubMapSession(current, created)).toEqual({
    ...current,
    sessions: [created, ...current.sessions],
    status: 'loaded',
  });
});

it('removes an archived relation and marks map state loaded', () => {
  const current = mapState({
    relations: [
      storyRelation({ id: 'keep-relation' }),
      storyRelation({ id: 'remove-relation' }),
    ],
  });

  expect(removeStoryHubMapRelation(current, 'remove-relation')).toEqual({
    ...current,
    relations: [storyRelation({ id: 'keep-relation' })],
    status: 'loaded',
  });
});
```

- [x] **Step 2: Run focused RED test**

Run:

```bash
npm test -- tests/app/story-project-hub-map-state.test.ts
```

Expected: FAIL because the three new helpers are not exported yet.

- [x] **Step 3: Implement helpers**

Add to `src/features/story/story-project-hub-map-state.ts`:

```ts
export function prependStoryHubMapEntity(
  current: StoryMapLoadState,
  entity: StoryCodexEntity,
): StoryMapLoadState {
  return prependStoryHubMapEntities(current, [entity]);
}

export function prependStoryHubMapSession(
  current: StoryMapLoadState,
  session: StoryHubSession,
): StoryMapLoadState {
  return {
    ...current,
    sessions: [session, ...current.sessions],
    status: 'loaded',
  };
}

export function removeStoryHubMapRelation(
  current: StoryMapLoadState,
  relationId: string,
): StoryMapLoadState {
  return {
    ...current,
    relations: current.relations.filter((relation) => relation.id !== relationId),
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

- [x] **Step 1: Import helpers**

Add `prependStoryHubMapEntity`, `prependStoryHubMapSession`, and `removeStoryHubMapRelation` to the existing map-state import.

- [x] **Step 2: Replace manual map state updates**

Replace relation archive success:

```ts
setMapLoadState((current) => ({
  ...current,
  relations: current.relations.filter((relation) => relation.id !== relationDeleteTarget.id),
  status: 'loaded',
}));
```

with:

```ts
setMapLoadState((current) => removeStoryHubMapRelation(current, relationDeleteTarget.id));
```

Replace scene creation success:

```ts
setMapLoadState((current) => ({
  ...current,
  sessions: [created, ...current.sessions],
  status: 'loaded',
}));
```

with:

```ts
setMapLoadState((current) => prependStoryHubMapSession(current, created));
```

Replace manual entity creation success:

```ts
setMapLoadState((current) => ({
  ...current,
  entities: [created, ...current.entities],
  status: 'loaded',
}));
```

with:

```ts
setMapLoadState((current) => prependStoryHubMapEntity(current, created));
```

- [x] **Step 3: Verify old manual snippets left the Hub**

Run:

```bash
rg -n -C 2 "prependStoryHubMap(Entity|Entities|Relations|Session)|removeStoryHubMapRelation|sessions: \\[created|entities: \\[created|relations: current\\.relations\\.filter" src/features/story/StoryProjectHub.tsx
```

Expected: manual create/delete flows use the map-state helpers; no inline `sessions: [created`, `entities: [created` or `relations: current.relations.filter` snippets remain in `StoryProjectHub.tsx`.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-project-hub-map-state-manual-updates.md`

- [x] **Step 1: Update docs**

Run:

```bash
npm run audit:story-files
```

Update the `StoryProjectHub.tsx` line count and document that `story-project-hub-map-state.ts` now owns pure manual create/delete map-state transformations too.

- [x] **Step 2: Update KB**

Update `story-hub-map-state-ownership` with `project_id="infinity-chat"` to mention manual entity/session prepends and relation removal.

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
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-map-state-manual-updates.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-map-state.ts tests/app/story-project-hub-map-state.test.ts
git commit -m "Extract Story hub manual map state updates"
```
