# Zustand Renderer State Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** добавить Zustand как тонкий renderer-local UI state слой для v1, не смешивая его с canonical domain state в SQLite.

**Architecture:** Electron main/backend и SQLite остаются источником истины для доменных данных. Renderer получает domain/async state через typed IPC и TanStack Query, а Zustand хранит только локальное состояние интерфейса, которое пересекает компоненты, routes, overlays или keyboard shortcuts. Простое состояние одного компонента остается на React `useState`.

**Tech Stack:** React, TypeScript, Zustand, TanStack Router, Vitest, React Testing Library, npm.

---

## Decision Summary

Zustand нужен для v1, но не нужен для уже реализованного Stage 1 shell сам по себе. Сейчас в коде есть только локальное состояние `SettingsScreen` mode и `TitleBar` maximize state. Это нормально для текущего объема.

Zustand нужно добавить до этапов, где появятся setup wizard, health/details overlays, command palette, chat composer, memory review, search overlay и settings visibility mode. Без общего UI store эти состояния начнут дублироваться между компонентами или попадать в неподходящие места: router params, backend services или доменные cache.

## State Boundary

Use Zustand for:

- active overlay/modal: `commandPalette`, `settings`, `health`, `backgroundJobs`, `search`, `memory`, `files`;
- settings visibility mode: `basic`, `advanced`, `expert`;
- current renderer-session UI preferences;
- feature-local UI state, for example chat composer draft or pending attachment UI, when the state crosses several child components.

Do not use Zustand for:

- projects, sessions, messages, files, memory records, summaries, provider config, app settings, background jobs;
- data that must survive restart unless a backend persistence contract exists;
- server-like async cache that belongs in TanStack Query.

Do not add `zustand/persist` in this foundation task. If a later stage needs persisted UI-only state, document a versioned `partialize` contract and prefer backend `app_settings` for user-facing settings.

## File Structure

- Modify: `package.json` - add `zustand`.
- Modify: `package-lock.json` - lock exact `zustand` version.
- Create: `src/app/state/ui-store.ts` - app-level UI store, selectors, type guards, and actions.
- Create: `src/app/state/index.ts` - stable app-state exports.
- Modify: `src/features/settings/SettingsScreen.tsx` - use the app UI store for Basic/Advanced/Expert mode.
- Create: `tests/app/ui-store.test.ts` - store unit tests.
- Create: `tests/app/settings-state.test.tsx` - component integration test for settings mode.

## Task 1: Preflight And Dependency

**Files:**

- Read: `AGENTS.md`
- Read: `00docs/development-rules-v1.md`
- Read: `00docs/technical-spec-v1.md`
- Read: `00plans/v1-rough-implementation-plan.md`
- Modify: `package.json`
- Modify: `package-lock.json`

- [ ] **Step 1: Confirm working directory**

Run:

```powershell
Get-Location
```

Expected: `F:\projects\infinity-chat`.

- [ ] **Step 2: Inspect worktree state**

Run:

```powershell
git status --short
```

Expected: either no output or only changes already associated with the current Zustand state-management work. Preserve unrelated user edits.

- [ ] **Step 3: Read required project instructions**

Run:

```powershell
Get-Content -Raw -Encoding UTF8 AGENTS.md
Get-Content -Raw -Encoding UTF8 00docs\development-rules-v1.md
Get-Content -Raw -Encoding UTF8 00docs\technical-spec-v1.md
Get-Content -Raw -Encoding UTF8 00plans\v1-rough-implementation-plan.md
```

Expected: instructions confirm npm, strict TypeScript, renderer security boundaries, Zustand as UI-only state, and final verification with `typecheck`, `lint`, `test`, and `build`.

- [ ] **Step 4: Check current Zustand docs through Context7**

Run:

```powershell
npx ctx7@latest library "Zustand" "Add Zustand to a React TypeScript Electron renderer for local UI-only state with selectors and tests"
npx ctx7@latest docs "/pmndrs/zustand" "Create a typed Zustand store in React TypeScript, use selectors, keep actions colocated, and test store state without using persist"
```

Expected: Context7 returns `/pmndrs/zustand` as the main Zustand library and examples for `create`, selectors, and middleware. If quota is exhausted, record that in implementation notes and authenticate with `npx ctx7@latest login` before continuing.

- [ ] **Step 5: Install Zustand**

Run:

```powershell
npm install zustand
```

Expected: `package.json` gains exact dependency `zustand`; `package-lock.json` updates.

- [ ] **Step 6: Run dependency baseline checks**

Run:

```powershell
npm run typecheck
npm run test
```

Expected: current source typechecks and tests pass before store edits.

- [ ] **Step 7: Commit dependency baseline**

Run:

```powershell
git add package.json package-lock.json
git commit -m "chore: add zustand dependency"
```

Expected: commit succeeds.

## Task 2: App UI Store Tests

**Files:**

- Create: `tests/app/ui-store.test.ts`

- [ ] **Step 1: Write failing store tests**

Create `tests/app/ui-store.test.ts`:

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { isSettingsMode, selectActiveOverlay, selectSettingsMode, useUiStore } from '@app/state';

describe('useUiStore', () => {
  afterEach(() => {
    useUiStore.getState().resetUiState();
  });

  it('starts with the default settings mode and no active overlay', () => {
    const state = useUiStore.getState();

    expect(selectSettingsMode(state)).toBe('basic');
    expect(selectActiveOverlay(state)).toBeNull();
  });

  it('updates settings mode through a typed action', () => {
    useUiStore.getState().setSettingsMode('expert');

    expect(useUiStore.getState().settingsMode).toBe('expert');
  });

  it('opens and closes exactly one app overlay', () => {
    useUiStore.getState().openOverlay('commandPalette');
    expect(useUiStore.getState().activeOverlay).toBe('commandPalette');

    useUiStore.getState().openOverlay('memory');
    expect(useUiStore.getState().activeOverlay).toBe('memory');

    useUiStore.getState().closeOverlay();
    expect(useUiStore.getState().activeOverlay).toBeNull();
  });

  it('narrows settings mode strings safely', () => {
    expect(isSettingsMode('advanced')).toBe(true);
    expect(isSettingsMode('invalid')).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```powershell
npm run test -- tests/app/ui-store.test.ts
```

Expected: FAIL because `@app/state` does not exist.

## Task 3: App UI Store Implementation

**Files:**

- Create: `src/app/state/ui-store.ts`
- Create: `src/app/state/index.ts`
- Test: `tests/app/ui-store.test.ts`

- [ ] **Step 1: Create the app UI store**

Create `src/app/state/ui-store.ts`:

```ts
import { create } from 'zustand';

export const settingsModes = ['basic', 'advanced', 'expert'] as const;

export type SettingsMode = (typeof settingsModes)[number];

export type UiOverlay =
  | 'backgroundJobs'
  | 'commandPalette'
  | 'files'
  | 'health'
  | 'memory'
  | 'search'
  | 'settings';

export type UiStoreState = {
  readonly activeOverlay: UiOverlay | null;
  readonly settingsMode: SettingsMode;
  readonly closeOverlay: () => void;
  readonly openOverlay: (overlay: UiOverlay) => void;
  readonly resetUiState: () => void;
  readonly setSettingsMode: (mode: SettingsMode) => void;
};

const initialUiState = {
  activeOverlay: null,
  settingsMode: 'basic',
} satisfies Pick<UiStoreState, 'activeOverlay' | 'settingsMode'>;

export const useUiStore = create<UiStoreState>()((set) => ({
  ...initialUiState,
  closeOverlay: () => set({ activeOverlay: null }),
  openOverlay: (overlay) => set({ activeOverlay: overlay }),
  resetUiState: () => set(initialUiState),
  setSettingsMode: (settingsMode) => set({ settingsMode }),
}));

export const selectActiveOverlay = (state: UiStoreState): UiOverlay | null => state.activeOverlay;

export const selectSettingsMode = (state: UiStoreState): SettingsMode => state.settingsMode;

export const selectSetSettingsMode = (state: UiStoreState): ((mode: SettingsMode) => void) =>
  state.setSettingsMode;

export function isSettingsMode(value: string): value is SettingsMode {
  return settingsModes.some((mode) => mode === value);
}
```

Expected: store is app-level, typed, selector-based, and has no persistence middleware.

- [ ] **Step 2: Add stable app-state exports**

Create `src/app/state/index.ts`:

```ts
export {
  isSettingsMode,
  selectActiveOverlay,
  selectSetSettingsMode,
  selectSettingsMode,
  settingsModes,
  useUiStore,
} from './ui-store';
export type { SettingsMode, UiOverlay, UiStoreState } from './ui-store';
```

- [ ] **Step 3: Run store test**

Run:

```powershell
npm run test -- tests/app/ui-store.test.ts
```

Expected: PASS.

- [ ] **Step 4: Run typecheck**

Run:

```powershell
npm run typecheck
```

Expected: PASS.

- [ ] **Step 5: Commit store foundation**

Run:

```powershell
git add src/app/state tests/app/ui-store.test.ts
git commit -m "feat: add renderer ui state store"
```

Expected: commit succeeds.

## Task 4: Settings Mode Store Integration

**Files:**

- Modify: `src/features/settings/SettingsScreen.tsx`
- Create: `tests/app/settings-state.test.tsx`

- [ ] **Step 1: Write failing settings integration test**

Create `tests/app/settings-state.test.tsx`:

```tsx
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import '@shared/i18n';
import { useUiStore } from '@app/state';
import { SettingsScreen } from '@features/settings/SettingsScreen';

describe('SettingsScreen state integration', () => {
  afterEach(() => {
    useUiStore.getState().resetUiState();
  });

  it('stores the selected settings visibility mode in the app UI store', () => {
    render(<SettingsScreen />);

    fireEvent.click(screen.getByRole('tab', { name: 'Advanced' }));

    expect(useUiStore.getState().settingsMode).toBe('advanced');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```powershell
npm run test -- tests/app/settings-state.test.tsx
```

Expected: FAIL because `SettingsScreen` still owns mode in local React state.

- [ ] **Step 3: Refactor SettingsScreen to use the app UI store**

Modify `src/features/settings/SettingsScreen.tsx`:

```tsx
import type { JSX } from 'react';
import { Brain, Database, Globe2, Palette, Plug, SlidersHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { isSettingsMode, selectSetSettingsMode, selectSettingsMode, useUiStore } from '@app/state';
import { Button, ModalSurface, SegmentedControl, StatusChip } from '@shared/ui';
import styles from './SettingsScreen.module.css';
```

Inside `SettingsScreen`, replace local `useState` with:

```tsx
const mode = useUiStore(selectSettingsMode);
const setMode = useUiStore(selectSetSettingsMode);

function handleModeSelect(value: string): void {
  if (isSettingsMode(value)) {
    setMode(value);
  }
}
```

Then pass the handler into the segmented control:

```tsx
<SegmentedControl
  ariaLabel={t('routes.settings.mode')}
  onSelect={handleModeSelect}
  selectedId={mode}
  segments={[
    { id: 'basic', label: t('common.basic') },
    { id: 'advanced', label: t('common.advanced') },
    { id: 'expert', label: t('common.expert') },
  ]}
/>
```

Expected: settings visibility mode is no longer local-only state and invalid segment ids are ignored.

- [ ] **Step 4: Run settings integration test**

Run:

```powershell
npm run test -- tests/app/settings-state.test.tsx
```

Expected: PASS.

- [ ] **Step 5: Run related app tests**

Run:

```powershell
npm run test -- tests/app/ui-store.test.ts tests/app/settings-state.test.tsx tests/app/routing.test.tsx
```

Expected: PASS.

- [ ] **Step 6: Commit settings integration**

Run:

```powershell
git add src/features/settings/SettingsScreen.tsx tests/app/settings-state.test.tsx
git commit -m "feat: connect settings mode to ui store"
```

Expected: commit succeeds.

## Task 5: Verification

**Files:**

- Verify: `src/app/state`, `src/features/settings`, `tests/app`, `package.json`, `package-lock.json`

- [ ] **Step 1: Run TypeScript typecheck**

Run:

```powershell
npm run typecheck
```

Expected: PASS.

- [ ] **Step 2: Run ESLint**

Run:

```powershell
npm run lint
```

Expected: PASS with zero warnings.

- [ ] **Step 3: Run all tests**

Run:

```powershell
npm run test
```

Expected: PASS.

- [ ] **Step 4: Run production build**

Run:

```powershell
npm run build
```

Expected: PASS.

- [ ] **Step 5: Scan for Zustand boundary violations**

Run:

```powershell
rg -n "useUiStore|zustand|create<" src
```

Expected:

- `zustand` imports appear only in store files under `src/app/state` or future `src/features/<feature>/state`.
- UI components import store hooks/selectors through `@app/state` or feature state barrels.
- No store contains project rows, session rows, messages, memory items, file rows, provider config, or background job records.

- [ ] **Step 6: Run renderer forbidden import scan**

Run:

```powershell
$files = Get-ChildItem -Path src\app,src\features,src\shared -Recurse -File -Include *.ts,*.tsx
foreach ($file in $files) {
  $content = Get-Content -Raw -Encoding UTF8 $file.FullName
  if ($content -match "from 'electron'|from `"electron`"|ipcRenderer|from 'node:|from `"node:|better-sqlite3|kysely|@main/") {
    $file.FullName
  }
}
```

Expected: no output.

- [ ] **Step 7: Commit final verification fixes**

Run after formatting or verification fixes:

```powershell
git status --short
git add src tests package.json package-lock.json
git commit -m "chore: verify zustand state foundation"
```

Expected: commit succeeds if files changed after previous commits. If nothing changed, `git status --short` is clean.

## Acceptance Checklist

- [ ] Zustand is installed and locked in `package-lock.json`.
- [ ] App-level UI store exists in `src/app/state`.
- [ ] Store exposes typed selectors and actions.
- [ ] Store does not use `persist`.
- [ ] Store does not contain canonical domain data.
- [ ] `SettingsScreen` reads/writes Basic/Advanced/Expert mode through the UI store.
- [ ] Store unit tests cover initial state, mode changes, overlay open/close, and settings mode type narrowing.
- [ ] Component integration test covers settings mode updates.
- [ ] Renderer code still avoids Electron, Node.js, Kysely, SQLite, filesystem, and main-process imports.
- [ ] `npm run typecheck` passes.
- [ ] `npm run lint` passes.
- [ ] `npm run test` passes.
- [ ] `npm run build` passes.

## Risks And Mitigations

- Risk: Zustand becomes a dumping ground for domain rows.
  Mitigation: document the boundary in `00docs/technical-spec-v1.md` and `00docs/development-rules-v1.md`; verify with the boundary scan before completion.

- Risk: app state becomes global too early.
  Mitigation: keep `useState` for component-local values such as `TitleBar` maximize state; use Zustand only when state crosses components, routes, overlays, or shortcuts.

- Risk: persisted UI state conflicts with SQLite app settings.
  Mitigation: do not use `zustand/persist` in the foundation. Persist user-facing preferences through backend `app_settings`.

## Self-Review

- Spec coverage: the plan covers Zustand installation, typed store structure, settings-mode integration, tests, renderer security boundaries, and documentation-defined ownership.
- Scope check: this plan does not implement TanStack Query, IPC contracts, chat runtime, memory review, or command palette UI. It only creates the UI state foundation those later stages can use.
- Placeholder scan: every task names concrete files, commands, snippets, expected outcomes, and commit messages.
- Type consistency: `SettingsMode`, `UiOverlay`, `UiStoreState`, selectors, and actions use the same names across implementation and tests.

## Execution Handoff

Plan complete and saved to `00plans/v1-zustand-state-management-plan.md`.

Two execution options:

1. Subagent-Driven - dispatch a fresh subagent per task, review between tasks, fast iteration.
2. Inline Execution - execute tasks in this session using batch checkpoints.
