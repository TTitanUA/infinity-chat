# Stage 5: Projects Screen And Create Project Wizard Implementation Plan

> **Post-migration status:** HISTORICAL. This plan was written before the Docker/Postgres/Qdrant/file-vault cutover. Do not execute it task-by-task. Use it only as UX/product context together with `00plans/v1-rough-implementation-plan.md` and `00plans/v1-stages-0-8-post-migration-audit-and-rewrite-plan.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** реализовать backend-driven экран проектов и Create Project wizard, который полноценно создает `Chat`-проект, создает default session и открывает созданную сессию.

**Architecture:** SQLite остается canonical state для проектов, сессий, provider/model selection и project settings; renderer получает данные через typed preload IPC. Projects screen держит только локальные filter/search состояния в React state. Create Project wizard держит локальное состояние шагов и формы в компоненте/feature helpers, а создание `Chat`-проекта выполняется одним backend service method `projects:createChat`, чтобы renderer не собирал доменный сценарий из нескольких IPC-вызовов.

**Tech Stack:** Electron, React, TypeScript, TanStack Router, CSS Modules, CSS custom properties, i18next/react-i18next, Zod, SQLite/Kysely, Vitest, React Testing Library, npm.

---

## Sources And Current State

- Stage source: `00plans/v1-rough-implementation-plan.md`, раздел `Stage 5: Projects screen и Create Project wizard`.
- Development rules: `00docs/development-rules-v1.md`.
- Product source: `00docs/concept-v1.md`, разделы `Project`, `Session`, `Создание проекта`, `Chat v1 как первый фокус`.
- Technical source: `00docs/technical-spec-v1.md`, разделы `Routing`, `State management`, `IPC`, `База данных`, `AI providers`.
- Design source: `00docs/design-v1.md`, разделы `Экран проектов`, `Проектирование будущих экранов`, `Модалки и overlays`.
- Visual reference: `00docs/ui-ref/projects.png`.
- Existing Projects UI placeholder:
  - `src/features/projects/ProjectsScreen.tsx`;
  - `src/features/projects/ProjectsScreen.module.css`;
  - `tests/app/projects-screen.test.tsx`.
- Existing New Project placeholder:
  - `src/features/projects/NewProjectScreen.tsx`;
  - `src/features/projects/NewProjectScreen.module.css`.
- Existing project/session routes:
  - `src/app/routing/routes.tsx`;
  - `src/app/routing/routePaths.ts`.
- Existing typed IPC/services:
  - `src/shared/ipc/contracts.ts`;
  - `src/shared/lib/electron-api.ts`;
  - `src/preload/index.ts`;
  - `src/main/ipc/register-ipc-handlers.ts`;
  - `src/main/services/projects-service.ts`;
  - `src/main/services/sessions-service.ts`;
  - `src/main/db/repositories/projects.ts`;
  - `src/main/db/repositories/sessions.ts`.

## Stage Decisions

- Stage 5 implements full creation only for `Chat`. `AI Interactive Story` and `AI Roleplay` are visible as future/limited disabled choices in the wizard, not hidden.
- Stage 5 adds `projects:createChat` instead of making renderer call `projects:create`, `sessions:create` and `projects:get` manually. This keeps the user scenario in backend services and lets the renderer navigate from one typed result.
- Existing generic `projects:create` remains available for low-level service tests and future internal usage. It does not silently create sessions.
- `projects:createChat` returns `{ project, defaultSession }`. The created project is marked opened before returning, so Projects screen can show a human-readable `lastOpenedAt`.
- Stage 5 does not install TanStack Query or React Hook Form. Existing code has no dependency on either package; direct bridge calls plus local React state are enough for this stage. If async state grows past list/wizard calls, TanStack Query should be introduced as its own focused plan.
- Stage 5 does not implement real OpenAI-compatible provider setup, API keys or model sync. It lists providers/models already present in SQLite, including the Stage 4 mock provider if setup used `providerMode: 'mock'`.
- Provider/model selection is Basic-first:
  - "Настроить позже" is always available.
  - enabled providers are selectable.
  - chat model defaults to the first `modelType === 'chat'` model for the selected provider.
  - embedding model defaults to the first model with `modelType === 'embedding'` or `supportsEmbeddings`.
  - if a selected provider kind is not `mock`, wizard shows a calm external-provider notice.
- Chat type settings are intentionally minimal: memory enabled and file attachments enabled. These are stored in `projects.settings_json` as versioned wizard settings, but Stage 5 does not build memory/files behavior yet.
- Zustand is not used in Stage 5. Search query, selected filter, advanced filter visibility and wizard form state are local to the relevant route components.
- Projects screen follows `00docs/ui-ref/projects.png`: centered list, no permanent sidebar, no dashboard grid, one primary `Новый проект` action, search and compact filters above rows, NSFW as a calm row badge.

## File Structure

- Modify: `src/shared/ipc/contracts.ts` - add `projects:createChat` input/output schemas.
- Modify: `src/shared/lib/electron-api.ts` - add `ProjectsBridge.createChat`.
- Modify: `src/preload/index.ts` - expose `projects.createChat`.
- Modify: `src/main/ipc/register-ipc-handlers.ts` - register `projects:createChat`.
- Modify: `src/main/services/projects-service.ts` - add `createChat()` orchestration.
- Modify: `src/main/services/index.ts` only if service constructor signature changes.
- Create: `src/features/projects/project-list-model.ts` - pure formatting/filter/status helpers for Projects screen.
- Create: `src/features/projects/new-project-wizard-model.ts` - pure helpers for tags, wizard validation and provider/model defaults.
- Modify: `src/features/projects/ProjectsScreen.tsx` - load projects through bridge, render real list, search/filter/advanced filters.
- Modify: `src/features/projects/ProjectsScreen.module.css` - match reference layout with responsive list rows.
- Modify: `src/features/projects/NewProjectScreen.tsx` - implement Create Project wizard.
- Modify: `src/features/projects/NewProjectScreen.module.css` - centered wizard surface and compact controls.
- Modify: `src/shared/i18n/resources.ts` - add projects/wizard/status/validation copy.
- Modify: `tests/shared/ipc-contracts.test.ts`.
- Modify: `tests/preload/domain-api.test.ts`.
- Modify: `tests/main/ipc/register-ipc-handlers.test.ts`.
- Modify: `tests/main/services/backend-services.test.ts`.
- Create: `tests/app/project-list-model.test.ts`.
- Create: `tests/app/new-project-wizard-model.test.ts`.
- Modify: `tests/app/projects-screen.test.tsx`.
- Create: `tests/app/new-project-screen.test.tsx`.
- Modify: `tests/app/routing.test.tsx`.
- Modify: `00plans/v1-rough-implementation-plan.md` - add Stage 5 detailed plan link.

## IPC Surface

Add this channel:

```ts
'projects:createChat': {
  input: createChatProjectInputSchema,
  output: createChatProjectResultSchema,
},
```

Bridge shape:

```ts
export type ProjectsBridge = {
  readonly list: () => Promise<IpcResponse<'projects:list'>>;
  readonly get: (input: IpcRequest<'projects:get'>) => Promise<IpcResponse<'projects:get'>>;
  readonly create: (
    input: IpcRequest<'projects:create'>,
  ) => Promise<IpcResponse<'projects:create'>>;
  readonly createChat: (
    input: IpcRequest<'projects:createChat'>,
  ) => Promise<IpcResponse<'projects:createChat'>>;
};
```

Input:

```ts
export type CreateChatProjectInput = {
  readonly title: string;
  readonly language?: 'ru';
  readonly nsfw?: boolean;
  readonly tags?: readonly string[];
  readonly providerId?: string | null;
  readonly chatModelId?: string | null;
  readonly embeddingModelId?: string | null;
  readonly settings?: {
    readonly memoryEnabled?: boolean;
    readonly filesEnabled?: boolean;
  };
};
```

Output:

```ts
export type CreateChatProjectResult = {
  readonly project: IpcResponse<'projects:get'>;
  readonly defaultSession: IpcResponse<'sessions:get'>;
};
```

## Task 1: Preflight And Baseline

**Files:**

- Read: `AGENTS.md`
- Read: `00docs/development-rules-v1.md`
- Read: `00docs/concept-v1.md`
- Read: `00docs/technical-spec-v1.md`
- Read: `00docs/design-v1.md`
- Read: `00plans/v1-rough-implementation-plan.md`
- Verify: `src/features/projects/ProjectsScreen.tsx`
- Verify: `src/features/projects/NewProjectScreen.tsx`
- Verify: `src/shared/ipc/contracts.ts`

- [ ] **Step 1: Confirm working directory**

Run:

```powershell
Get-Location
```

Expected: `F:\projects\infinity-chat`.

- [ ] **Step 2: Inspect worktree state before editing**

Run:

```powershell
git status --short
```

Expected: no unrelated user edits. If unrelated edits exist, preserve them and do not reformat those files.

- [ ] **Step 3: Create the implementation branch**

Run:

```powershell
git checkout -b codex/v1-stage-5-projects-create-wizard
```

Expected: branch `codex/v1-stage-5-projects-create-wizard` is created. If it already exists, run:

```powershell
git switch codex/v1-stage-5-projects-create-wizard
```

- [ ] **Step 4: Read required project instructions**

Run each command from `F:\projects\infinity-chat`:

```powershell
Get-Content -Raw -Encoding UTF8 AGENTS.md
Get-Content -Raw -Encoding UTF8 00docs\development-rules-v1.md
Get-Content -Raw -Encoding UTF8 00docs\concept-v1.md
Get-Content -Raw -Encoding UTF8 00docs\technical-spec-v1.md
Get-Content -Raw -Encoding UTF8 00docs\design-v1.md
Get-Content -Raw -Encoding UTF8 00plans\v1-rough-implementation-plan.md
```

Expected: instructions confirm typed IPC, SQLite canonical state, renderer security boundary, projects in SQLite, no permanent sidebars, no dashboard grid, `ru` locale and final verification with `typecheck`, `lint`, `test`, and `build`.

- [ ] **Step 5: Run baseline checks**

Run:

```powershell
npm run typecheck
npm run test
```

Expected: current Stage 0-4 source typechecks and tests pass before Stage 5 edits.

## Task 2: Shared `projects:createChat` Contract And Bridge

**Files:**

- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Test: `tests/shared/ipc-contracts.test.ts`
- Test: `tests/preload/domain-api.test.ts`
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`

- [ ] **Step 1: Extend shared IPC contract tests**

Modify `tests/shared/ipc-contracts.test.ts`:

```ts
it('knows the Stage 5 create Chat project channel', () => {
  expect(isIpcChannel('projects:createChat')).toBe(true);
});

it('validates create Chat project payloads', () => {
  const payload = {
    title: 'Личный ассистент',
    tags: ['работа', 'продуктивность'],
    providerId: null,
    chatModelId: null,
    embeddingModelId: null,
    settings: {
      filesEnabled: true,
      memoryEnabled: true,
    },
  } satisfies IpcRequest<'projects:createChat'>;

  expect(ipcContracts['projects:createChat'].input.parse(payload)).toEqual({
    title: 'Личный ассистент',
    language: 'ru',
    nsfw: false,
    tags: ['работа', 'продуктивность'],
    providerId: null,
    chatModelId: null,
    embeddingModelId: null,
    settings: {
      filesEnabled: true,
      memoryEnabled: true,
    },
  });
});

it('rejects empty create Chat project title', () => {
  const result = ipcContracts['projects:createChat'].input.safeParse({
    title: '',
  });

  expect(result.success).toBe(false);
});

it('validates create Chat project output', () => {
  const timestamp = '2026-05-18T10:22:00.000Z';

  expect(
    ipcContracts['projects:createChat'].output.parse({
      project: {
        id: 'project-1',
        type: 'chat',
        title: 'Личный ассистент',
        language: 'ru',
        nsfw: false,
        tags: ['работа'],
        providerId: null,
        chatModelId: null,
        embeddingModelId: null,
        createdAt: timestamp,
        updatedAt: timestamp,
        lastOpenedAt: timestamp,
      },
      defaultSession: {
        id: 'session-1',
        projectId: 'project-1',
        title: 'Основная сессия',
        status: 'active',
        settings: {},
        createdAt: timestamp,
        updatedAt: timestamp,
        lastMessageAt: null,
      },
    }),
  ).toMatchObject({
    project: { id: 'project-1' },
    defaultSession: { projectId: 'project-1' },
  });
});
```

- [ ] **Step 2: Update preload bridge test**

Modify `tests/preload/domain-api.test.ts` in `maps domain methods to fixed IPC channels`:

```ts
await bridge.projects.createChat({
  title: 'Личный ассистент',
  tags: ['работа'],
});
await bridge.projects.list();
await bridge.jobs.listActive();

expect(electronMock.invoke).toHaveBeenNthCalledWith(3, 'projects:createChat', {
  title: 'Личный ассистент',
  tags: ['работа'],
});
expect(electronMock.invoke).toHaveBeenNthCalledWith(4, 'projects:list', undefined);
expect(electronMock.invoke).toHaveBeenNthCalledWith(5, 'jobs:listActive', undefined);
```

- [ ] **Step 3: Update IPC handler tests**

Modify `tests/main/ipc/register-ipc-handlers.test.ts`:

```ts
expect(mock.ipcMain.handle).toHaveBeenCalledWith('projects:createChat', expect.any(Function));
```

Add validation test:

```ts
it('validates create Chat project before calling the project service', async () => {
  const mock = createIpcMainMock();
  const services = createServicesMock();
  registerIpcHandlers(mock.ipcMain, services);

  const handler = mock.handlers.get('projects:createChat');
  const envelope = await handler?.({}, { title: '' });

  expect(envelope).toEqual({
    ok: false,
    error: expect.objectContaining({
      code: 'validation',
      fieldErrors: expect.arrayContaining([expect.objectContaining({ path: 'title' })]),
    }),
  });
  expect(services.projects.createChat).not.toHaveBeenCalled();
});
```

Extend `createServicesMock().projects`:

```ts
createChat: vi.fn().mockResolvedValue({
  project: {
    id: 'project-1',
    type: 'chat',
    title: 'Личный ассистент',
    language: 'ru',
    nsfw: false,
    tags: [],
    providerId: null,
    chatModelId: null,
    embeddingModelId: null,
    createdAt: '2026-05-18T10:22:00.000Z',
    updatedAt: '2026-05-18T10:22:00.000Z',
    lastOpenedAt: '2026-05-18T10:22:00.000Z',
  },
  defaultSession: {
    id: 'session-1',
    projectId: 'project-1',
    title: 'Основная сессия',
    status: 'active',
    settings: {},
    createdAt: '2026-05-18T10:22:00.000Z',
    updatedAt: '2026-05-18T10:22:00.000Z',
    lastMessageAt: null,
  },
}),
```

- [ ] **Step 4: Run contract/preload/handler tests to verify they fail**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: FAIL because `projects:createChat` schemas, bridge method and handler do not exist yet.

- [ ] **Step 5: Add create Chat schemas**

Modify `src/shared/ipc/contracts.ts` after `createProjectInputSchema`:

```ts
export const chatProjectSettingsSchema = z
  .object({
    memoryEnabled: z.boolean().default(true),
    filesEnabled: z.boolean().default(true),
  })
  .strict();

export const createChatProjectInputSchema = z
  .object({
    title: nonEmptyTextSchema,
    language: z.literal('ru').default('ru'),
    nsfw: z.boolean().default(false),
    tags: z.array(z.string().trim().min(1)).default([]),
    providerId: entityIdSchema.nullable().optional(),
    chatModelId: entityIdSchema.nullable().optional(),
    embeddingModelId: entityIdSchema.nullable().optional(),
    settings: chatProjectSettingsSchema.default({
      filesEnabled: true,
      memoryEnabled: true,
    }),
  })
  .strict();

export const createChatProjectResultSchema = z
  .object({
    project: projectDtoSchema,
    defaultSession: sessionDtoSchema,
  })
  .strict();
```

Add to `ipcContracts` immediately after `projects:create`:

```ts
'projects:createChat': {
  input: createChatProjectInputSchema,
  output: createChatProjectResultSchema,
},
```

- [ ] **Step 6: Add bridge method**

Modify `src/shared/lib/electron-api.ts`:

```ts
export type ProjectsBridge = {
  readonly list: () => Promise<IpcResponse<'projects:list'>>;
  readonly get: (input: IpcRequest<'projects:get'>) => Promise<IpcResponse<'projects:get'>>;
  readonly create: (
    input: IpcRequest<'projects:create'>,
  ) => Promise<IpcResponse<'projects:create'>>;
  readonly createChat: (
    input: IpcRequest<'projects:createChat'>,
  ) => Promise<IpcResponse<'projects:createChat'>>;
};
```

Modify `src/preload/index.ts`:

```ts
projects: {
  list: () => invokeDomain('projects:list'),
  get: (input) => invokeDomain('projects:get', input),
  create: (input) => invokeDomain('projects:create', input),
  createChat: (input) => invokeDomain('projects:createChat', input),
},
```

- [ ] **Step 7: Register IPC handler**

Modify `src/main/ipc/register-ipc-handlers.ts`:

```ts
'projects:createChat': async (payload) =>
  ok(
    await services.projects.createChat(
      ipcContracts['projects:createChat'].input.parse(payload),
    ),
  ),
```

- [ ] **Step 8: Run contract/preload/handler tests**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: PASS.

- [ ] **Step 9: Commit shared IPC surface**

Run:

```powershell
git add src/shared/ipc/contracts.ts src/shared/lib/electron-api.ts src/preload/index.ts src/main/ipc/register-ipc-handlers.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
git commit -m "feat: add create chat project ipc"
```

Expected: commit succeeds.

## Task 3: Backend Create Chat Project Orchestration

**Files:**

- Modify: `src/main/services/projects-service.ts`
- Test: `tests/main/services/backend-services.test.ts`

- [ ] **Step 1: Add backend service test**

Modify `tests/main/services/backend-services.test.ts`:

```ts
it('creates a Chat project with a default session and marks it opened', async () => {
  const fixture = await createBackendFixture();

  try {
    const provider = await fixture.backend.repositories.providers.createProvider({
      kind: 'mock',
      name: 'Mock Provider',
    });
    const chatModel = await fixture.backend.repositories.providers.createModel({
      modelType: 'chat',
      name: 'mock-chat',
      providerId: provider.id,
      supportsStreaming: true,
    });
    const embeddingModel = await fixture.backend.repositories.providers.createModel({
      modelType: 'embedding',
      name: 'mock-embedding',
      providerId: provider.id,
      supportsEmbeddings: true,
    });

    const result = await fixture.backend.services.projects.createChat({
      title: 'Личный ассистент',
      tags: ['работа', 'продуктивность'],
      providerId: provider.id,
      chatModelId: chatModel.id,
      embeddingModelId: embeddingModel.id,
      settings: {
        filesEnabled: true,
        memoryEnabled: true,
      },
    });
    const sessions = await fixture.backend.services.sessions.list({
      projectId: result.project.id,
    });
    const projects = await fixture.backend.services.projects.list();

    expect(result.project.type).toBe('chat');
    expect(result.project.language).toBe('ru');
    expect(result.project.tags).toEqual(['работа', 'продуктивность']);
    expect(result.project.providerId).toBe(provider.id);
    expect(result.project.chatModelId).toBe(chatModel.id);
    expect(result.project.embeddingModelId).toBe(embeddingModel.id);
    expect(result.project.lastOpenedAt).not.toBeNull();
    expect(result.defaultSession.projectId).toBe(result.project.id);
    expect(result.defaultSession.title).toBe('Основная сессия');
    expect(sessions).toHaveLength(1);
    expect(projects[0]?.id).toBe(result.project.id);
  } finally {
    await fixture.cleanup();
  }
});

it('creates a Chat project without provider selection', async () => {
  const fixture = await createBackendFixture();

  try {
    const result = await fixture.backend.services.projects.createChat({
      title: 'Тренировочный чат',
      tags: [],
    });

    expect(result.project.providerId).toBeNull();
    expect(result.project.chatModelId).toBeNull();
    expect(result.project.embeddingModelId).toBeNull();
    expect(result.defaultSession.status).toBe('active');
  } finally {
    await fixture.cleanup();
  }
});
```

- [ ] **Step 2: Run backend service tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/services/backend-services.test.ts
```

Expected: FAIL because `projects.createChat` does not exist.

- [ ] **Step 3: Implement service orchestration**

Modify `src/main/services/projects-service.ts`:

```ts
const DEFAULT_CHAT_SESSION_TITLE = 'Основная сессия';

export type ProjectsService = {
  list(): Promise<IpcResponse<'projects:list'>>;
  get(input: IpcRequest<'projects:get'>): Promise<IpcResponse<'projects:get'>>;
  create(input: IpcRequest<'projects:create'>): Promise<IpcResponse<'projects:create'>>;
  createChat(
    input: IpcRequest<'projects:createChat'>,
  ): Promise<IpcResponse<'projects:createChat'>>;
};
```

Add implementation:

```ts
async createChat(input) {
  const parsed = ipcContracts['projects:createChat'].input.parse(input);

  const project = await repositories.projects.createProject({
    title: parsed.title,
    type: 'chat',
    language: parsed.language,
    nsfw: parsed.nsfw,
    tags: parsed.tags,
    providerId: parsed.providerId ?? null,
    chatModelId: parsed.chatModelId ?? null,
    embeddingModelId: parsed.embeddingModelId ?? null,
    settings: {
      chat: {
        filesEnabled: parsed.settings.filesEnabled,
        memoryEnabled: parsed.settings.memoryEnabled,
      },
      createdBy: 'stage-5-create-project-wizard',
      settingsVersion: 1,
    },
  });

  const defaultSession = await repositories.sessions.createSession({
    projectId: project.id,
    title: DEFAULT_CHAT_SESSION_TITLE,
    settings: {
      createdBy: 'stage-5-create-project-wizard',
      default: true,
      settingsVersion: 1,
    },
  });

  await repositories.projects.markOpened(project.id);

  const openedProject = await repositories.projects.getProject(project.id);

  return {
    project: mapProject(openedProject ?? project),
    defaultSession: mapSession(defaultSession),
  };
},
```

Import `mapSession`:

```ts
import { mapProject, mapSession } from './mappers';
```

- [ ] **Step 4: Run backend service tests**

Run:

```powershell
npm run test -- tests/main/services/backend-services.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit backend orchestration**

Run:

```powershell
git add src/main/services/projects-service.ts tests/main/services/backend-services.test.ts
git commit -m "feat: create chat projects with default sessions"
```

Expected: commit succeeds.

## Task 4: Project List And Wizard Pure Helpers

**Files:**

- Create: `src/features/projects/project-list-model.ts`
- Create: `src/features/projects/new-project-wizard-model.ts`
- Test: `tests/app/project-list-model.test.ts`
- Test: `tests/app/new-project-wizard-model.test.ts`

- [ ] **Step 1: Write project list helper tests**

Create `tests/app/project-list-model.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  filterProjects,
  formatProjectLastOpened,
  getProjectStatus,
  type ProjectTypeFilter,
} from '@features/projects/project-list-model';

const baseProject = {
  id: 'project-1',
  type: 'chat',
  title: 'Личный ассистент',
  language: 'ru',
  nsfw: false,
  tags: ['работа', 'продуктивность'],
  providerId: 'provider-1',
  chatModelId: 'model-1',
  embeddingModelId: null,
  createdAt: '2026-05-18T07:00:00.000Z',
  updatedAt: '2026-05-18T07:00:00.000Z',
  lastOpenedAt: '2026-05-18T07:22:00.000Z',
} satisfies IpcResponse<'projects:list'>[number];

describe('project-list-model', () => {
  it('formats project last opened dates for the Projects screen', () => {
    const now = new Date('2026-05-18T10:30:00.000Z');

    expect(formatProjectLastOpened('2026-05-18T07:22:00.000Z', now)).toBe('Сегодня, 10:22');
    expect(formatProjectLastOpened('2026-05-17T18:04:00.000Z', now)).toBe('Вчера, 21:04');
    expect(formatProjectLastOpened('2026-05-12T09:00:00.000Z', now)).toBe('12 мая 2026');
    expect(formatProjectLastOpened(null, now)).toBe('Не открывался');
  });

  it('filters projects by text, type and advanced flags', () => {
    const projects: IpcResponse<'projects:list'> = [
      baseProject,
      {
        ...baseProject,
        id: 'project-2',
        type: 'roleplay',
        title: 'Тени Ветреного пика',
        nsfw: true,
        tags: ['персонажи'],
        providerId: null,
        chatModelId: null,
      },
    ];

    expect(filterProjects(projects, { query: 'продуктив', type: 'all' })).toHaveLength(1);
    expect(filterProjects(projects, { query: '', type: 'chat' })).toHaveLength(1);
    expect(
      filterProjects(projects, {
        includeNsfw: false,
        query: '',
        type: 'all',
      }),
    ).toHaveLength(1);
    expect(
      filterProjects(projects, {
        needsAttentionOnly: true,
        query: '',
        type: 'all',
      })[0]?.id,
    ).toBe('project-2');
  });

  it.each<ProjectTypeFilter>(['all', 'chat', 'interactive-story', 'roleplay'])(
    'accepts %s as a project type filter',
    (type) => {
      expect(filterProjects([baseProject], { query: '', type })).toBeDefined();
    },
  );

  it('detects quiet project status', () => {
    expect(getProjectStatus(baseProject)).toEqual({ tone: 'success', labelKey: 'ready' });
    expect(
      getProjectStatus({
        ...baseProject,
        providerId: null,
        chatModelId: null,
      }),
    ).toEqual({ tone: 'warning', labelKey: 'providerRequired' });
  });
});
```

- [ ] **Step 2: Write wizard helper tests**

Create `tests/app/new-project-wizard-model.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  findDefaultModels,
  getEnabledProviders,
  parseTagsInput,
  validateProjectTitle,
} from '@features/projects/new-project-wizard-model';

describe('new-project-wizard-model', () => {
  it('normalizes comma separated tags', () => {
    expect(parseTagsInput(' работа, продуктивность,работа ,, память ')).toEqual([
      'работа',
      'продуктивность',
      'память',
    ]);
  });

  it('validates project titles', () => {
    expect(validateProjectTitle('')).toBe('required');
    expect(validateProjectTitle('  ')).toBe('required');
    expect(validateProjectTitle('Личный ассистент')).toBeNull();
  });

  it('filters enabled providers and picks default chat/embedding models', () => {
    const providers = [
      { id: 'disabled', enabled: false },
      { id: 'mock', enabled: true },
    ] as IpcResponse<'providers:list'>;
    const models = [
      {
        id: 'embedding-1',
        providerId: 'mock',
        modelType: 'embedding',
        supportsEmbeddings: true,
      },
      {
        id: 'chat-1',
        providerId: 'mock',
        modelType: 'chat',
        supportsEmbeddings: false,
      },
    ] as IpcResponse<'providers:listModels'>;

    expect(getEnabledProviders(providers).map((provider) => provider.id)).toEqual(['mock']);
    expect(findDefaultModels(models)).toEqual({
      chatModelId: 'chat-1',
      embeddingModelId: 'embedding-1',
    });
  });
});
```

- [ ] **Step 3: Run helper tests to verify they fail**

Run:

```powershell
npm run test -- tests/app/project-list-model.test.ts tests/app/new-project-wizard-model.test.ts
```

Expected: FAIL because helper modules do not exist yet.

- [ ] **Step 4: Implement project list helpers**

Create `src/features/projects/project-list-model.ts`:

```ts
import type { StatusDotTone } from '@shared/ui';
import type { IpcResponse } from '@shared/ipc';

export type ProjectListItem = IpcResponse<'projects:list'>[number];
export type ProjectTypeFilter = 'all' | ProjectListItem['type'];

export type ProjectFilters = {
  readonly query: string;
  readonly type: ProjectTypeFilter;
  readonly includeNsfw?: boolean;
  readonly needsAttentionOnly?: boolean;
};

export type ProjectStatus = {
  readonly labelKey: 'ready' | 'providerRequired';
  readonly tone: StatusDotTone;
};

const MONTHS = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
] as const;

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase('ru');
}

function formatTime(date: Date): string {
  return new Intl.DateTimeFormat('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Kiev',
  }).format(date);
}

function daysBetween(start: Date, end: Date): number {
  const startDay = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
  const endDay = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());

  return Math.round((endDay - startDay) / 86_400_000);
}

export function formatProjectLastOpened(value: string | null, now = new Date()): string {
  if (!value) {
    return 'Не открывался';
  }

  const date = new Date(value);
  const diff = daysBetween(date, now);

  if (diff === 0) {
    return `Сегодня, ${formatTime(date)}`;
  }

  if (diff === 1) {
    return `Вчера, ${formatTime(date)}`;
  }

  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

export function getProjectStatus(project: ProjectListItem): ProjectStatus {
  if (!project.providerId || !project.chatModelId) {
    return { labelKey: 'providerRequired', tone: 'warning' };
  }

  return { labelKey: 'ready', tone: 'success' };
}

export function filterProjects(
  projects: readonly ProjectListItem[],
  filters: ProjectFilters,
): ProjectListItem[] {
  const query = normalize(filters.query);

  return projects.filter((project) => {
    if (filters.type !== 'all' && project.type !== filters.type) {
      return false;
    }

    if (filters.includeNsfw === false && project.nsfw) {
      return false;
    }

    if (filters.needsAttentionOnly && getProjectStatus(project).labelKey !== 'providerRequired') {
      return false;
    }

    if (!query) {
      return true;
    }

    const haystack = normalize([project.title, project.language, project.type, ...project.tags].join(' '));

    return haystack.includes(query);
  });
}
```

- [ ] **Step 5: Implement wizard helpers**

Create `src/features/projects/new-project-wizard-model.ts`:

```ts
import type { IpcResponse } from '@shared/ipc';

type Provider = IpcResponse<'providers:list'>[number];
type ProviderModel = IpcResponse<'providers:listModels'>[number];

export type TitleValidationError = 'required';

export function parseTagsInput(value: string): string[] {
  return Array.from(
    new Set(
      value
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
    ),
  );
}

export function validateProjectTitle(value: string): TitleValidationError | null {
  return value.trim() ? null : 'required';
}

export function getEnabledProviders(providers: readonly Provider[]): Provider[] {
  return providers.filter((provider) => provider.enabled);
}

export function findDefaultModels(models: readonly ProviderModel[]): {
  readonly chatModelId: string | null;
  readonly embeddingModelId: string | null;
} {
  return {
    chatModelId: models.find((model) => model.modelType === 'chat')?.id ?? null,
    embeddingModelId:
      models.find((model) => model.modelType === 'embedding' || model.supportsEmbeddings)?.id ??
      null,
  };
}
```

- [ ] **Step 6: Run helper tests**

Run:

```powershell
npm run test -- tests/app/project-list-model.test.ts tests/app/new-project-wizard-model.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit helper modules**

Run:

```powershell
git add src/features/projects/project-list-model.ts src/features/projects/new-project-wizard-model.ts tests/app/project-list-model.test.ts tests/app/new-project-wizard-model.test.ts
git commit -m "feat: add project list and wizard helpers"
```

Expected: commit succeeds.

## Task 5: Backend-Driven Projects Screen

**Files:**

- Modify: `src/features/projects/ProjectsScreen.tsx`
- Modify: `src/features/projects/ProjectsScreen.module.css`
- Modify: `src/shared/i18n/resources.ts`
- Modify: `tests/app/projects-screen.test.tsx`
- Modify: `tests/app/routing.test.tsx`

- [ ] **Step 1: Replace projects screen tests with backend-driven expectations**

Modify `tests/app/projects-screen.test.tsx` mock bridge so it includes real project rows:

```ts
const projects = [
  {
    id: 'personal-assistant',
    type: 'chat',
    title: 'Личный ассистент',
    language: 'ru',
    nsfw: false,
    tags: ['работа', 'продуктивность'],
    providerId: 'provider-1',
    chatModelId: 'chat-model-1',
    embeddingModelId: null,
    createdAt: '2026-05-18T07:00:00.000Z',
    updatedAt: '2026-05-18T07:00:00.000Z',
    lastOpenedAt: '2026-05-18T07:22:00.000Z',
  },
  {
    id: 'training-chat',
    type: 'chat',
    title: 'Тренировочный чат',
    language: 'ru',
    nsfw: true,
    tags: ['черновики'],
    providerId: null,
    chatModelId: null,
    embeddingModelId: null,
    createdAt: '2026-05-12T09:00:00.000Z',
    updatedAt: '2026-05-12T09:00:00.000Z',
    lastOpenedAt: null,
  },
] satisfies IpcResponse<'projects:list'>;
```

Add to `mockInfinity()`:

```ts
projects: {
  create: vi.fn(),
  createChat: vi.fn(),
  get: vi.fn(),
  list: vi.fn().mockResolvedValue(projects),
},
providers: {
  list: vi.fn().mockResolvedValue([]),
  listModels: vi.fn().mockResolvedValue([]),
},
```

Add/replace assertions:

```ts
it('loads projects from the backend bridge', async () => {
  renderProjectsRoute();

  expect(await screen.findByText('Личный ассистент')).toBeInTheDocument();
  expect(window.infinity.projects.list).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Сегодня, 10:22')).toBeInTheDocument();
  expect(screen.getByText('Chat')).toBeInTheDocument();
  expect(screen.getByText('ru')).toBeInTheDocument();
});

it('filters projects by search text', async () => {
  renderProjectsRoute();

  fireEvent.change(await screen.findByRole('textbox', { name: 'Поиск' }), {
    target: { value: 'тренировочный' },
  });

  expect(screen.getByText('Тренировочный чат')).toBeInTheDocument();
  expect(screen.queryByText('Личный ассистент')).not.toBeInTheDocument();
});

it('keeps NSFW as a calm badge on project rows', async () => {
  renderProjectsRoute();

  expect(await screen.findByText('NSFW')).toBeInTheDocument();
});

it('shows an empty state when filters hide every project', async () => {
  renderProjectsRoute();

  fireEvent.change(await screen.findByRole('textbox', { name: 'Поиск' }), {
    target: { value: 'не существует' },
  });

  expect(screen.getByText('Проекты не найдены')).toBeInTheDocument();
});

it('renders user-facing API errors quietly', async () => {
  vi.mocked(window.infinity.projects.list).mockRejectedValueOnce({
    userFacing: {
      code: 'internal',
      message: 'Не удалось загрузить проекты.',
    },
  });

  renderProjectsRoute();

  expect(await screen.findByText('Не удалось загрузить проекты.')).toBeInTheDocument();
});
```

Update `tests/app/routing.test.tsx` bridge mocks with `projects` and `providers` methods as shown above.

- [ ] **Step 2: Run projects UI tests to verify they fail**

Run:

```powershell
npm run test -- tests/app/projects-screen.test.tsx tests/app/routing.test.tsx
```

Expected: FAIL because Projects screen still renders static sample data and bridge mocks are missing `projects`.

- [ ] **Step 3: Add i18n copy**

Modify `src/shared/i18n/resources.ts` under `routes.projects`:

```ts
newProjectAction: 'Новый проект',
loading: 'Загружаем проекты...',
loadError: 'Не удалось загрузить проекты.',
empty: 'Проектов пока нет',
emptyFiltered: 'Проекты не найдены',
emptyHint: 'Создайте Chat-проект, чтобы начать.',
ready: 'Готов',
providerRequired: 'Требуется провайдер',
languageLabel: 'Язык: {{value}}',
typeFilter: 'Тип проекта',
advancedFilters: 'Расширенные фильтры',
includeNsfw: 'Показывать NSFW',
needsAttentionOnly: 'Только требующие внимания',
type: {
  chat: 'Chat',
  interactiveStory: 'Story',
  roleplay: 'Roleplay',
},
```

- [ ] **Step 4: Implement backend-driven Projects screen**

Modify `src/features/projects/ProjectsScreen.tsx`:

```tsx
import type { JSX } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { BookOpen, Drama, Filter, MessageSquare, Plus, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { projectPath, routePaths } from '@app/routing/routePaths';
import type { IpcResponse, UserFacingError } from '@shared/ipc';
import { Badge, Button, IconButton, SegmentedControl, StatusChip, TextInput } from '@shared/ui';
import {
  filterProjects,
  formatProjectLastOpened,
  getProjectStatus,
  type ProjectTypeFilter,
} from './project-list-model';
import styles from './ProjectsScreen.module.css';
```

Use a local load state:

```tsx
type ProjectsState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly projects: IpcResponse<'projects:list'> }
  | { readonly status: 'error'; readonly error: UserFacingError };

function toUserFacingError(error: unknown): UserFacingError {
  if (
    typeof error === 'object' &&
    error !== null &&
    'userFacing' in error &&
    typeof error.userFacing === 'object' &&
    error.userFacing !== null &&
    'message' in error.userFacing
  ) {
    return error.userFacing as UserFacingError;
  }

  return {
    code: 'internal',
    message: 'Не удалось загрузить проекты.',
  };
}
```

Inside `ProjectsScreen`:

```tsx
const [state, setState] = useState<ProjectsState>({ status: 'loading' });
const [query, setQuery] = useState('');
const [type, setType] = useState<ProjectTypeFilter>('all');
const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
const [includeNsfw, setIncludeNsfw] = useState(true);
const [needsAttentionOnly, setNeedsAttentionOnly] = useState(false);

useEffect(() => {
  let isMounted = true;

  async function loadProjects(): Promise<void> {
    try {
      const projects = await window.infinity.projects.list();

      if (isMounted) {
        setState({ status: 'ready', projects });
      }
    } catch (error) {
      if (isMounted) {
        setState({ status: 'error', error: toUserFacingError(error) });
      }
    }
  }

  void loadProjects();

  return () => {
    isMounted = false;
  };
}, []);

const visibleProjects = useMemo(() => {
  if (state.status !== 'ready') {
    return [];
  }

  return filterProjects(state.projects, {
    includeNsfw,
    needsAttentionOnly,
    query,
    type,
  });
}, [includeNsfw, needsAttentionOnly, query, state, type]);
```

Render rules:

- Header uses visible text button/link `Новый проект` to match `00docs/ui-ref/projects.png`, not an icon-only plus.
- Toolbar includes search, type segmented control and icon-only advanced filter button.
- Advanced filter row appears only after clicking the filter icon.
- Loading state shows `routes.projects.loading`.
- Error state shows the user-facing error message.
- Empty state distinguishes no projects vs filtered no results.
- Project rows are links to `projectPath(project.id)`.
- Row fields are: title, type badge, tags, language badge, optional NSFW badge, formatted last-opened date, quiet status chip.

- [ ] **Step 5: Update Projects screen CSS**

Modify `src/features/projects/ProjectsScreen.module.css`:

```css
.screen {
  width: min(var(--screen-width), calc(100vw - 40px));
  margin: 0 auto;
  padding: 112px 0 48px;
}

.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  margin-bottom: 30px;
}

.newProjectLink {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 42px;
  border: 1px solid var(--color-accent);
  border-radius: var(--radius-sm);
  padding: 0 18px;
  background: var(--color-accent-muted);
  color: var(--color-text);
  font-weight: 560;
  text-decoration: none;
}

.toolbar,
.advancedFilters,
.meta,
.identity {
  display: flex;
  align-items: center;
}

.advancedFilters {
  flex-wrap: wrap;
  gap: 14px;
  margin: -12px 0 24px;
  color: var(--color-text-muted);
  font-size: 13px;
}

.advancedFilters label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.state {
  display: grid;
  min-height: 180px;
  place-items: center;
  border-top: 1px solid var(--color-border);
  color: var(--color-text-muted);
}

.projectRow {
  display: grid;
  grid-template-columns: minmax(220px, 1fr) minmax(420px, auto);
  gap: 18px;
  align-items: center;
  min-height: 76px;
  border-bottom: 1px solid var(--color-border);
  color: var(--color-text);
  text-decoration: none;
}

@media (max-width: 820px) {
  .projectRow {
    grid-template-columns: 1fr;
    align-items: start;
    padding: 14px 0;
  }

  .meta {
    justify-content: flex-start;
    justify-self: start;
  }
}
```

Keep existing hover/focus styling and token usage. Remove any icon-only styling for `.newProjectLink`.

- [ ] **Step 6: Run Projects screen tests**

Run:

```powershell
npm run test -- tests/app/projects-screen.test.tsx tests/app/routing.test.tsx
```

Expected: PASS.

- [ ] **Step 7: Commit Projects screen**

Run:

```powershell
git add src/features/projects/ProjectsScreen.tsx src/features/projects/ProjectsScreen.module.css src/shared/i18n/resources.ts tests/app/projects-screen.test.tsx tests/app/routing.test.tsx
git commit -m "feat: load projects screen from backend"
```

Expected: commit succeeds.

## Task 6: Create Project Wizard

**Files:**

- Modify: `src/features/projects/NewProjectScreen.tsx`
- Modify: `src/features/projects/NewProjectScreen.module.css`
- Modify: `src/shared/i18n/resources.ts`
- Create: `tests/app/new-project-screen.test.tsx`
- Modify: `tests/app/routing.test.tsx`

- [ ] **Step 1: Write wizard component tests**

Create `tests/app/new-project-screen.test.tsx`:

```tsx
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import type { IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';
import { createAppRouter } from '@app/routing/router';

beforeAll(() => {
  Object.defineProperty(window, 'scrollTo', {
    configurable: true,
    value: vi.fn(),
  });
});

const provider = {
  id: 'provider-1',
  name: 'Mock Provider',
  kind: 'mock',
  baseUrl: null,
  enabled: true,
  settings: {},
  createdAt: '2026-05-18T10:00:00.000Z',
  updatedAt: '2026-05-18T10:00:00.000Z',
} satisfies IpcResponse<'providers:list'>[number];

const chatModel = {
  id: 'chat-model-1',
  providerId: 'provider-1',
  name: 'mock-chat',
  modelType: 'chat',
  contextWindow: 8192,
  supportsStreaming: true,
  supportsVision: false,
  supportsEmbeddings: false,
  createdAt: '2026-05-18T10:00:00.000Z',
  updatedAt: '2026-05-18T10:00:00.000Z',
} satisfies IpcResponse<'providers:listModels'>[number];

const embeddingModel = {
  ...chatModel,
  id: 'embedding-model-1',
  name: 'mock-embedding',
  modelType: 'embedding',
  supportsEmbeddings: true,
} satisfies IpcResponse<'providers:listModels'>[number];

function setupStatus(): IpcResponse<'setup:getStatus'> {
  return {
    configured: true,
    dataDirectory: 'F:\\mock-user-data\\data',
    databasePath: 'F:\\mock-user-data\\data\\infinity.sqlite',
    embeddings: { configured: true, count: 1 },
    locale: 'ru',
    models: { chatConfigured: true, chatCount: 1 },
    providers: { configured: true, count: 1, enabledCount: 1 },
    vision: { available: false, count: 0 },
  };
}

function mockInfinity(): void {
  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      setup: {
        complete: vi.fn(),
        getStatus: vi.fn().mockResolvedValue(setupStatus()),
      },
      health: {
        get: vi.fn().mockResolvedValue({
          overall: 'ok',
          database: { status: 'ok', path: 'F:\\mock-user-data\\data\\infinity.sqlite' },
          providers: { configured: true, count: 1, enabledCount: 1 },
          models: { chatConfigured: true, chatCount: 1 },
          embeddings: { configured: true, count: 1 },
          vision: { available: false, count: 0 },
          backgroundJobs: { active: 0 },
        }),
      },
      jobs: {
        listActive: vi.fn().mockResolvedValue([]),
      },
      projects: {
        create: vi.fn(),
        createChat: vi.fn().mockResolvedValue({
          project: {
            id: 'project-1',
            type: 'chat',
            title: 'Личный ассистент',
            language: 'ru',
            nsfw: false,
            tags: ['работа'],
            providerId: provider.id,
            chatModelId: chatModel.id,
            embeddingModelId: embeddingModel.id,
            createdAt: '2026-05-18T10:22:00.000Z',
            updatedAt: '2026-05-18T10:22:00.000Z',
            lastOpenedAt: '2026-05-18T10:22:00.000Z',
          },
          defaultSession: {
            id: 'session-1',
            projectId: 'project-1',
            title: 'Основная сессия',
            status: 'active',
            settings: {},
            createdAt: '2026-05-18T10:22:00.000Z',
            updatedAt: '2026-05-18T10:22:00.000Z',
            lastMessageAt: null,
          },
        }),
        get: vi.fn(),
        list: vi.fn().mockResolvedValue([]),
      },
      providers: {
        list: vi.fn().mockResolvedValue([provider]),
        listModels: vi.fn().mockResolvedValue([chatModel, embeddingModel]),
      },
      windowControls: {
        close: vi.fn(),
        getState: vi.fn().mockResolvedValue({ isMaximized: false }),
        minimize: vi.fn(),
        toggleMaximize: vi.fn().mockResolvedValue({ isMaximized: false }),
      },
    } satisfies Partial<ElectronBridge>,
  });
}

function renderNewProjectRoute() {
  const router = createAppRouter(createMemoryHistory({ initialEntries: ['/projects/new'] }));

  render(<RouterProvider router={router} />);

  return router;
}

describe('NewProjectScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInfinity();
  });

  it('shows Chat as available and future project types as disabled', async () => {
    renderNewProjectRoute();

    expect(await screen.findByRole('heading', { name: 'Создание проекта' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Chat', selected: true })).toBeEnabled();
    expect(screen.getByRole('tab', { name: 'Story' })).toBeDisabled();
    expect(screen.getByRole('tab', { name: 'Roleplay' })).toBeDisabled();
  });

  it('validates title before leaving details step', async () => {
    renderNewProjectRoute();

    fireEvent.click(await screen.findByRole('button', { name: 'Продолжить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    expect(screen.getByText('Название обязательно')).toBeInTheDocument();
  });

  it('creates Chat project and opens default session', async () => {
    const router = renderNewProjectRoute();

    fireEvent.click(await screen.findByRole('button', { name: 'Продолжить' }));
    fireEvent.change(screen.getByLabelText('Название проекта'), {
      target: { value: 'Личный ассистент' },
    });
    fireEvent.change(screen.getByLabelText('Теги'), {
      target: { value: 'работа' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    await waitFor(() => {
      expect(window.infinity.providers.list).toHaveBeenCalledTimes(1);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Создать проект' }));

    await waitFor(() => {
      expect(window.infinity.projects.createChat).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Личный ассистент',
          tags: ['работа'],
          providerId: 'provider-1',
          chatModelId: 'chat-model-1',
          embeddingModelId: 'embedding-model-1',
        }),
      );
    });
    expect(router.state.location.pathname).toBe('/projects/project-1/sessions/session-1');
  });
});
```

- [ ] **Step 2: Run wizard tests to verify they fail**

Run:

```powershell
npm run test -- tests/app/new-project-screen.test.tsx tests/app/routing.test.tsx
```

Expected: FAIL because New Project is still a placeholder and route mocks do not have the new bridge surface.

- [ ] **Step 3: Add wizard i18n copy**

Modify `src/shared/i18n/resources.ts` under `routes.newProject`:

```ts
title: 'Создание проекта',
description: 'Пошагово создаем Chat-проект и первую сессию.',
back: 'Назад',
next: 'Продолжить',
create: 'Создать проект',
creating: 'Создаем проект...',
loadProvidersError: 'Не удалось загрузить провайдеры.',
createError: 'Не удалось создать проект.',
titleLabel: 'Название проекта',
titlePlaceholder: 'Например, Личный ассистент',
titleRequired: 'Название обязательно',
tagsLabel: 'Теги',
tagsPlaceholder: 'работа, продуктивность',
languageLabel: 'Язык проекта',
languageValue: 'Русский',
nsfwLabel: 'NSFW',
providerLater: 'Настроить позже',
providerLabel: 'Провайдер',
chatModelLabel: 'Модель чата',
embeddingModelLabel: 'Embeddings модель',
noModels: 'Модели не найдены',
externalProviderNotice: 'Выбран внешний провайдер. Сообщения, файлы и память могут отправляться наружу.',
memoryEnabled: 'Память включена',
filesEnabled: 'Файлы включены',
futureType: 'Будущий тип проекта',
steps: {
  type: 'Тип',
  details: 'Данные',
  provider: 'Провайдер',
  settings: 'Настройки',
  confirm: 'Готово',
},
typeTitle: 'Тип проекта',
detailsTitle: 'Название и теги',
providerTitle: 'Провайдер и модели',
settingsTitle: 'Настройки Chat',
confirmTitle: 'Проверка перед созданием',
summaryProviderLater: 'Провайдер: настроить позже',
```

- [ ] **Step 4: Implement wizard component**

Modify `src/features/projects/NewProjectScreen.tsx`:

```tsx
import type { ChangeEvent, JSX } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Check, Database, MessageSquare, PlugZap, Tags } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { projectSessionPath, routePaths } from '@app/routing/routePaths';
import type { IpcResponse, UserFacingError } from '@shared/ipc';
import { Badge, Button, ModalSurface, SegmentedControl, StatusChip, TextInput } from '@shared/ui';
import {
  findDefaultModels,
  getEnabledProviders,
  parseTagsInput,
  validateProjectTitle,
} from './new-project-wizard-model';
import styles from './NewProjectScreen.module.css';
```

Define local state:

```tsx
type WizardStep = 'type' | 'details' | 'provider' | 'settings' | 'confirm';
const steps: readonly WizardStep[] = ['type', 'details', 'provider', 'settings', 'confirm'];

type ProviderState =
  | { readonly status: 'idle' | 'loading' }
  | {
      readonly status: 'ready';
      readonly providers: IpcResponse<'providers:list'>;
      readonly models: IpcResponse<'providers:listModels'>;
    }
  | { readonly status: 'error'; readonly error: UserFacingError };
```

Component behavior:

- `selectedType` starts as `chat`; Story/Roleplay segments are disabled.
- Details step validates `title` before advancing.
- Provider step loads enabled providers once. If providers exist, select first enabled provider and call `providers.listModels({ providerId })`.
- Selecting "Настроить позже" clears `providerId`, `chatModelId` and `embeddingModelId`.
- Settings step shows two checked checkboxes for `memoryEnabled` and `filesEnabled`.
- Confirm step shows summary and calls `projects.createChat`.
- On success, navigate to `projectSessionPath(result.project.id, result.defaultSession.id)`.

Submit code:

```tsx
async function handleCreate(): Promise<void> {
  const titleError = validateProjectTitle(title);

  if (titleError) {
    setTitleError(titleError);
    setStep('details');
    return;
  }

  setSubmitting(true);
  setError(null);

  try {
    const result = await window.infinity.projects.createChat({
      title: title.trim(),
      tags: parseTagsInput(tagsInput),
      language: 'ru',
      nsfw,
      providerId: selectedProviderId,
      chatModelId: selectedProviderId ? selectedChatModelId : null,
      embeddingModelId: selectedProviderId ? selectedEmbeddingModelId : null,
      settings: {
        filesEnabled,
        memoryEnabled,
      },
    });

    await navigate({
      to: projectSessionPath(result.project.id, result.defaultSession.id),
    });
  } catch (createError) {
    setError(toUserFacingError(createError, t('routes.newProject.createError')));
  } finally {
    setSubmitting(false);
  }
}
```

Use native `select` controls for provider and model choice, styled through CSS Modules:

```tsx
<label className={styles.field}>
  <span>{t('routes.newProject.providerLabel')}</span>
  <select value={selectedProviderId ?? 'later'} onChange={handleProviderChange}>
    <option value="later">{t('routes.newProject.providerLater')}</option>
    {enabledProviders.map((provider) => (
      <option key={provider.id} value={provider.id}>
        {provider.name}
      </option>
    ))}
  </select>
</label>
```

Do not import Node/Electron APIs in renderer. All backend calls go through `window.infinity`.

- [ ] **Step 5: Update wizard CSS**

Modify `src/features/projects/NewProjectScreen.module.css`:

```css
.screen {
  display: grid;
  min-height: 100%;
  place-items: center;
  padding: 32px;
}

.surface {
  display: grid;
  gap: 20px;
}

.stepper,
.actions,
.typeGrid,
.summary,
.field {
  display: grid;
}

.stepper {
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
  color: var(--color-text-muted);
  font-size: 12px;
}

.field {
  gap: 8px;
}

.field span {
  color: var(--color-text-muted);
  font-size: 13px;
}

.field select {
  min-height: 38px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 0 12px;
  background: color-mix(in srgb, var(--color-app-bg) 78%, transparent);
  color: var(--color-text);
}

.checkbox {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--color-text);
}

.error {
  color: var(--color-danger);
  font-size: 13px;
}

.actions {
  grid-template-columns: auto 1fr auto auto;
  align-items: center;
  gap: 10px;
}

@media (max-width: 720px) {
  .actions {
    grid-template-columns: 1fr;
  }
}
```

- [ ] **Step 6: Run wizard tests**

Run:

```powershell
npm run test -- tests/app/new-project-screen.test.tsx tests/app/routing.test.tsx
```

Expected: PASS.

- [ ] **Step 7: Commit Create Project wizard**

Run:

```powershell
git add src/features/projects/NewProjectScreen.tsx src/features/projects/NewProjectScreen.module.css src/shared/i18n/resources.ts tests/app/new-project-screen.test.tsx tests/app/routing.test.tsx
git commit -m "feat: add create project wizard"
```

Expected: commit succeeds.

## Task 7: Integration Verification And Boundary Scans

**Files:**

- Modify: `00plans/v1-rough-implementation-plan.md`
- Verify: `src/main`
- Verify: `src/preload`
- Verify: `src/shared`
- Verify: `src/app`
- Verify: `src/features`
- Verify: `tests`

- [ ] **Step 1: Link the detailed Stage 5 plan**

In `00plans/v1-rough-implementation-plan.md`, under `## Stage 5: Projects screen и Create Project wizard`, add:

```markdown
**Детальный implementation plan:** `00plans/v1-stage-5-projects-screen-create-project-wizard-plan.md`.
```

Expected: Stage 5 matches Stage 0-4 documentation style.

- [ ] **Step 2: Run targeted Stage 5 tests**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/backend-services.test.ts tests/app/project-list-model.test.ts tests/app/new-project-wizard-model.test.ts tests/app/projects-screen.test.tsx tests/app/new-project-screen.test.tsx tests/app/routing.test.tsx
```

Expected: PASS.

- [ ] **Step 3: Run TypeScript typecheck**

Run:

```powershell
npm run typecheck
```

Expected: PASS.

- [ ] **Step 4: Run ESLint**

Run:

```powershell
npm run lint
```

Expected: PASS with zero warnings.

- [ ] **Step 5: Run all tests**

Run:

```powershell
npm run test
```

Expected: PASS.

- [ ] **Step 6: Run production build**

Run:

```powershell
npm run build
```

Expected: PASS.

- [ ] **Step 7: Scan renderer for forbidden imports**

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

- [ ] **Step 8: Scan Zustand boundary**

Run:

```powershell
$stores = Get-ChildItem -Path src\app\state,src\features -Recurse -File -Include *store*.ts,*state*.ts
foreach ($file in $stores) {
  $content = Get-Content -Raw -Encoding UTF8 $file.FullName
  if ($content -match "ProjectDto|SessionDto|ProviderDto|providerId|chatModelId|embeddingModelId|projects:|providers:|sessions:") {
    $file.FullName
  }
}
```

Expected: no output except reviewed false positives in tests or type-only docs. Projects, sessions and provider/model configuration must remain backend/IPC state, not Zustand.

- [ ] **Step 9: Scan Stage 5 IPC channel across contracts, main and preload**

Run:

```powershell
$contracts = Get-Content -Raw -Encoding UTF8 src\shared\ipc\contracts.ts
$handlers = Get-Content -Raw -Encoding UTF8 src\main\ipc\register-ipc-handlers.ts
$preload = Get-Content -Raw -Encoding UTF8 src\preload\index.ts
foreach ($channel in @('projects:createChat')) {
  if ($contracts -notmatch [regex]::Escape("'$channel'")) { throw "Contract missing $channel" }
  if ($handlers -notmatch [regex]::Escape("'$channel'")) { throw "Handler missing $channel" }
  if ($preload -notmatch [regex]::Escape("'$channel'")) { throw "Preload missing $channel" }
}
```

Expected: command exits with code `0`.

- [ ] **Step 10: Optional manual dev verification**

Run:

```powershell
npm run dev
```

Expected manual checks:

- `/projects` loads from backend and does not show sample data.
- Search filters by title/tag/type.
- Advanced filter button toggles NSFW/attention filters.
- `/projects/new` opens a centered wizard.
- Story and Roleplay are visible but disabled.
- Creating a Chat project opens `/projects/:projectId/sessions/:sessionId`.
- Returning to `/projects` shows the newly created project.

- [ ] **Step 11: Commit plan link and verification fixes**

Run:

```powershell
git status --short
git add 00plans/v1-rough-implementation-plan.md src tests
git commit -m "docs: link stage 5 implementation plan"
```

Expected: commit succeeds if the rough-plan link or verification fixes changed files. If there are no changes after previous commits, `git status --short` is clean.

## Acceptance Checklist

- [ ] `projects:createChat` has input and output Zod schemas.
- [ ] `projects:createChat` is exposed through preload as `window.infinity.projects.createChat`.
- [ ] Main IPC validates `projects:createChat` payload before service calls.
- [ ] Backend `projects.createChat()` creates a `chat` project.
- [ ] Backend `projects.createChat()` creates exactly one default active session for the created project.
- [ ] Backend `projects.createChat()` marks the project opened before returning.
- [ ] Projects screen loads projects from `window.infinity.projects.list()`.
- [ ] Projects screen no longer renders hardcoded sample projects.
- [ ] Projects screen has search by title/tags/type/language.
- [ ] Projects screen has basic type filters.
- [ ] Advanced filter button reveals NSFW and attention filters without adding a permanent panel.
- [ ] Projects rows show title, type, tags, language, optional `NSFW`, last opened date and quiet status.
- [ ] `NSFW` is a calm badge, not a danger warning.
- [ ] Last opened dates render as `Сегодня, HH:MM`, `Вчера, HH:MM`, `12 мая 2026`, or `Не открывался`.
- [ ] Projects screen shows loading, empty, filtered-empty and user-facing error states.
- [ ] Create Project wizard shows Chat, Story and Roleplay type choices.
- [ ] Story and Roleplay choices are disabled/future in Stage 5.
- [ ] Wizard validates required project title.
- [ ] Wizard parses comma-separated tags.
- [ ] Wizard lists enabled providers from backend.
- [ ] Wizard allows "Настроить позже" provider mode.
- [ ] Wizard selects default chat and embedding models when provider models exist.
- [ ] Wizard stores minimal Chat settings for memory/files.
- [ ] Wizard calls `projects:createChat` once on final confirmation.
- [ ] After creation, renderer opens `/projects/:projectId/sessions/:sessionId`.
- [ ] Renderer does not import Electron, Node.js, Kysely, SQLite, filesystem, `@main`, or `ipcRenderer`.
- [ ] No canonical domain data is stored in Zustand.
- [ ] `npm run typecheck` passes.
- [ ] `npm run lint` passes.
- [ ] `npm run test` passes.
- [ ] `npm run build` passes.

## Risks And Mitigations

- Risk: renderer orchestrates project and session creation through multiple calls.
  Mitigation: add `projects:createChat` backend method that returns both created entities.

- Risk: wizard grows into provider settings before Stage 6.
  Mitigation: Stage 5 only selects existing provider/model rows and allows "Настроить позже"; API keys, model sync and external adapter setup stay for Stage 6/11.

- Risk: Projects screen becomes a dashboard.
  Mitigation: keep a centered list, one primary action, compact filters, quiet statuses and no persistent sidebars or metrics.

- Risk: future project types look available but cannot be created.
  Mitigation: show Story/Roleplay as disabled with future copy, while Chat remains the only enabled type.

- Risk: project date formatting becomes timezone-flaky in tests.
  Mitigation: helper accepts `now` and formats time with explicit `Europe/Kiev` timezone in tests.

- Risk: new helper modules import renderer-only UI types into shared/main code.
  Mitigation: helpers live under `src/features/projects` and are consumed only by renderer tests/components.

- Risk: `projects:createChat` is not transactionally atomic.
  Mitigation: Stage 5 keeps service orchestration small and tested. If partial project/session creation becomes observable, add a focused transaction refactor around repository creation in a later fix.

## Self-Review

- Spec coverage: this plan covers Projects screen, project rows, search/filtering, NSFW badge, human-readable dates, Create Project wizard steps, Chat-only creation, provider/model selection, default session creation and post-create navigation.
- Current-state fit: it extends existing Stage 3/4 IPC, services, repositories, routing and placeholder project screens instead of changing architecture.
- Scope check: it does not implement chat runtime, provider adapters, external API keys, model sync, files/RAG, memory review, message search, TanStack Query, React Hook Form or Playwright.
- Placeholder scan: the plan names concrete files, tests, schemas, channels, helper functions, commands, expected outputs and commit messages.
- Type consistency: channel names, bridge methods, service methods and tests use `projects:createChat`, `createChat`, `defaultSession`, `providerId`, `chatModelId`, and `embeddingModelId` consistently.

## Execution Handoff

Plan complete and saved to `00plans/v1-stage-5-projects-screen-create-project-wizard-plan.md`.

Two execution options:

1. Subagent-Driven - dispatch a fresh subagent per task, review between tasks, fast iteration.
2. Inline Execution - execute tasks in this session using batch checkpoints.
