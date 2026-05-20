# Stage 11 Settings Command Palette And Overlays Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** build the v1 secondary-control layer: centered settings, Ctrl+K command palette, health/status overlay, and background jobs overlay without adding permanent sidebars or dashboard panels.

**Architecture:** AppShell owns global overlays and the global Ctrl+K shortcut through the existing app-level Zustand UI store. Chat-scoped overlays (`search`, `memory`, `files`) remain rendered by `ChatScreen`, because they need the active `projectId/sessionId` and search jump callback; global commands can still open them by setting `activeOverlay` while the chat route is active. Canonical data for providers, models, settings, health and jobs stays in Postgres/main services and is read through typed preload IPC plus TanStack Query.

**Tech Stack:** Electron, React, TypeScript, TanStack Router, TanStack Query, Zustand, CSS Modules, CSS custom properties, i18next/react-i18next, lucide-react, Zod IPC contracts already in place, Vitest, React Testing Library, npm.

---

## Sources And Current State

Read before implementation:

- `00docs/development-rules-v1.md` - renderer security, Zustand ownership, testing commands.
- `00docs/design-v1.md` - `Empty Canvas + Windows Title Bar`, modal/overlay rules, settings reference.
- `00docs/technical-spec-v1.md` - route list, state-management boundaries, background job requirements.
- `00docs/ui-ref/settings.png` - visual direction for the settings surface.
- `00plans/v1-rough-implementation-plan.md` - Stage 11 scope and acceptance criteria.
- `00plans/v1-zustand-state-management-plan.md` - existing UI-store intent.

Current code already provides:

- `src/app/state/ui-store.ts` with `activeOverlay`, `settingsMode`, and overlay keys including `commandPalette`, `settings`, `health`, `backgroundJobs`, `search`, `memory`, `files`, `journal`.
- `src/app/shell/AppShell.tsx` with a title bar and global `journal` overlay rendering.
- `src/app/shell/TitleBar.tsx` with health dot, Ctrl+K affordance, journal button, settings link and window controls.
- `src/features/settings/SettingsScreen.tsx` as a route-like centered settings surface with static section tabs and `settingsMode` stored in Zustand.
- `src/features/chat/ChatScreen.tsx` with scoped rendering for `search`, `files`, and `memory` overlays.
- `src/features/health/HealthScreen.tsx` and `window.infinity.health.get()`.
- `window.infinity.jobs.listActive()` and `backgroundJobDtoSchema`.
- Provider/model IPC: `providers:list`, `providers:listModels`, `providers:saveOpenAiCompatible`, `providers:probeOpenAiCompatible`, `providers:syncModels`.

Important constraints:

- Do not add a permanent sidebar, right memory panel, dashboard grid or dense admin screen.
- Do not store canonical provider/model/job/health/settings data in Zustand.
- Do not expose API keys, local service tokens, connection strings, storage keys, local paths or Qdrant IDs in renderer state, DTO-derived UI rows, logs or tests.
- Do not add backend architecture changes, database migrations, Redis, SQLite, MinIO, pgvector or a new persistence layer.
- Keep `/settings` and `/health` routes working for direct navigation and startup flows, but title-bar and command-palette actions should open overlays over the current screen.

## File Structure

Create:

- `src/app/shell/GlobalOverlayHost.tsx` - global overlay switch for command palette, settings, health, jobs and journal.
- `src/features/command-palette/CommandPalette.tsx` - Ctrl+K dialog component.
- `src/features/command-palette/CommandPalette.module.css` - command palette layout.
- `src/features/command-palette/command-palette-model.ts` - command descriptors, filtering, selection helpers.
- `src/features/command-palette/index.ts` - feature exports.
- `src/features/health/HealthOverlay.tsx` - centered overlay wrapper around reusable health details.
- `src/features/jobs/BackgroundJobsOverlay.tsx` - active background jobs overlay.
- `src/features/jobs/BackgroundJobsOverlay.module.css` - job overlay styles.
- `src/features/jobs/background-jobs-model.ts` - job formatting, sorting and tone helpers.
- `src/features/jobs/jobs-query-keys.ts` - TanStack Query keys for jobs.
- `src/features/jobs/index.ts` - feature exports.
- `src/features/settings/SettingsOverlay.tsx` - centered overlay wrapper.
- `src/features/settings/SettingsSurface.tsx` - reusable settings modal content used by route and overlay.
- `src/features/settings/settings-panels.tsx` - settings tab panels and row helpers.
- `src/features/settings/settings-visibility.ts` - Basic/Advanced/Expert filtering helpers.
- `tests/app/command-palette-model.test.ts`
- `tests/app/command-palette.test.tsx`
- `tests/app/settings-surface.test.tsx`
- `tests/app/health-jobs-overlays.test.tsx`
- `tests/app/background-jobs-model.test.ts`

Modify:

- `src/app/state/ui-store.ts` - add command palette query state and reset behavior.
- `src/app/state/index.ts` - export new selectors/actions if not already covered by `export *`.
- `src/app/shell/AppShell.tsx` - render `GlobalOverlayHost`.
- `src/app/shell/TitleBar.tsx` - open command palette, settings, health and jobs overlays instead of navigating for those title-bar controls.
- `src/app/shell/TitleBar.module.css` - interactive Ctrl+K affordance and quiet jobs indicator.
- `src/app/routing/routes.tsx` - keep `/settings` route using `SettingsScreen`, with shared `SettingsSurface`.
- `src/features/settings/SettingsScreen.tsx` - route wrapper only.
- `src/features/settings/SettingsScreen.module.css` - shared settings surface/backdrop styles or imports.
- `src/features/health/HealthScreen.tsx` - extract reusable `HealthStatusContent`.
- `src/features/health/HealthScreen.module.css` - share overlay-safe details styles.
- `src/shared/i18n/resources.ts` - all new labels in Russian.
- `tests/app/ui-store.test.ts`
- `tests/app/settings-state.test.tsx`
- `tests/app/shell.test.tsx`
- `tests/app/health-screen-backend.test.tsx` - keep route-level health assertions passing after shared content extraction.

Do not modify:

- `migrations/postgres/*`
- `src/main/db/*`
- `src/main/jobs/postgres-job-queue.ts`
- `src/main/services/jobs-service.ts`
- `src/main/services/health-service.ts`
- `src/main/providers/*`

## Task 1: Extend App UI Store For Command Palette State

**Files:**

- Modify: `src/app/state/ui-store.ts`
- Modify: `tests/app/ui-store.test.ts`

- [ ] **Step 1: Write failing UI-store tests**

Add these cases to `tests/app/ui-store.test.ts`:

```ts
it('stores command palette query as renderer-only UI state', () => {
  useUiStore.getState().setCommandPaletteQuery('память');

  expect(useUiStore.getState().commandPaletteQuery).toBe('память');
});

it('clears command palette query when the palette closes', () => {
  useUiStore.getState().openOverlay('commandPalette');
  useUiStore.getState().setCommandPaletteQuery('settings');

  useUiStore.getState().closeOverlay();

  expect(useUiStore.getState().activeOverlay).toBeNull();
  expect(useUiStore.getState().commandPaletteQuery).toBe('');
});

it('clears command palette query when opening a non-palette overlay', () => {
  useUiStore.getState().openOverlay('commandPalette');
  useUiStore.getState().setCommandPaletteQuery('files');

  useUiStore.getState().openOverlay('settings');

  expect(useUiStore.getState().activeOverlay).toBe('settings');
  expect(useUiStore.getState().commandPaletteQuery).toBe('');
});
```

- [ ] **Step 2: Run the focused test and confirm it fails**

Run:

```bash
npm run test -- tests/app/ui-store.test.ts
```

Expected: FAIL because `commandPaletteQuery` and `setCommandPaletteQuery` do not exist.

- [ ] **Step 3: Implement the store extension**

Modify `src/app/state/ui-store.ts`:

```ts
export type UiStoreState = {
  readonly activeOverlay: UiOverlay | null;
  readonly commandPaletteQuery: string;
  readonly settingsMode: SettingsMode;
  readonly closeOverlay: () => void;
  readonly openOverlay: (overlay: UiOverlay) => void;
  readonly resetUiState: () => void;
  readonly setCommandPaletteQuery: (query: string) => void;
  readonly setSettingsMode: (mode: SettingsMode) => void;
};

const initialUiState = {
  activeOverlay: null,
  commandPaletteQuery: '',
  settingsMode: 'basic',
} satisfies Pick<UiStoreState, 'activeOverlay' | 'commandPaletteQuery' | 'settingsMode'>;

export const useUiStore = create<UiStoreState>()((set) => ({
  ...initialUiState,
  closeOverlay: () => set({ activeOverlay: null, commandPaletteQuery: '' }),
  openOverlay: (overlay) =>
    set((state) => ({
      activeOverlay: overlay,
      commandPaletteQuery: overlay === 'commandPalette' ? state.commandPaletteQuery : '',
    })),
  resetUiState: () => set(initialUiState),
  setCommandPaletteQuery: (commandPaletteQuery) => set({ commandPaletteQuery }),
  setSettingsMode: (settingsMode) => set({ settingsMode }),
}));

export const selectCommandPaletteQuery = (state: UiStoreState): string =>
  state.commandPaletteQuery;

export const selectSetCommandPaletteQuery = (
  state: UiStoreState,
): ((query: string) => void) => state.setCommandPaletteQuery;
```

- [ ] **Step 4: Run focused tests**

Run:

```bash
npm run test -- tests/app/ui-store.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/state/ui-store.ts tests/app/ui-store.test.ts
git commit -m "feat: track command palette ui state"
```

## Task 2: Add Command Palette Model

**Files:**

- Create: `src/features/command-palette/command-palette-model.ts`
- Create: `src/features/command-palette/index.ts`
- Create: `tests/app/command-palette-model.test.ts`

- [ ] **Step 1: Write failing model tests**

Create `tests/app/command-palette-model.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  buildCommandPaletteCommands,
  filterCommandPaletteCommands,
  getNextCommandIndex,
} from '@features/command-palette/command-palette-model';

type Project = IpcResponse<'projects:list'>[number];

function project(overrides: Partial<Project> = {}): Project {
  return {
    id: 'project-1',
    type: 'chat',
    title: 'Личный ассистент',
    language: 'ru',
    nsfw: false,
    tags: ['home'],
    providerId: null,
    chatModelId: null,
    embeddingModelId: null,
    createdAt: '2026-05-20T10:00:00.000Z',
    updatedAt: '2026-05-20T10:00:00.000Z',
    lastOpenedAt: '2026-05-20T10:00:00.000Z',
    ...overrides,
  };
}

describe('command palette model', () => {
  it('builds global commands and project commands', () => {
    const commands = buildCommandPaletteCommands({
      hasChatScope: true,
      projects: [project()],
    });

    expect(commands.map((command) => command.id)).toEqual([
      'route:projects',
      'route:new-project',
      'overlay:settings',
      'overlay:health',
      'overlay:background-jobs',
      'overlay:memory',
      'overlay:files',
      'overlay:search',
      'project:project-1',
    ]);
  });

  it('disables chat-scoped commands outside a chat session', () => {
    const commands = buildCommandPaletteCommands({
      hasChatScope: false,
      projects: [],
    });

    expect(commands.find((command) => command.id === 'overlay:memory')).toMatchObject({
      disabled: true,
    });
    expect(commands.find((command) => command.id === 'overlay:files')).toMatchObject({
      disabled: true,
    });
    expect(commands.find((command) => command.id === 'overlay:search')).toMatchObject({
      disabled: true,
    });
  });

  it('filters by title, section and keywords case-insensitively', () => {
    const commands = buildCommandPaletteCommands({
      hasChatScope: true,
      projects: [project({ title: 'Роман про космос', tags: ['story'] })],
    });

    expect(filterCommandPaletteCommands(commands, 'КОСМОС').map((command) => command.id)).toEqual([
      'project:project-1',
    ]);
    expect(filterCommandPaletteCommands(commands, 'ctrl k').map((command) => command.id)).toEqual([
      'overlay:search',
    ]);
  });

  it('moves selection only across enabled commands', () => {
    const commands = buildCommandPaletteCommands({
      hasChatScope: false,
      projects: [],
    });

    expect(getNextCommandIndex(commands, 4, 1)).toBe(0);
    expect(getNextCommandIndex(commands, 0, 1)).toBe(1);
    expect(getNextCommandIndex(commands, 0, -1)).toBe(4);
  });
});
```

- [ ] **Step 2: Run the failing model test**

Run:

```bash
npm run test -- tests/app/command-palette-model.test.ts
```

Expected: FAIL because the command palette feature does not exist.

- [ ] **Step 3: Implement the command model**

Create `src/features/command-palette/command-palette-model.ts`:

```ts
import type { UiOverlay } from '@app/state';
import { routePaths } from '@app/routing/routePaths';
import type { IpcResponse } from '@shared/ipc';

type Project = IpcResponse<'projects:list'>[number];

export type CommandPaletteAction =
  | { readonly type: 'route'; readonly to: string }
  | { readonly type: 'overlay'; readonly overlay: UiOverlay };

export type CommandPaletteCommand = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly section: string;
  readonly keywords: readonly string[];
  readonly disabled?: boolean;
  readonly disabledReason?: string;
  readonly action: CommandPaletteAction;
};

export function buildCommandPaletteCommands({
  hasChatScope,
  projects,
}: {
  readonly hasChatScope: boolean;
  readonly projects: readonly Project[];
}): CommandPaletteCommand[] {
  const chatDisabledReason = 'Команда доступна в открытой сессии проекта.';

  return [
    command({
      id: 'route:projects',
      title: 'Открыть проекты',
      description: 'Перейти к списку проектов',
      section: 'Навигация',
      keywords: ['projects', 'проект', 'home'],
      action: { type: 'route', to: routePaths.projects },
    }),
    command({
      id: 'route:new-project',
      title: 'Создать проект',
      description: 'Открыть мастер создания Chat-проекта',
      section: 'Навигация',
      keywords: ['new', 'create', 'чат', 'проект'],
      action: { type: 'route', to: routePaths.newProject },
    }),
    command({
      id: 'overlay:settings',
      title: 'Открыть настройки',
      description: 'Общие, провайдеры, модели, память, интерфейс и эксперт',
      section: 'Окна',
      keywords: ['settings', 'preferences', 'настройки'],
      action: { type: 'overlay', overlay: 'settings' },
    }),
    command({
      id: 'overlay:health',
      title: 'Показать состояние',
      description: 'Postgres, Qdrant, file-vault, провайдеры и модели',
      section: 'Окна',
      keywords: ['health', 'status', 'состояние'],
      action: { type: 'overlay', overlay: 'health' },
    }),
    command({
      id: 'overlay:background-jobs',
      title: 'Фоновые задачи',
      description: 'Активные задачи индексации, памяти и синхронизации',
      section: 'Окна',
      keywords: ['jobs', 'background', 'фоновые'],
      action: { type: 'overlay', overlay: 'backgroundJobs' },
    }),
    command({
      id: 'overlay:memory',
      title: 'Открыть память',
      description: 'Записи, кандидаты и события памяти текущей сессии',
      section: 'Текущая сессия',
      keywords: ['memory', 'память'],
      disabled: !hasChatScope,
      disabledReason: hasChatScope ? undefined : chatDisabledReason,
      action: { type: 'overlay', overlay: 'memory' },
    }),
    command({
      id: 'overlay:files',
      title: 'Открыть файлы',
      description: 'Файлы проекта и статус индексации',
      section: 'Текущая сессия',
      keywords: ['files', 'rag', 'файлы'],
      disabled: !hasChatScope,
      disabledReason: hasChatScope ? undefined : chatDisabledReason,
      action: { type: 'overlay', overlay: 'files' },
    }),
    command({
      id: 'overlay:search',
      title: 'Поиск по сообщениям',
      description: 'Найти сообщение в сессии или проекте',
      section: 'Текущая сессия',
      keywords: ['search', 'ctrl k', 'ctrl f', 'поиск'],
      disabled: !hasChatScope,
      disabledReason: hasChatScope ? undefined : chatDisabledReason,
      action: { type: 'overlay', overlay: 'search' },
    }),
    ...projects.map((project) =>
      command({
        id: `project:${project.id}`,
        title: project.title,
        description: describeProject(project),
        section: 'Проекты',
        keywords: [project.type, project.language, ...project.tags],
        action: { type: 'route', to: `/projects/${encodeURIComponent(project.id)}` },
      }),
    ),
  ];
}

export function filterCommandPaletteCommands(
  commands: readonly CommandPaletteCommand[],
  query: string,
): CommandPaletteCommand[] {
  const normalizedQuery = normalize(query);

  if (normalizedQuery.length === 0) {
    return [...commands];
  }

  return commands.filter((command) => {
    const haystack = normalize([
      command.title,
      command.description,
      command.section,
      ...command.keywords,
    ].join(' '));

    return haystack.includes(normalizedQuery);
  });
}

export function getNextCommandIndex(
  commands: readonly CommandPaletteCommand[],
  currentIndex: number,
  delta: 1 | -1,
): number {
  if (commands.length === 0) {
    return -1;
  }

  for (let offset = 1; offset <= commands.length; offset += 1) {
    const candidate = (currentIndex + offset * delta + commands.length) % commands.length;

    if (!commands[candidate]?.disabled) {
      return candidate;
    }
  }

  return -1;
}

function command(input: CommandPaletteCommand): CommandPaletteCommand {
  return input;
}

function describeProject(project: Project): string {
  const tags = project.tags.length === 0 ? 'без тегов' : project.tags.join(', ');

  return `${project.type} · ${project.language} · ${tags}`;
}

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase('ru-RU');
}
```

The test should assert `project:project-1`, not the internal route string.

- [ ] **Step 4: Export the feature**

Create `src/features/command-palette/index.ts`:

```ts
export {
  buildCommandPaletteCommands,
  filterCommandPaletteCommands,
  getNextCommandIndex,
} from './command-palette-model';
export type { CommandPaletteCommand } from './command-palette-model';
```

Task 3 adds the `CommandPalette` export after the component file exists.

- [ ] **Step 5: Run model tests**

Run:

```bash
npm run test -- tests/app/command-palette-model.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/features/command-palette/command-palette-model.ts src/features/command-palette/index.ts tests/app/command-palette-model.test.ts
git commit -m "feat: add command palette model"
```

## Task 3: Build Command Palette Component

**Files:**

- Create: `src/features/command-palette/CommandPalette.tsx`
- Create: `src/features/command-palette/CommandPalette.module.css`
- Modify: `src/features/command-palette/index.ts`
- Modify: `src/shared/i18n/resources.ts`
- Create: `tests/app/command-palette.test.tsx`

- [ ] **Step 1: Write failing component tests**

Create `tests/app/command-palette.test.tsx`:

```tsx
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { useUiStore } from '@app/state';
import { CommandPalette } from '@features/command-palette';
import type { ElectronBridge } from '@shared/lib/electron-api';

const navigate = vi.fn();

function renderPalette({ hasChatScope = true } = {}) {
  return render(
    <QueryClientProvider client={createInfinityQueryClient()}>
      <CommandPalette
        hasChatScope={hasChatScope}
        navigate={navigate}
        onClose={() => useUiStore.getState().closeOverlay()}
        openOverlay={(overlay) => useUiStore.getState().openOverlay(overlay)}
      />
    </QueryClientProvider>,
  );
}

describe('CommandPalette', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUiStore.getState().resetUiState();
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        projects: {
          list: vi.fn().mockResolvedValue([
            {
              id: 'project-1',
              type: 'chat',
              title: 'Личный ассистент',
              language: 'ru',
              nsfw: false,
              tags: ['home'],
              providerId: null,
              chatModelId: null,
              embeddingModelId: null,
              createdAt: '2026-05-20T10:00:00.000Z',
              updatedAt: '2026-05-20T10:00:00.000Z',
              lastOpenedAt: '2026-05-20T10:00:00.000Z',
            },
          ]),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  it('filters commands and opens an overlay with Enter', async () => {
    useUiStore.getState().openOverlay('commandPalette');
    renderPalette();

    fireEvent.change(screen.getByRole('combobox', { name: 'Команда' }), {
      target: { value: 'настройки' },
    });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Команда' }), { key: 'Enter' });

    expect(useUiStore.getState().activeOverlay).toBe('settings');
    expect(useUiStore.getState().commandPaletteQuery).toBe('');
  });

  it('navigates to a project result and closes the palette', async () => {
    useUiStore.getState().openOverlay('commandPalette');
    renderPalette();

    fireEvent.change(screen.getByRole('combobox', { name: 'Команда' }), {
      target: { value: 'ассистент' },
    });
    fireEvent.click(await screen.findByRole('option', { name: /Личный ассистент/i }));

    expect(navigate).toHaveBeenCalledWith('/projects/project-1');
    expect(useUiStore.getState().activeOverlay).toBeNull();
  });

  it('keeps chat-scoped commands disabled outside a chat route', async () => {
    useUiStore.getState().openOverlay('commandPalette');
    renderPalette({ hasChatScope: false });

    expect(await screen.findByRole('option', { name: /Открыть память/i })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('closes on Escape', () => {
    useUiStore.getState().openOverlay('commandPalette');
    renderPalette();

    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Команда' }), { key: 'Escape' });

    expect(useUiStore.getState().activeOverlay).toBeNull();
  });
});
```

- [ ] **Step 2: Run the failing component test**

Run:

```bash
npm run test -- tests/app/command-palette.test.tsx
```

Expected: FAIL because `CommandPalette` is not implemented.

- [ ] **Step 3: Implement the component**

Create `src/features/command-palette/CommandPalette.tsx`:

```tsx
import type { JSX } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileText, FolderOpen, Search, Settings, Sparkles, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { UiOverlay } from '@app/state';
import {
  selectCommandPaletteQuery,
  selectSetCommandPaletteQuery,
  useUiStore,
} from '@app/state';
import { IconButton, ModalSurface, StatusChip, TextInput } from '@shared/ui';
import {
  buildCommandPaletteCommands,
  filterCommandPaletteCommands,
  getNextCommandIndex,
  type CommandPaletteCommand,
} from './command-palette-model';
import styles from './CommandPalette.module.css';

type CommandPaletteProps = {
  readonly hasChatScope: boolean;
  readonly navigate: (to: string) => void;
  readonly onClose: () => void;
  readonly openOverlay: (overlay: UiOverlay) => void;
};

export function CommandPalette({
  hasChatScope,
  navigate,
  onClose,
  openOverlay,
}: CommandPaletteProps): JSX.Element {
  const { t } = useTranslation();
  const query = useUiStore(selectCommandPaletteQuery);
  const setQuery = useUiStore(selectSetCommandPaletteQuery);
  const [activeIndex, setActiveIndex] = useState(0);
  const projectsQuery = useQuery({
    queryKey: ['command-palette', 'projects'],
    queryFn: () => window.infinity.projects.list(),
  });
  const commands = useMemo(
    () =>
      buildCommandPaletteCommands({
        hasChatScope,
        projects: projectsQuery.data ?? [],
      }),
    [hasChatScope, projectsQuery.data],
  );
  const filteredCommands = useMemo(
    () => filterCommandPaletteCommands(commands, query),
    [commands, query],
  );
  const activeCommand = filteredCommands[activeIndex];

  useEffect(() => {
    setActiveIndex(getNextCommandIndex(filteredCommands, -1, 1));
  }, [filteredCommands]);

  function execute(command: CommandPaletteCommand | undefined): void {
    if (!command || command.disabled) {
      return;
    }

    if (command.action.type === 'route') {
      navigate(command.action.to);
      onClose();
      return;
    }

    openOverlay(command.action.overlay);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((current) => getNextCommandIndex(filteredCommands, current, 1));
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((current) => getNextCommandIndex(filteredCommands, current, -1));
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      execute(activeCommand);
    }
  }

  return (
    <div className={styles.backdrop}>
      <ModalSurface
        aria-modal="true"
        className={styles.surface}
        labelledBy="command-palette-title"
        role="dialog"
      >
        <header className={styles.header}>
          <div className={styles.titleBlock}>
            <h2 id="command-palette-title">{t('commandPalette.title')}</h2>
            <span>{t('commandPalette.shortcut')}</span>
          </div>
          <IconButton label={t('commandPalette.close')} onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        </header>
        <label className={styles.searchField}>
          <Search size={17} aria-hidden="true" />
          <TextInput
            aria-label={t('commandPalette.inputLabel')}
            autoFocus
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={handleKeyDown}
            placeholder={t('commandPalette.placeholder')}
            role="combobox"
            value={query}
          />
        </label>
        {projectsQuery.isError ? (
          <StatusChip dotLabel={t('commandPalette.projectLoadError')} tone="warning">
            {t('commandPalette.projectLoadError')}
          </StatusChip>
        ) : null}
        <ol className={styles.results} role="listbox">
          {filteredCommands.map((command, index) => (
            <CommandRow
              command={command}
              key={command.id}
              onExecute={() => execute(command)}
              selected={index === activeIndex}
            />
          ))}
        </ol>
      </ModalSurface>
    </div>
  );
}

function CommandRow({
  command,
  onExecute,
  selected,
}: {
  readonly command: CommandPaletteCommand;
  readonly onExecute: () => void;
  readonly selected: boolean;
}): JSX.Element {
  const Icon = getCommandIcon(command.id);

  return (
    <li
      aria-disabled={command.disabled ? 'true' : undefined}
      aria-selected={selected}
      className={styles.result}
      role="option"
    >
      <button disabled={command.disabled} onClick={onExecute} type="button">
        <Icon size={17} aria-hidden="true" />
        <span className={styles.commandText}>
          <strong>{command.title}</strong>
          <span>{command.disabledReason ?? command.description}</span>
        </span>
        <span className={styles.section}>{command.section}</span>
      </button>
    </li>
  );
}

function getCommandIcon(commandId: string): typeof Settings {
  if (commandId.startsWith('project:') || commandId === 'route:projects') {
    return FolderOpen;
  }

  if (commandId === 'route:new-project') {
    return Sparkles;
  }

  if (commandId.includes('search')) {
    return Search;
  }

  if (commandId.includes('files') || commandId.includes('background')) {
    return FileText;
  }

  return Settings;
}
```

Adjust imports after TypeScript feedback. The command icon return type can be `LucideIcon` from `lucide-react` if the current lucide package exports it.

- [ ] **Step 4: Add CSS**

Create `src/features/command-palette/CommandPalette.module.css` using existing modal colors and spacing:

```css
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: grid;
  place-items: start center;
  padding: 96px 24px 24px;
  background: color-mix(in srgb, var(--color-bg) 54%, transparent);
}

.surface {
  width: min(720px, calc(100vw - 48px));
  max-height: min(680px, calc(100vh - 128px));
  display: grid;
  grid-template-rows: auto auto 1fr;
  gap: 16px;
  overflow: hidden;
}

.header,
.titleBlock,
.searchField,
.result button,
.commandText {
  min-width: 0;
}

.header {
  display: flex;
  align-items: start;
  justify-content: space-between;
  gap: 16px;
}

.titleBlock {
  display: grid;
  gap: 4px;
}

.titleBlock h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 650;
}

.titleBlock span,
.commandText span,
.section {
  color: var(--color-text-muted);
  font-size: 13px;
}

.searchField {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  gap: 10px;
}

.results {
  display: grid;
  gap: 6px;
  min-height: 0;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}

.result button {
  width: 100%;
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid transparent;
  border-radius: 8px;
  color: var(--color-text);
  background: transparent;
  text-align: left;
}

.result[aria-selected='true'] button {
  border-color: var(--color-border-strong);
  background: var(--color-surface-elevated);
}

.result button:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.commandText {
  display: grid;
  gap: 3px;
}

.commandText strong,
.commandText span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.section {
  justify-self: end;
}
```

Use actual token names from `src/shared/theme/tokens.css`. If a token above does not exist, replace it with the closest existing semantic token instead of hardcoding colors.

- [ ] **Step 5: Add i18n labels**

Modify `src/shared/i18n/resources.ts`:

```ts
commandPalette: {
  title: 'Команды',
  shortcut: 'Ctrl+K',
  close: 'Закрыть команды',
  inputLabel: 'Команда',
  placeholder: 'Найти действие или проект...',
  projectLoadError: 'Не удалось загрузить проекты.',
},
```

- [ ] **Step 6: Run component and model tests**

Update `src/features/command-palette/index.ts` before running:

```ts
export { CommandPalette } from './CommandPalette';
export {
  buildCommandPaletteCommands,
  filterCommandPaletteCommands,
  getNextCommandIndex,
} from './command-palette-model';
export type { CommandPaletteCommand } from './command-palette-model';
```

Run:

```bash
npm run test -- tests/app/command-palette-model.test.ts tests/app/command-palette.test.tsx
```

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/features/command-palette src/shared/i18n/resources.ts tests/app/command-palette.test.tsx
git commit -m "feat: add command palette dialog"
```

## Task 4: Add Global Overlay Host And Shell Shortcuts

**Files:**

- Create: `src/app/shell/GlobalOverlayHost.tsx`
- Modify: `src/app/shell/AppShell.tsx`
- Modify: `src/app/shell/TitleBar.tsx`
- Modify: `src/app/shell/TitleBar.module.css`
- Modify: `src/shared/i18n/resources.ts`
- Modify: `tests/app/shell.test.tsx`

- [ ] **Step 1: Write failing shell integration tests**

Add to `tests/app/shell.test.tsx`:

```tsx
it('opens the command palette with Ctrl+K and from the title bar affordance', async () => {
  renderShell();

  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });

  expect(await screen.findByRole('dialog', { name: 'Команды' })).toBeInTheDocument();

  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Команда' }), { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: 'Открыть команды' }));

  expect(await screen.findByRole('dialog', { name: 'Команды' })).toBeInTheDocument();
});

it('opens settings as an overlay from the title bar', async () => {
  renderShell();

  fireEvent.click(await screen.findByRole('button', { name: 'Открыть настройки' }));

  expect(await screen.findByRole('dialog', { name: 'Настройки' })).toBeInTheDocument();
});

it('opens health details as an overlay from the health indicator', async () => {
  renderShell();

  fireEvent.click(await screen.findByRole('button', { name: 'Требуется настройка провайдера' }));

  expect(await screen.findByRole('dialog', { name: 'Состояние приложения' })).toBeInTheDocument();
});

it('opens background jobs from the quiet jobs indicator', async () => {
  renderShell();

  fireEvent.click(await screen.findByRole('button', { name: 'Фоновые задачи' }));

  expect(await screen.findByRole('dialog', { name: 'Фоновые задачи' })).toBeInTheDocument();
});
```

Update the existing "opens health screen from the title bar status indicator" test to assert overlay behavior instead of route navigation. Keep route coverage in `tests/app/routing.test.tsx` or `tests/app/health-screen-backend.test.tsx`.

- [ ] **Step 2: Run the failing shell tests**

Run:

```bash
npm run test -- tests/app/shell.test.tsx
```

Expected: FAIL because global overlays and buttons are not wired.

- [ ] **Step 3: Create `GlobalOverlayHost`**

Create `src/app/shell/GlobalOverlayHost.tsx`:

```tsx
import type { JSX } from 'react';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { selectActiveOverlay, useUiStore } from '@app/state';
import { CommandPalette } from '@features/command-palette';
import { HealthOverlay } from '@features/health/HealthOverlay';
import { JournalOverlay } from '@features/journal';
import { BackgroundJobsOverlay } from '@features/jobs';
import { SettingsOverlay } from '@features/settings/SettingsOverlay';

export function GlobalOverlayHost(): JSX.Element | null {
  const activeOverlay = useUiStore(selectActiveOverlay);
  const closeOverlay = useUiStore((state) => state.closeOverlay);
  const openOverlay = useUiStore((state) => state.openOverlay);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const hasChatScope = isChatSessionPath(pathname);

  if (activeOverlay === 'commandPalette') {
    return (
      <CommandPalette
        hasChatScope={hasChatScope}
        navigate={(to) => void navigate({ to })}
        onClose={closeOverlay}
        openOverlay={openOverlay}
      />
    );
  }

  if (activeOverlay === 'settings') {
    return <SettingsOverlay onClose={closeOverlay} />;
  }

  if (activeOverlay === 'health') {
    return <HealthOverlay onClose={closeOverlay} />;
  }

  if (activeOverlay === 'backgroundJobs') {
    return <BackgroundJobsOverlay onClose={closeOverlay} />;
  }

  if (activeOverlay === 'journal') {
    return <JournalOverlay onClose={closeOverlay} />;
  }

  return null;
}

function isChatSessionPath(pathname: string): boolean {
  return /^\/projects\/[^/]+\/sessions\/[^/]+$/.test(pathname);
}
```

If TanStack Router's `navigate({ to })` type rejects dynamic strings, use:

```ts
void navigate({ to: to as never });
```

Keep that cast isolated in `GlobalOverlayHost`.

- [ ] **Step 4: Render the host in AppShell**

Modify `src/app/shell/AppShell.tsx`:

```tsx
import { GlobalOverlayHost } from './GlobalOverlayHost';

export function AppShell({ children }: AppShellProps): JSX.Element {
  return (
    <div className={styles.shell}>
      <TitleBar />
      <main className={styles.canvas}>{children}</main>
      <GlobalOverlayHost />
    </div>
  );
}
```

Remove direct `JournalOverlay` imports from `AppShell.tsx`.

- [ ] **Step 5: Wire title-bar actions**

Modify `src/app/shell/TitleBar.tsx`:

- Replace the settings `Link` with an `IconButton` that calls `openOverlay('settings')`.
- Replace the health `Link` with an `IconButton` or `button` that calls `openOverlay('health')`.
- Replace the center static `<kbd>` with a button that calls `openOverlay('commandPalette')`.
- Add a quiet jobs icon button that calls `openOverlay('backgroundJobs')`.
- Add a global `Ctrl+K`/`Meta+K` keydown effect.

Implementation shape:

```tsx
import { Activity, BookOpenText, Circle, ListChecks, Maximize2, Minimize2, PanelTop, Search, Settings, X } from 'lucide-react';

useEffect(() => {
  function handleKeyDown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase('ru-RU') === 'k') {
      event.preventDefault();
      openOverlay('commandPalette');
    }
  }

  window.addEventListener('keydown', handleKeyDown);

  return () => window.removeEventListener('keydown', handleKeyDown);
}, [openOverlay]);
```

For the health control:

```tsx
<IconButton
  className={styles.healthButton}
  label={t(healthDot.labelKey)}
  onClick={() => openOverlay('health')}
>
  <StatusDot aria-hidden="true" label="" title="" tone={healthDot.tone} />
</IconButton>
```

For Ctrl+K:

```tsx
<button
  className={styles.commandButton}
  onClick={() => openOverlay('commandPalette')}
  type="button"
  aria-label={t('titleBar.openCommandPalette')}
>
  <Search size={15} aria-hidden="true" />
  <kbd>{t('titleBar.commandPalette')}</kbd>
</button>
```

For jobs:

```tsx
<IconButton
  className={styles.jobsButton}
  label={t('titleBar.backgroundJobs')}
  onClick={() => openOverlay('backgroundJobs')}
>
  <ListChecks size={16} aria-hidden="true" />
</IconButton>
```

Do not remove `/health` or `/settings` routes.

- [ ] **Step 6: Update title-bar CSS**

Modify `src/app/shell/TitleBar.module.css` so `.commandButton`, `.healthButton`, `.jobsButton` have fixed heights, icon alignment and no layout shift. Keep text inside the Ctrl+K control short and non-overlapping:

```css
.commandButton {
  display: inline-grid;
  grid-template-columns: auto auto;
  align-items: center;
  gap: 8px;
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  color: var(--color-text-muted);
  background: transparent;
}

.commandButton:hover,
.commandButton:focus-visible {
  color: var(--color-text);
  border-color: var(--color-border-strong);
  background: var(--color-surface-elevated);
}

.healthButton,
.jobsButton {
  width: 32px;
  height: 32px;
}
```

Use actual token names from `tokens.css`.

- [ ] **Step 7: Add i18n labels**

Modify `src/shared/i18n/resources.ts`:

```ts
titleBar: {
  // existing keys
  openCommandPalette: 'Открыть команды',
  backgroundJobs: 'Фоновые задачи',
}
```

- [ ] **Step 8: Run shell tests**

Run:

```bash
npm run test -- tests/app/shell.test.tsx
```

Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add src/app/shell src/shared/i18n/resources.ts tests/app/shell.test.tsx
git commit -m "feat: wire global overlay host"
```

## Task 5: Refactor Settings Into Reusable Surface And Overlay

**Files:**

- Create: `src/features/settings/SettingsSurface.tsx`
- Create: `src/features/settings/SettingsOverlay.tsx`
- Create: `src/features/settings/settings-visibility.ts`
- Create: `src/features/settings/settings-panels.tsx`
- Modify: `src/features/settings/SettingsScreen.tsx`
- Modify: `src/features/settings/SettingsScreen.module.css`
- Create: `src/features/settings/index.ts`
- Modify: `src/shared/i18n/resources.ts`
- Modify: `tests/app/settings-state.test.tsx`
- Create: `tests/app/settings-surface.test.tsx`

- [ ] **Step 1: Write visibility helper tests**

Add to `tests/app/settings-surface.test.tsx`:

```tsx
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { useUiStore } from '@app/state';
import { SettingsSurface } from '@features/settings/SettingsSurface';
import { isVisibleInSettingsMode } from '@features/settings/settings-visibility';
import type { ElectronBridge } from '@shared/lib/electron-api';

describe('settings visibility', () => {
  it('shows basic rows in every mode and gates advanced/expert rows', () => {
    expect(isVisibleInSettingsMode('basic', 'basic')).toBe(true);
    expect(isVisibleInSettingsMode('advanced', 'basic')).toBe(false);
    expect(isVisibleInSettingsMode('advanced', 'advanced')).toBe(true);
    expect(isVisibleInSettingsMode('expert', 'advanced')).toBe(false);
    expect(isVisibleInSettingsMode('expert', 'expert')).toBe(true);
  });
});

describe('SettingsSurface', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUiStore.getState().resetUiState();
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        appSettings: {
          get: vi.fn().mockResolvedValue({ key: 'theme', value: 'infinity-dark' }),
          set: vi.fn().mockImplementation(async (input) => ({ key: input.key, value: input.value })),
        },
        health: {
          get: vi.fn().mockResolvedValue({
            overall: 'warning',
            database: { status: 'ok' },
            qdrant: { status: 'ok' },
            fileVault: { status: 'ok' },
            backgroundJobs: { active: 0 },
            providers: { configured: true, count: 1, enabledCount: 1 },
            models: { chatConfigured: true, chatCount: 1 },
            embeddings: { configured: false, count: 0 },
            vision: { available: false, count: 0 },
          }),
        },
        providers: {
          list: vi.fn().mockResolvedValue([
            {
              id: 'provider-1',
              name: 'Local LM Studio',
              kind: 'openai-compatible',
              baseUrl: 'http://127.0.0.1:1234/v1',
              enabled: true,
              settings: { apiKey: 'secret-key' },
              createdAt: '2026-05-20T10:00:00.000Z',
              updatedAt: '2026-05-20T10:00:00.000Z',
            },
          ]),
          listModels: vi.fn().mockResolvedValue([
            {
              id: 'model-1',
              providerId: 'provider-1',
              name: 'local-chat',
              modelType: 'chat',
              contextWindow: 4096,
              supportsStreaming: true,
              supportsVision: false,
              supportsEmbeddings: false,
              createdAt: '2026-05-20T10:00:00.000Z',
              updatedAt: '2026-05-20T10:00:00.000Z',
            },
          ]),
          probeOpenAiCompatible: vi.fn(),
          saveOpenAiCompatible: vi.fn(),
          syncModels: vi.fn().mockResolvedValue([]),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  it('renders settings as a dialog-capable surface and switches tabs', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Настройки' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Провайдеры' }));

    expect(await screen.findByText('Local LM Studio')).toBeInTheDocument();
  });

  it('does not render provider secrets from provider settings json', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Провайдеры' }));

    await waitFor(() => expect(window.infinity.providers.list).toHaveBeenCalled());
    expect(screen.queryByText('secret-key')).not.toBeInTheDocument();
  });

  it('stores settings mode in the app UI store and reveals expert rows only in expert mode', () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    expect(screen.queryByText('Журнал диагностики')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Expert' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Эксперт' }));

    expect(useUiStore.getState().settingsMode).toBe('expert');
    expect(screen.getByText('Журнал диагностики')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run failing settings tests**

Run:

```bash
npm run test -- tests/app/settings-surface.test.tsx tests/app/settings-state.test.tsx
```

Expected: FAIL because shared settings surface and visibility helper do not exist.

- [ ] **Step 3: Implement visibility helper**

Create `src/features/settings/settings-visibility.ts`:

```ts
import type { SettingsMode } from '@app/state';

const modeRank: Record<SettingsMode, number> = {
  basic: 0,
  advanced: 1,
  expert: 2,
};

export function isVisibleInSettingsMode(
  minimumMode: SettingsMode,
  currentMode: SettingsMode,
): boolean {
  return modeRank[currentMode] >= modeRank[minimumMode];
}
```

- [ ] **Step 4: Implement reusable settings panels**

Create `src/features/settings/settings-panels.tsx`.

The file should export:

```ts
export type SettingsTabId = 'general' | 'providers' | 'models' | 'memory' | 'interface' | 'expert';
export const settingsTabs: readonly SettingsTabDefinition[];
export function SettingsPanel(props: SettingsPanelProps): JSX.Element;
```

Use these row responsibilities:

- `general`: language, theme, settings mode, startup health check, local data status.
- `providers`: provider list from `providers:list`, no API keys rendered, external providers marked with calm warning chip, OpenAI-compatible save/probe form visible from Advanced mode.
- `models`: models grouped by provider via `providers:listModels`, sync action via `providers:syncModels`.
- `memory`: memory enabled policy text, embeddings status from `health:get`, memory review entry as a disabled row when no chat session is active.
- `interface`: locale/theme rows and theme save through `appSettings.set({ key: 'theme', value })`.
- `expert`: diagnostics links/actions, journal entry, raw background-job overlay entry, and no secrets.

Concrete helper shape:

```tsx
export type SettingsPanelProps = {
  readonly activeTab: SettingsTabId;
  readonly currentMode: SettingsMode;
  readonly onOpenOverlay: (overlay: UiOverlay) => void;
};
```

Use TanStack Query inside panels for canonical async data:

```tsx
const providersQuery = useQuery({
  queryKey: ['settings', 'providers'],
  queryFn: () => window.infinity.providers.list(),
});
```

For model queries, only call `providers:listModels` after providers load:

```tsx
const modelsQuery = useQuery({
  queryKey: ['settings', 'models', providerIds],
  queryFn: async () => {
    const modelGroups = await Promise.all(
      providers.map(async (provider) => ({
        provider,
        models: await window.infinity.providers.listModels({ providerId: provider.id }),
      })),
    );

    return modelGroups;
  },
  enabled: providers.length > 0,
});
```

When displaying provider rows, render only `name`, `kind`, sanitized `baseUrl`, `enabled`, created/updated dates, provider location if derivable, and model counts. Never render `provider.settings` directly.

- [ ] **Step 5: Implement `SettingsSurface` and `SettingsOverlay`**

Create `src/features/settings/SettingsSurface.tsx`:

```tsx
import type { JSX } from 'react';
import { useState } from 'react';
import { Brain, Database, Globe2, Palette, Plug, SlidersHorizontal, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  isSettingsMode,
  selectSetSettingsMode,
  selectSettingsMode,
  useUiStore,
  type UiOverlay,
} from '@app/state';
import { Button, IconButton, ModalSurface, SegmentedControl } from '@shared/ui';
import { SettingsPanel, settingsTabs, type SettingsTabId } from './settings-panels';
import styles from './SettingsScreen.module.css';

type SettingsSurfaceProps = {
  readonly onClose?: () => void;
  readonly onOpenOverlay?: (overlay: UiOverlay) => void;
};

export function SettingsSurface({ onClose, onOpenOverlay = () => undefined }: SettingsSurfaceProps): JSX.Element {
  const { t } = useTranslation();
  const mode = useUiStore(selectSettingsMode);
  const setMode = useUiStore(selectSetSettingsMode);
  const [activeTab, setActiveTab] = useState<SettingsTabId>('general');

  function handleModeSelect(value: string): void {
    if (isSettingsMode(value)) {
      setMode(value);
    }
  }

  return (
    <ModalSurface
      aria-modal={onClose ? 'true' : undefined}
      className={styles.surface}
      labelledBy="settings-title"
      role={onClose ? 'dialog' : undefined}
    >
      <header className={styles.header}>
        <h1 id="settings-title">{t('routes.settings.title')}</h1>
        {onClose ? (
          <IconButton label={t('routes.settings.close')} onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        ) : null}
      </header>
      <nav className={styles.tabs} aria-label={t('routes.settings.title')} role="tablist">
        {settingsTabs.map((tab) => {
          const Icon = tab.icon;
          const isSelected = tab.id === activeTab;

          return (
            <button
              aria-selected={isSelected}
              className={styles.tab}
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              role="tab"
              tabIndex={isSelected ? 0 : -1}
              type="button"
            >
              <Icon size={18} aria-hidden="true" />
              {t(tab.translationKey)}
            </button>
          );
        })}
      </nav>
      <div className={styles.modeRow}>
        <span>{t('routes.settings.mode')}</span>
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
      </div>
      <SettingsPanel activeTab={activeTab} currentMode={mode} onOpenOverlay={onOpenOverlay} />
      <footer className={styles.footer}>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button onClick={onClose} variant="primary">{t('common.done')}</Button>
      </footer>
    </ModalSurface>
  );
}
```

Remove unused lucide imports after real implementation. Keep icons in `settingsTabs`, not duplicated in this file.

Create `src/features/settings/SettingsOverlay.tsx`:

```tsx
import type { JSX } from 'react';
import { useUiStore } from '@app/state';
import { SettingsSurface } from './SettingsSurface';
import styles from './SettingsScreen.module.css';

type SettingsOverlayProps = {
  readonly onClose: () => void;
};

export function SettingsOverlay({ onClose }: SettingsOverlayProps): JSX.Element {
  const openOverlay = useUiStore((state) => state.openOverlay);

  return (
    <div className={styles.backdrop}>
      <SettingsSurface onClose={onClose} onOpenOverlay={openOverlay} />
    </div>
  );
}
```

Modify `src/features/settings/SettingsScreen.tsx`:

```tsx
import type { JSX } from 'react';
import { SettingsSurface } from './SettingsSurface';
import styles from './SettingsScreen.module.css';

export function SettingsScreen(): JSX.Element {
  return (
    <div className={styles.screen}>
      <SettingsSurface />
    </div>
  );
}
```

Create `src/features/settings/index.ts`:

```ts
export { SettingsOverlay } from './SettingsOverlay';
export { SettingsScreen } from './SettingsScreen';
export { SettingsSurface } from './SettingsSurface';
export { isVisibleInSettingsMode } from './settings-visibility';
```

- [ ] **Step 6: Update CSS**

Modify `src/features/settings/SettingsScreen.module.css`:

- Add `.backdrop` fixed overlay styles matching other overlays.
- Keep `.screen` for `/settings` direct route.
- Ensure `.surface` width is `min(980px, calc(100vw - 48px))`.
- Ensure rows use stable two-column layout and do not overflow on narrow widths.
- Keep tabs horizontal with overflow-safe labels.
- Avoid nested card styling. Use rows, separators and calm status chips.

CSS shape:

```css
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 35;
  display: grid;
  place-items: center;
  padding: 24px;
  background: color-mix(in srgb, var(--color-bg) 58%, transparent);
}

.surface {
  width: min(980px, calc(100vw - 48px));
  max-height: min(760px, calc(100vh - 64px));
  display: grid;
  grid-template-rows: auto auto auto 1fr auto;
  gap: 18px;
  overflow: hidden;
}

.panel {
  min-height: 0;
  overflow-y: auto;
}

.row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(220px, 360px);
  gap: 18px;
  align-items: center;
  padding: 14px 0;
  border-top: 1px solid var(--color-border);
}
```

Replace token names with actual theme tokens where needed.

- [ ] **Step 7: Add i18n labels**

Modify `src/shared/i18n/resources.ts` under `routes.settings`:

```ts
close: 'Закрыть настройки',
startupHealth: 'Проверка состояния при запуске',
startupHealthDescription: 'Проверять провайдеры и индексацию при старте',
providersLoading: 'Загружаем провайдеры...',
providersEmpty: 'Провайдеры пока не настроены',
providersLoadError: 'Не удалось загрузить провайдеры.',
providerExternal: 'Внешний провайдер',
providerLocal: 'Локальный провайдер',
providerSyncModels: 'Синхронизировать модели',
providerSyncError: 'Не удалось синхронизировать модели.',
modelsLoading: 'Загружаем модели...',
modelsEmpty: 'Модели пока не синхронизированы',
modelsLoadError: 'Не удалось загрузить модели.',
memoryReviewPolicy: 'Кандидаты памяти требуют подтверждения',
embeddingsStatus: 'Embeddings runtime',
openMemory: 'Открыть память текущей сессии',
openJobs: 'Открыть фоновые задачи',
openJournal: 'Журнал диагностики',
```

Keep labels short in UI rows.

- [ ] **Step 8: Run settings tests**

Run:

```bash
npm run test -- tests/app/settings-surface.test.tsx tests/app/settings-state.test.tsx
```

Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add src/features/settings src/shared/i18n/resources.ts tests/app/settings-surface.test.tsx tests/app/settings-state.test.tsx
git commit -m "feat: expand settings modal"
```

## Task 6: Add Health And Background Jobs Overlays

**Files:**

- Create: `src/features/health/HealthOverlay.tsx`
- Modify: `src/features/health/HealthScreen.tsx`
- Modify: `src/features/health/HealthScreen.module.css`
- Create: `src/features/jobs/BackgroundJobsOverlay.tsx`
- Create: `src/features/jobs/BackgroundJobsOverlay.module.css`
- Create: `src/features/jobs/background-jobs-model.ts`
- Create: `src/features/jobs/jobs-query-keys.ts`
- Create: `src/features/jobs/index.ts`
- Modify: `src/shared/i18n/resources.ts`
- Create: `tests/app/background-jobs-model.test.ts`
- Create: `tests/app/health-jobs-overlays.test.tsx`

- [ ] **Step 1: Write model tests for job formatting**

Create `tests/app/background-jobs-model.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  formatJobProgress,
  getJobStatusTone,
  sortBackgroundJobs,
} from '@features/jobs/background-jobs-model';

type Job = IpcResponse<'jobs:listActive'>[number];

function job(overrides: Partial<Job> = {}): Job {
  return {
    id: 'job-1',
    type: 'file.ingest',
    status: 'running',
    scopeType: 'file',
    projectId: 'project-1',
    sessionId: 'session-1',
    fileId: 'file-1',
    progress: 0.42,
    userStatus: 'Индексируем файл',
    details: {},
    error: null,
    createdAt: '2026-05-20T10:00:00.000Z',
    updatedAt: '2026-05-20T10:01:00.000Z',
    startedAt: '2026-05-20T10:00:10.000Z',
    finishedAt: null,
    ...overrides,
  };
}

describe('background jobs model', () => {
  it('formats progress as a rounded percent', () => {
    expect(formatJobProgress(job())).toBe('42%');
    expect(formatJobProgress(job({ progress: 1 }))).toBe('100%');
  });

  it('maps status to calm tones', () => {
    expect(getJobStatusTone('running')).toBe('info');
    expect(getJobStatusTone('queued')).toBe('warning');
    expect(getJobStatusTone('failed')).toBe('danger');
  });

  it('sorts running jobs before queued jobs and newest first inside status groups', () => {
    expect(
      sortBackgroundJobs([
        job({ id: 'queued', status: 'queued', updatedAt: '2026-05-20T10:05:00.000Z' }),
        job({ id: 'running-old', status: 'running', updatedAt: '2026-05-20T10:00:00.000Z' }),
        job({ id: 'running-new', status: 'running', updatedAt: '2026-05-20T10:03:00.000Z' }),
      ]).map((item) => item.id),
    ).toEqual(['running-new', 'running-old', 'queued']);
  });
});
```

- [ ] **Step 2: Write overlay tests**

Create `tests/app/health-jobs-overlays.test.tsx`:

```tsx
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { HealthOverlay } from '@features/health/HealthOverlay';
import { BackgroundJobsOverlay } from '@features/jobs';
import type { ElectronBridge } from '@shared/lib/electron-api';

describe('health and jobs overlays', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        health: {
          get: vi.fn().mockResolvedValue({
            overall: 'warning',
            database: { status: 'ok' },
            qdrant: { status: 'ok' },
            fileVault: { status: 'ok' },
            backgroundJobs: { active: 1 },
            providers: { configured: true, count: 1, enabledCount: 1 },
            models: { chatConfigured: true, chatCount: 1 },
            embeddings: { configured: false, count: 0 },
            vision: { available: false, count: 0 },
          }),
        },
        jobs: {
          listActive: vi.fn().mockResolvedValue([
            {
              id: 'job-1',
              type: 'file.ingest',
              status: 'running',
              scopeType: 'file',
              projectId: 'project-1',
              sessionId: 'session-1',
              fileId: 'file-1',
              progress: 0.5,
              userStatus: 'Индексируем файл',
              details: { storageKey: 'hidden' },
              error: null,
              createdAt: '2026-05-20T10:00:00.000Z',
              updatedAt: '2026-05-20T10:01:00.000Z',
              startedAt: '2026-05-20T10:00:10.000Z',
              finishedAt: null,
            },
          ]),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  it('renders health details as a dialog', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <HealthOverlay onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('dialog', { name: 'Состояние приложения' })).toBeInTheDocument();
    expect(screen.getByText(/Postgres/)).toBeInTheDocument();
  });

  it('renders active background jobs without leaking backend details', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <BackgroundJobsOverlay onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('dialog', { name: 'Фоновые задачи' })).toBeInTheDocument();
    expect(screen.getByText('Индексируем файл')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.queryByText('hidden')).not.toBeInTheDocument();
  });
});
```

- [ ] **Step 3: Run failing tests**

Run:

```bash
npm run test -- tests/app/background-jobs-model.test.ts tests/app/health-jobs-overlays.test.tsx
```

Expected: FAIL because jobs feature and health overlay do not exist.

- [ ] **Step 4: Extract reusable health content**

Modify `src/features/health/HealthScreen.tsx`:

- Keep `HealthScreen` route behavior.
- Export a reusable `HealthStatusContent` component that loads health and jobs and renders the current `HealthDetails`.
- Allow `HealthStatusContent` to receive `compact?: boolean`.

Implementation shape:

```tsx
export function HealthStatusContent({ onReady }: HealthScreenProps): JSX.Element {
  // move current HealthScreen state/effects here
}

export function HealthScreen({ onReady }: HealthScreenProps): JSX.Element {
  return (
    <div className={styles.screen}>
      <section className={styles.content} aria-labelledby="health-title">
        <HealthStatusContent onReady={onReady} />
      </section>
    </div>
  );
}
```

Create `src/features/health/HealthOverlay.tsx`:

```tsx
import type { JSX } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IconButton, ModalSurface } from '@shared/ui';
import { HealthStatusContent } from './HealthScreen';
import styles from './HealthScreen.module.css';

type HealthOverlayProps = {
  readonly onClose: () => void;
};

export function HealthOverlay({ onClose }: HealthOverlayProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className={styles.backdrop}>
      <ModalSurface
        aria-modal="true"
        className={styles.overlaySurface}
        labelledBy="health-title"
        role="dialog"
      >
        <header className={styles.overlayHeader}>
          <h2 id="health-title">{t('routes.health.title')}</h2>
          <IconButton label={t('routes.health.close')} onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        </header>
        <HealthStatusContent />
      </ModalSurface>
    </div>
  );
}
```

- [ ] **Step 5: Implement jobs model**

Create `src/features/jobs/background-jobs-model.ts`:

```ts
import type { IpcResponse } from '@shared/ipc';
import type { StatusDotTone } from '@shared/ui';

type BackgroundJob = IpcResponse<'jobs:listActive'>[number];

const statusRank: Record<BackgroundJob['status'], number> = {
  running: 0,
  queued: 1,
  failed: 2,
  cancelled: 3,
  succeeded: 4,
};

export function formatJobProgress(job: BackgroundJob): string {
  return `${Math.round(job.progress * 100)}%`;
}

export function getJobStatusTone(status: BackgroundJob['status']): StatusDotTone {
  if (status === 'failed') {
    return 'danger';
  }

  if (status === 'queued') {
    return 'warning';
  }

  return status === 'running' ? 'info' : 'success';
}

export function sortBackgroundJobs(jobs: readonly BackgroundJob[]): BackgroundJob[] {
  return [...jobs].sort((left, right) => {
    const rankDelta = statusRank[left.status] - statusRank[right.status];

    if (rankDelta !== 0) {
      return rankDelta;
    }

    return Date.parse(right.updatedAt) - Date.parse(left.updatedAt);
  });
}
```

Create `src/features/jobs/jobs-query-keys.ts`:

```ts
export const jobsQueryKeys = {
  active: () => ['jobs', 'active'] as const,
};
```

- [ ] **Step 6: Implement `BackgroundJobsOverlay`**

Create `src/features/jobs/BackgroundJobsOverlay.tsx`:

```tsx
import type { JSX } from 'react';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ListChecks, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { IpcResponse } from '@shared/ipc';
import { IconButton, ModalSurface, StatusChip } from '@shared/ui';
import { formatJobProgress, getJobStatusTone, sortBackgroundJobs } from './background-jobs-model';
import { jobsQueryKeys } from './jobs-query-keys';
import styles from './BackgroundJobsOverlay.module.css';

type BackgroundJob = IpcResponse<'jobs:listActive'>[number];

type BackgroundJobsOverlayProps = {
  readonly onClose: () => void;
};

export function BackgroundJobsOverlay({ onClose }: BackgroundJobsOverlayProps): JSX.Element {
  const { t } = useTranslation();
  const jobsQuery = useQuery({
    queryKey: jobsQueryKeys.active(),
    queryFn: () => window.infinity.jobs.listActive(),
    refetchInterval: 1500,
  });
  const jobs = useMemo(() => sortBackgroundJobs(jobsQuery.data ?? []), [jobsQuery.data]);

  return (
    <div className={styles.backdrop}>
      <ModalSurface
        aria-modal="true"
        className={styles.surface}
        labelledBy="jobs-title"
        role="dialog"
      >
        <header className={styles.header}>
          <div className={styles.titleBlock}>
            <h2 id="jobs-title">{t('jobs.title')}</h2>
            <span>{t('jobs.description')}</span>
          </div>
          <IconButton label={t('jobs.close')} onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        </header>
        <JobList isError={jobsQuery.isError} isLoading={jobsQuery.isLoading} jobs={jobs} />
      </ModalSurface>
    </div>
  );
}

function JobList({
  isError,
  isLoading,
  jobs,
}: {
  readonly isError: boolean;
  readonly isLoading: boolean;
  readonly jobs: readonly BackgroundJob[];
}): JSX.Element {
  const { t } = useTranslation();

  if (isLoading) {
    return <p className={styles.quietState}>{t('jobs.loading')}</p>;
  }

  if (isError) {
    return (
      <div className={styles.quietState}>
        <StatusChip dotLabel={t('jobs.loadError')} tone="warning">
          {t('jobs.loadError')}
        </StatusChip>
      </div>
    );
  }

  if (jobs.length === 0) {
    return (
      <div className={styles.emptyState}>
        <ListChecks size={18} aria-hidden="true" />
        <p>{t('jobs.empty')}</p>
      </div>
    );
  }

  return (
    <ol className={styles.list}>
      {jobs.map((job) => (
        <li className={styles.row} key={job.id}>
          <div className={styles.identity}>
            <strong>{job.userStatus}</strong>
            <span>{job.type}</span>
          </div>
          <StatusChip dotLabel={job.status} tone={getJobStatusTone(job.status)}>
            {formatJobProgress(job)}
          </StatusChip>
        </li>
      ))}
    </ol>
  );
}
```

Do not render `job.details` or `job.error` in v1 Basic overlay. Expert diagnostics can link to journal instead of dumping raw payload.

- [ ] **Step 7: Add jobs CSS and exports**

Create `src/features/jobs/BackgroundJobsOverlay.module.css` with the same centered modal/backdrop pattern as memory/files overlays, using rows rather than cards.

Create `src/features/jobs/index.ts`:

```ts
export { BackgroundJobsOverlay } from './BackgroundJobsOverlay';
export { formatJobProgress, getJobStatusTone, sortBackgroundJobs } from './background-jobs-model';
```

- [ ] **Step 8: Add i18n labels**

Modify `src/shared/i18n/resources.ts`:

```ts
jobs: {
  title: 'Фоновые задачи',
  description: 'Текущие задачи индексации, памяти, файлов и синхронизации.',
  close: 'Закрыть фоновые задачи',
  loading: 'Загружаем фоновые задачи...',
  loadError: 'Не удалось загрузить фоновые задачи.',
  empty: 'Активных фоновых задач нет',
},
routes: {
  health: {
    // existing keys
    close: 'Закрыть состояние',
  },
},
```

- [ ] **Step 9: Run overlay tests**

Run:

```bash
npm run test -- tests/app/background-jobs-model.test.ts tests/app/health-jobs-overlays.test.tsx tests/app/health-screen-backend.test.tsx
```

Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add src/features/health src/features/jobs src/shared/i18n/resources.ts tests/app/background-jobs-model.test.ts tests/app/health-jobs-overlays.test.tsx tests/app/health-screen-backend.test.tsx
git commit -m "feat: add health and jobs overlays"
```

## Task 7: Complete Command Palette Execution In The Shell

**Files:**

- Modify: `src/features/command-palette/CommandPalette.tsx`
- Modify: `src/features/command-palette/command-palette-model.ts`
- Modify: `src/app/shell/GlobalOverlayHost.tsx`
- Modify: `tests/app/command-palette.test.tsx`
- Modify: `tests/app/shell.test.tsx`
- Modify: `tests/app/chat-screen.test.tsx` if command-palette actions affect existing scoped overlay tests.

- [ ] **Step 1: Add execution tests for scoped overlays**

Add to `tests/app/shell.test.tsx` a route-specific test using `/projects/project-1/sessions/session-1`:

```tsx
it('opens chat-scoped overlays from command palette while on a session route', async () => {
  renderRoute('/projects/project-1/sessions/session-1');

  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  fireEvent.change(await screen.findByRole('combobox', { name: 'Команда' }), {
    target: { value: 'файлы' },
  });
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Команда' }), { key: 'Enter' });

  expect(await screen.findByRole('dialog', { name: 'Файлы проекта' })).toBeInTheDocument();
});
```

The mock in this test must include the same `messages`, `chatRuntime`, `files`, `memory`, and `jobs` bridge methods used by existing `ChatScreen` tests.

- [ ] **Step 2: Run the focused shell test**

Run:

```bash
npm run test -- tests/app/shell.test.tsx
```

Expected: FAIL until command execution and route scope agree.

- [ ] **Step 3: Fix command route actions**

Ensure project command action uses the project route, not a session route with an empty id:

```ts
action: { type: 'route', to: `/projects/${encodeURIComponent(project.id)}` },
```

This lets `ProjectScreen` reuse its existing redirect to the active/default session.

- [ ] **Step 4: Ensure overlay command execution preserves scoped overlays**

In `CommandPalette.execute`, opening a scoped overlay should call `openOverlay(command.action.overlay)` and not `onClose()` afterward. `openOverlay` itself replaces `commandPalette` with the target overlay and clears the command query.

Use:

```ts
if (command.action.type === 'overlay') {
  openOverlay(command.action.overlay);
  return;
}
```

- [ ] **Step 5: Run command and shell tests**

Run:

```bash
npm run test -- tests/app/command-palette.test.tsx tests/app/shell.test.tsx tests/app/chat-screen.test.tsx
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/features/command-palette src/app/shell/GlobalOverlayHost.tsx tests/app/command-palette.test.tsx tests/app/shell.test.tsx tests/app/chat-screen.test.tsx
git commit -m "feat: execute command palette actions"
```

## Task 8: Visual Polish, Accessibility And Regression Checks

**Files:**

- Modify: `src/app/shell/TitleBar.module.css`
- Modify: `src/features/command-palette/CommandPalette.module.css`
- Modify: `src/features/settings/SettingsScreen.module.css`
- Modify: `src/features/health/HealthScreen.module.css`
- Modify: `src/features/jobs/BackgroundJobsOverlay.module.css`
- Modify: `tests/app/command-palette.test.tsx`
- Modify: `tests/app/settings-surface.test.tsx`
- Modify: `tests/app/health-jobs-overlays.test.tsx`
- Modify: `tests/app/shell.test.tsx`

- [ ] **Step 1: Add CSS regression assertions where useful**

Add focused CSS assertions to `tests/app/shell.test.tsx` or a new `tests/app/overlay-css.test.ts` only for layout rules that are easy to regress:

```ts
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const settingsCss = readFileSync(
  resolve(process.cwd(), 'src/features/settings/SettingsScreen.module.css'),
  'utf8',
);

describe('overlay CSS', () => {
  it('keeps settings as a centered overlay with bounded height', () => {
    expect(settingsCss).toMatch(/\.backdrop\s*{[^}]*place-items:\s*center;/s);
    expect(settingsCss).toMatch(/\.surface\s*{[^}]*max-height:\s*min\(/s);
    expect(settingsCss).not.toMatch(/position:\s*sticky;\s*left:/);
  });
});
```

- [ ] **Step 2: Run CSS/layout-focused tests**

Run:

```bash
npm run test -- tests/app/overlay-css.test.ts tests/app/shell.test.tsx
```

Expected: PASS. If no separate CSS test is created, run the shell/settings overlay tests instead.

- [ ] **Step 3: Manual visual pass in dev**

Run each command separately:

```bash
npm run typecheck
```

Expected: PASS.

```bash
npm run lint
```

Expected: PASS.

```bash
npm run test -- tests/app/ui-store.test.ts tests/app/command-palette-model.test.ts tests/app/command-palette.test.tsx tests/app/settings-surface.test.tsx tests/app/health-jobs-overlays.test.tsx tests/app/background-jobs-model.test.ts tests/app/shell.test.tsx tests/app/chat-screen.test.tsx
```

Expected: PASS.

```bash
npm run build
```

Expected: PASS.

- [ ] **Step 4: Manual Electron verification**

Run:

```bash
npm run dev
```

Manual checks:

- Ctrl+K opens command palette over `/projects`.
- Clicking the Ctrl+K affordance opens the same palette.
- Palette filters by Russian and English keywords.
- Project command opens the project route.
- Settings command opens a centered modal over the current screen.
- Health dot opens health/status overlay, not a full route.
- Jobs indicator opens background jobs overlay.
- On a chat session route, palette commands open search, files and memory overlays.
- Escape closes each overlay.
- `/settings` route still renders settings directly.
- `/health/startup` still redirects after readiness.
- No modal text or controls overlap at desktop width and narrow width around 900 px.
- Settings Basic mode is not visually dominated by Expert diagnostics.
- Provider settings do not show API keys or raw provider settings JSON.

Stop the dev server with `Ctrl+C` after verification.

- [ ] **Step 5: Commit polish**

```bash
git add src/app/shell src/features/command-palette src/features/settings src/features/health src/features/jobs tests/app
git commit -m "test: cover settings and overlay regressions"
```

## Stage Acceptance Checklist

- [ ] Settings open as a centered modal/surface over the current screen.
- [ ] `/settings` direct route still works.
- [ ] Settings sections exist: `Общие`, `Провайдеры`, `Модели`, `Память`, `Интерфейс`, `Эксперт`.
- [ ] Basic/Advanced/Expert visibility is implemented through `settingsMode` in the app UI store.
- [ ] Basic mode shows safe, understandable rows and does not expose expert diagnostics.
- [ ] Provider/model settings use typed IPC and TanStack Query; no secrets are rendered.
- [ ] Ctrl+K opens command palette from anywhere inside the app shell.
- [ ] Title-bar Ctrl+K affordance opens command palette.
- [ ] Command palette supports open project, create project, settings, memory, files, message search, health and background jobs.
- [ ] Chat-scoped commands are disabled outside `/projects/:projectId/sessions/:sessionId`.
- [ ] Health/status details open as overlay from the title-bar status indicator.
- [ ] Background jobs open as overlay from a quiet title-bar indicator.
- [ ] Active overlay, command palette query and settings visibility mode live in `src/app/state/ui-store.ts`.
- [ ] Canonical projects, providers, models, health and jobs remain outside Zustand.
- [ ] No permanent sidebar, right panel, dashboard metrics grid or decorative hero UI is added.
- [ ] `npm run typecheck`, `npm run lint`, `npm run test`, and `npm run build` pass.

## Risks And Mitigations

- Risk: command palette becomes a second navigation system with too many actions.
  Mitigation: Stage 11 command set is limited to the rough-plan actions and current projects. No low-level model/provider commands are added to palette.

- Risk: settings becomes an admin panel.
  Mitigation: use tabs inside the centered modal, row-based layout, Basic/Advanced/Expert filtering and no persistent side panels.

- Risk: provider settings leak secrets.
  Mitigation: never render `provider.settings` directly; tests assert a mock `apiKey` is absent.

- Risk: global overlay host conflicts with chat-scoped overlays.
  Mitigation: keep `search`, `files`, and `memory` rendering in `ChatScreen`; command palette only switches `activeOverlay` to those keys when current route is a chat session.

- Risk: route behavior breaks startup flows.
  Mitigation: keep `/health`, `/health/startup`, and `/settings` routes; only title-bar interactions switch from route links to overlays.

## Self-Review Notes

- Spec coverage: the tasks cover settings modal, six settings sections, Basic/Advanced/Expert visibility, Ctrl+K command palette, health overlay, jobs overlay, quiet title-bar indicators, Zustand ownership and final verification.
- Backend baseline: the plan uses existing Postgres-backed IPC services and does not add migrations or new persistence.
- Placeholder scan: file paths, commands, tests, component names, helper names, i18n labels, acceptance checks and commit messages are concrete.
- Type consistency: overlay keys match `UiOverlay`; settings modes match `SettingsMode`; IPC channel names match `src/shared/ipc/contracts.ts`.
