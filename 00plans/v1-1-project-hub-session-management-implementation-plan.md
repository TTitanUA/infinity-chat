# Project Hub Session Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the project-route auto-redirect with a full project hub that manages sessions, project settings, project memory, project search, project archive state, and destructive project/session actions.

**Architecture:** Add project lifecycle and session lifecycle APIs in the main process, expose them through typed IPC and preload, then rebuild `/projects/:projectId` as a project-owned screen. Reuse existing shared UI primitives, `ProjectsScreen` row rhythm, `ProjectSettingsOverlay`, `MemoryReviewDrawer`, and chat search behavior while separating project scope from session scope.

**Tech Stack:** Electron, React 19, TypeScript strict mode, TanStack Router, TanStack Query, Zod IPC contracts, Kysely/Postgres, CSS Modules, Vitest, React Testing Library.

---

## Product Decisions

- `/projects/:projectId` is a project hub route and must not redirect to a session.
- `/projects/:projectId/sessions/:sessionId` remains the chat route.
- `projects.status` is canonical and supports `active` and `archived`.
- `ProjectsScreen` hides archived projects by default and exposes an advanced filter to show them.
- Deleting a project is physical deletion after confirmation.
- `sessions.status` already supports `active` and `archived`; this stage adds renderer and IPC management around it.
- Session deletion is physical deletion after confirmation.
- Project search from the hub is project-only. Session/project scope switching remains available from chat search.
- Project memory from the hub opens `MemoryReviewDrawer` with `sessionId: null`.
- `ProjectSettingsOverlay` gets a project-level `Общее` tab and should move from `features/chat` to `features/projects` or a neutral shared feature path during implementation if imports start pointing from projects to chat.

## File Map

### Database, Contracts, Services

- Create: `migrations/postgres/0010_project_status_lifecycle.sql`
- Modify: `src/main/db/postgres-migrations.ts`
- Modify: `src/main/db/schema.ts`
- Modify: `src/main/db/repositories/projects.ts`
- Modify: `src/main/db/repositories/sessions.ts`
- Modify: `src/main/services/projects-service.ts`
- Modify: `src/main/services/sessions-service.ts`
- Modify: `src/main/services/mappers.ts`
- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`

### Renderer

- Modify: `src/app/routing/routes.tsx`
- Modify: `src/app/routing/routePaths.ts`
- Modify: `src/app/shell/GlobalOverlayHost.tsx`
- Modify: `src/app/state/ui-store.ts`
- Modify: `src/features/projects/ProjectScreen.tsx`
- Modify: `src/features/projects/ProjectWorkspace.module.css`
- Modify: `src/features/projects/ProjectsScreen.tsx`
- Modify: `src/features/projects/ProjectsScreen.module.css`
- Modify: `src/features/projects/project-list-model.ts`
- Create: `src/features/projects/project-session-list-model.ts`
- Create: `src/features/projects/ProjectSearchOverlay.tsx`
- Modify or move: `src/features/chat/ChatSearchOverlay.tsx`
- Modify or move: `src/features/chat/ProjectSettingsOverlay.tsx`
- Modify: `src/features/memory/MemoryReviewDrawer.tsx`
- Modify: `src/features/chat/ChatScreen.tsx`
- Modify: `src/shared/i18n/resources.ts`

### Tests

- Modify: `tests/shared/ipc-contracts.test.ts`
- Modify: `tests/preload/domain-api.test.ts`
- Modify: `tests/main/ipc/register-ipc-handlers.test.ts`
- Modify: `tests/main/db/repositories.test.ts`
- Modify: `tests/main/services/backend-services.test.ts`
- Modify: `tests/app/routing.test.tsx`
- Modify: `tests/app/projects-screen.test.tsx`
- Create: `tests/app/project-screen.test.tsx`
- Modify: `tests/app/chat-search-overlay.test.tsx`
- Modify: `tests/app/memory-review-overlay.test.tsx`
- Modify: `tests/app/project-session-runtime.test.tsx`

## IPC Contract Shape

Add or update these contracts:

```ts
export const projectStatusSchema = z.enum(['active', 'archived']);

export const listProjectsInputSchema = z
  .object({
    includeArchived: z.boolean().default(false),
  })
  .strict()
  .default({});

export const updateProjectDetailsInputSchema = z
  .object({
    id: entityIdSchema,
    title: nonEmptyTextSchema.optional(),
    nsfw: z.boolean().optional(),
    status: projectStatusSchema.optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.title === undefined && input.nsfw === undefined && input.status === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'At least one project detail field must be updated.',
        path: [],
      });
    }
  });

export const deleteProjectInputSchema = z.object({ id: entityIdSchema }).strict();
export const deleteProjectResultSchema = z.object({ id: entityIdSchema }).strict();

export const updateSessionInputSchema = z
  .object({
    id: entityIdSchema,
    title: nonEmptyTextSchema.optional(),
    status: z.enum(['active', 'archived']).optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.title === undefined && input.status === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'At least one session field must be updated.',
        path: [],
      });
    }
  });

export const deleteSessionInputSchema = z.object({ id: entityIdSchema }).strict();
export const deleteSessionResultSchema = z
  .object({
    id: entityIdSchema,
    projectId: entityIdSchema,
  })
  .strict();
```

Channel additions:

```ts
'projects:updateDetails': {
  input: updateProjectDetailsInputSchema,
  output: projectDtoSchema,
},
'projects:delete': {
  input: deleteProjectInputSchema,
  output: deleteProjectResultSchema,
},
'sessions:update': {
  input: updateSessionInputSchema,
  output: sessionDtoSchema,
},
'sessions:delete': {
  input: deleteSessionInputSchema,
  output: deleteSessionResultSchema,
},
```

## Task 1: Add Project Status And Lifecycle Contracts

**Files:**
- Create: `migrations/postgres/0010_project_status_lifecycle.sql`
- Modify: `src/main/db/postgres-migrations.ts`
- Modify: `src/main/db/schema.ts`
- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/main/services/mappers.ts`
- Test: `tests/shared/ipc-contracts.test.ts`
- Test: `tests/main/db/repositories.test.ts`

- [ ] **Step 1: Write failing IPC contract tests**

Add assertions to `tests/shared/ipc-contracts.test.ts`:

```ts
it('validates project and session lifecycle contracts', () => {
  expect(isIpcChannel('projects:updateDetails')).toBe(true);
  expect(isIpcChannel('projects:delete')).toBe(true);
  expect(isIpcChannel('sessions:update')).toBe(true);
  expect(isIpcChannel('sessions:delete')).toBe(true);

  expect(ipcContracts['projects:list'].input.parse(undefined)).toEqual({
    includeArchived: false,
  });
  expect(ipcContracts['projects:list'].input.parse({ includeArchived: true })).toEqual({
    includeArchived: true,
  });
  expect(
    ipcContracts['projects:updateDetails'].input.parse({
      id: 'project-1',
      title: 'Новый проект',
      nsfw: true,
      status: 'archived',
    }),
  ).toEqual({
    id: 'project-1',
    title: 'Новый проект',
    nsfw: true,
    status: 'archived',
  });
  expect(
    ipcContracts['projects:updateDetails'].input.safeParse({ id: 'project-1' }).success,
  ).toBe(false);
  expect(
    ipcContracts['sessions:update'].input.parse({
      id: 'session-1',
      title: 'Глава 2',
      status: 'archived',
    }),
  ).toEqual({
    id: 'session-1',
    title: 'Глава 2',
    status: 'archived',
  });
  expect(ipcContracts['sessions:delete'].output.parse({
    id: 'session-1',
    projectId: 'project-1',
  })).toEqual({
    id: 'session-1',
    projectId: 'project-1',
  });
});
```

- [ ] **Step 2: Write failing repository smoke assertions**

Extend `tests/main/db/repositories.test.ts` in the existing project/session test:

```ts
expect(project).toMatchObject({
  status: 'active',
});
```

Add a focused test:

```ts
it('persists project archive status for active-only project listings', async () => {
  const { cleanup, repos } = await createMigratedRepositories();

  try {
    const active = await repos.projects.createProject({
      title: 'Active Project',
      type: 'chat',
      tags: [],
    });
    const archived = await repos.projects.createProject({
      title: 'Archived Project',
      type: 'chat',
      tags: [],
    });

    await repos.projects.updateProjectDetails({
      id: archived.id,
      status: 'archived',
    });

    await expect(repos.projects.listProjects()).resolves.toEqual([
      expect.objectContaining({ id: active.id, status: 'active' }),
    ]);
    await expect(repos.projects.listProjects({ includeArchived: true })).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: active.id, status: 'active' }),
        expect.objectContaining({ id: archived.id, status: 'archived' }),
      ]),
    );
  } finally {
    await cleanup();
  }
});
```

- [ ] **Step 3: Run red**

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/main/db/repositories.test.ts
```

Expected: FAIL because `projects.status`, lifecycle contracts, and repository methods do not exist.

- [ ] **Step 4: Add Postgres migration**

Create `migrations/postgres/0010_project_status_lifecycle.sql`:

```sql
ALTER TABLE projects
  ADD COLUMN status text NOT NULL DEFAULT 'active'
  CHECK (status IN ('active', 'archived'));

CREATE INDEX idx_projects_status_updated_at
  ON projects(status, updated_at DESC);
```

Modify `src/main/db/postgres-migrations.ts`:

```ts
import projectStatusLifecycleSql from '../../../migrations/postgres/0010_project_status_lifecycle.sql?raw';
```

Append to `postgresMigrations`:

```ts
{
  id: '0010_project_status_lifecycle',
  name: 'project status lifecycle',
  sql: projectStatusLifecycleSql,
},
```

- [ ] **Step 5: Update schema and DTO**

In `src/main/db/schema.ts`, update `ProjectsTable`:

```ts
status: 'active' | 'archived';
```

In `src/shared/ipc/contracts.ts`, add `projectStatusSchema`, add `status` to `projectDtoSchema`, change `projects:list` input to `listProjectsInputSchema`, and add the lifecycle contracts from the "IPC Contract Shape" section.

In `src/main/services/mappers.ts`, update `mapProject`:

```ts
status: row.status,
```

- [ ] **Step 6: Run green for contracts and migration smoke**

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/main/db/repositories.test.ts
```

Expected: PASS after repository methods from Task 2 are also implemented. If only Task 1 is being executed, expect the contract test to pass and repository test to remain red until Task 2.

## Task 2: Implement Project And Session Lifecycle Repositories And Services

**Files:**
- Modify: `src/main/db/repositories/projects.ts`
- Modify: `src/main/db/repositories/sessions.ts`
- Modify: `src/main/services/projects-service.ts`
- Modify: `src/main/services/sessions-service.ts`
- Test: `tests/main/db/repositories.test.ts`
- Test: `tests/main/services/backend-services.test.ts`

- [ ] **Step 1: Write failing backend service tests**

Add to `tests/main/services/backend-services.test.ts`:

```ts
it('updates, archives, restores and deletes projects through services', async () => {
  const fixture = await createBackendFixture();

  try {
    const project = await fixture.backend.services.projects.create({
      title: 'Lifecycle Project',
      type: 'chat',
      tags: [],
    });

    await expect(
      fixture.backend.services.projects.updateDetails({
        id: project.id,
        title: 'Renamed Project',
        nsfw: true,
        status: 'archived',
      }),
    ).resolves.toEqual(
      expect.objectContaining({
        id: project.id,
        title: 'Renamed Project',
        nsfw: true,
        status: 'archived',
      }),
    );

    await expect(fixture.backend.services.projects.list()).resolves.toEqual([]);
    await expect(
      fixture.backend.services.projects.list({ includeArchived: true }),
    ).resolves.toEqual([
      expect.objectContaining({ id: project.id, status: 'archived' }),
    ]);

    await expect(fixture.backend.services.projects.delete({ id: project.id })).resolves.toEqual({
      id: project.id,
    });
    await expect(fixture.backend.services.projects.get({ id: project.id })).resolves.toBeNull();
  } finally {
    await fixture.cleanup();
  }
});

it('updates and deletes sessions through services', async () => {
  const fixture = await createBackendFixture();

  try {
    const project = await fixture.backend.services.projects.create({
      title: 'Session Project',
      type: 'chat',
      tags: [],
    });
    const session = await fixture.backend.services.sessions.create({
      projectId: project.id,
      title: 'Session One',
    });

    await expect(
      fixture.backend.services.sessions.update({
        id: session.id,
        title: 'Renamed Session',
        status: 'archived',
      }),
    ).resolves.toEqual(
      expect.objectContaining({
        id: session.id,
        title: 'Renamed Session',
        status: 'archived',
      }),
    );

    await expect(fixture.backend.services.sessions.delete({ id: session.id })).resolves.toEqual({
      id: session.id,
      projectId: project.id,
    });
    await expect(fixture.backend.services.sessions.get({ id: session.id })).resolves.toBeNull();
  } finally {
    await fixture.cleanup();
  }
});
```

- [ ] **Step 2: Run red**

```powershell
npm test -- tests/main/services/backend-services.test.ts tests/main/db/repositories.test.ts
```

Expected: FAIL because service and repository methods are missing.

- [ ] **Step 3: Update project repository**

In `src/main/db/repositories/projects.ts`, extend types:

```ts
export type ListProjectsInput = {
  readonly includeArchived?: boolean;
};

export type UpdateProjectDetailsInput = {
  readonly id: string;
  readonly title?: string;
  readonly nsfw?: boolean;
  readonly status?: 'active' | 'archived';
};
```

Add methods to `ProjectsRepository`:

```ts
listProjects(input?: ListProjectsInput): Promise<ProjectRow[]>;
updateProjectDetails(input: UpdateProjectDetailsInput): Promise<ProjectRow>;
deleteProject(id: string): Promise<ProjectRow | null>;
```

Implement `listProjects`:

```ts
let query = db
  .selectFrom('projects')
  .selectAll()
  .$if(input?.includeArchived !== true, (builder) => builder.where('status', '=', 'active'))
  .orderBy(sql`last_opened_at IS NULL`, 'asc')
  .orderBy('last_opened_at', 'desc')
  .orderBy('updated_at', 'desc');

return query.execute();
```

Implement details update:

```ts
const timestamp = nowIso();

return db
  .updateTable('projects')
  .set({
    ...(input.title === undefined ? {} : { title: input.title }),
    ...(input.nsfw === undefined ? {} : { nsfw: input.nsfw }),
    ...(input.status === undefined ? {} : { status: input.status }),
    updated_at: timestamp,
  })
  .where('id', '=', input.id)
  .returningAll()
  .executeTakeFirstOrThrow();
```

Implement delete:

```ts
return (
  (await db
    .deleteFrom('projects')
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst()) ?? null
);
```

Set `status: 'active'` in `createProject` and `createChatProjectWithDefaultSession`.

- [ ] **Step 4: Update session repository**

In `src/main/db/repositories/sessions.ts`, add:

```ts
export type UpdateSessionInput = {
  readonly id: string;
  readonly title?: string;
  readonly status?: 'active' | 'archived';
};
```

Add methods:

```ts
updateSession(input: UpdateSessionInput): Promise<SessionRow>;
deleteSession(id: string): Promise<SessionRow | null>;
```

Implementation:

```ts
const timestamp = nowIso();

return db
  .updateTable('sessions')
  .set({
    ...(input.title === undefined ? {} : { title: input.title }),
    ...(input.status === undefined ? {} : { status: input.status }),
    updated_at: timestamp,
  })
  .where('id', '=', input.id)
  .returningAll()
  .executeTakeFirstOrThrow();
```

Delete:

```ts
return (
  (await db
    .deleteFrom('sessions')
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst()) ?? null
);
```

- [ ] **Step 5: Update services**

In `src/main/services/projects-service.ts`, extend `ProjectsService`:

```ts
list(input?: IpcRequest<'projects:list'>): Promise<IpcResponse<'projects:list'>>;
updateDetails(
  input: IpcRequest<'projects:updateDetails'>,
): Promise<IpcResponse<'projects:updateDetails'>>;
delete(input: IpcRequest<'projects:delete'>): Promise<IpcResponse<'projects:delete'>>;
```

Implementation:

```ts
async list(input) {
  const parsed = ipcContracts['projects:list'].input.parse(input);
  return (await repositories.projects.listProjects(parsed)).map(mapProject);
}

async updateDetails(input) {
  const parsed = ipcContracts['projects:updateDetails'].input.parse(input);
  const existing = await repositories.projects.getProject(parsed.id);

  if (!existing) {
    throw new RangeError('Проект недоступен.');
  }

  return mapProject(await repositories.projects.updateProjectDetails(parsed));
}

async delete(input) {
  const parsed = ipcContracts['projects:delete'].input.parse(input);
  const deleted = await repositories.projects.deleteProject(parsed.id);

  if (!deleted) {
    throw new RangeError('Проект недоступен.');
  }

  return { id: deleted.id };
}
```

In `src/main/services/sessions-service.ts`, add:

```ts
update(input: IpcRequest<'sessions:update'>): Promise<IpcResponse<'sessions:update'>>;
delete(input: IpcRequest<'sessions:delete'>): Promise<IpcResponse<'sessions:delete'>>;
```

Implementation:

```ts
async update(input) {
  const parsed = ipcContracts['sessions:update'].input.parse(input);
  const existing = await repositories.sessions.getSession(parsed.id);

  if (!existing) {
    throw new RangeError('Сессия недоступна.');
  }

  return mapSession(await repositories.sessions.updateSession(parsed));
}

async delete(input) {
  const parsed = ipcContracts['sessions:delete'].input.parse(input);
  const deleted = await repositories.sessions.deleteSession(parsed.id);

  if (!deleted) {
    throw new RangeError('Сессия недоступна.');
  }

  return { id: deleted.id, projectId: deleted.project_id };
}
```

- [ ] **Step 6: Run green**

```powershell
npm test -- tests/main/services/backend-services.test.ts tests/main/db/repositories.test.ts
```

Expected: PASS.

## Task 3: Expose Lifecycle APIs Through IPC And Preload

**Files:**
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Test: `tests/preload/domain-api.test.ts`
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`

- [ ] **Step 1: Write failing preload bridge tests**

In `tests/preload/domain-api.test.ts`, call:

```ts
await bridge.projects.list({ includeArchived: true });
await bridge.projects.updateDetails({
  id: 'project-1',
  title: 'Renamed Project',
  nsfw: true,
  status: 'archived',
});
await bridge.projects.delete({ id: 'project-1' });
await bridge.sessions.update({
  id: 'session-1',
  title: 'Renamed Session',
  status: 'archived',
});
await bridge.sessions.delete({ id: 'session-1' });
```

Assert:

```ts
expect(electronMock.invoke).toHaveBeenCalledWith('projects:list', { includeArchived: true });
expect(electronMock.invoke).toHaveBeenCalledWith('projects:updateDetails', {
  id: 'project-1',
  title: 'Renamed Project',
  nsfw: true,
  status: 'archived',
});
expect(electronMock.invoke).toHaveBeenCalledWith('projects:delete', { id: 'project-1' });
expect(electronMock.invoke).toHaveBeenCalledWith('sessions:update', {
  id: 'session-1',
  title: 'Renamed Session',
  status: 'archived',
});
expect(electronMock.invoke).toHaveBeenCalledWith('sessions:delete', { id: 'session-1' });
```

- [ ] **Step 2: Write failing IPC handler route tests**

In `tests/main/ipc/register-ipc-handlers.test.ts`, extend `registers domain handlers and disposes them`:

```ts
expect(mock.ipcMain.handle).toHaveBeenCalledWith('projects:updateDetails', expect.any(Function));
expect(mock.ipcMain.handle).toHaveBeenCalledWith('projects:delete', expect.any(Function));
expect(mock.ipcMain.handle).toHaveBeenCalledWith('sessions:update', expect.any(Function));
expect(mock.ipcMain.handle).toHaveBeenCalledWith('sessions:delete', expect.any(Function));
```

Add a route-through test:

```ts
it('routes project and session lifecycle requests through typed services', async () => {
  const mock = createIpcMainMock();
  const services = createServicesMock();
  registerIpcHandlers(mock.ipcMain, services);

  await mock.handlers.get('projects:list')?.({}, { includeArchived: true });
  await mock.handlers.get('projects:updateDetails')?.({}, {
    id: 'project-1',
    title: 'Renamed Project',
    status: 'archived',
  });
  await mock.handlers.get('projects:delete')?.({}, { id: 'project-1' });
  await mock.handlers.get('sessions:update')?.({}, {
    id: 'session-1',
    title: 'Renamed Session',
  });
  await mock.handlers.get('sessions:delete')?.({}, { id: 'session-1' });

  expect(services.projects.list).toHaveBeenCalledWith({ includeArchived: true });
  expect(services.projects.updateDetails).toHaveBeenCalledWith({
    id: 'project-1',
    title: 'Renamed Project',
    status: 'archived',
  });
  expect(services.projects.delete).toHaveBeenCalledWith({ id: 'project-1' });
  expect(services.sessions.update).toHaveBeenCalledWith({
    id: 'session-1',
    title: 'Renamed Session',
  });
  expect(services.sessions.delete).toHaveBeenCalledWith({ id: 'session-1' });
});
```

- [ ] **Step 3: Run red**

```powershell
npm test -- tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: FAIL because bridge and handlers are missing.

- [ ] **Step 4: Update `ElectronBridge`**

In `src/shared/lib/electron-api.ts`:

```ts
export type ProjectsBridge = {
  readonly list: (
    input?: IpcRequest<'projects:list'>,
  ) => Promise<IpcResponse<'projects:list'>>;
  readonly get: (input: IpcRequest<'projects:get'>) => Promise<IpcResponse<'projects:get'>>;
  readonly create: (
    input: IpcRequest<'projects:create'>,
  ) => Promise<IpcResponse<'projects:create'>>;
  readonly createChat: (
    input: IpcRequest<'projects:createChat'>,
  ) => Promise<IpcResponse<'projects:createChat'>>;
  readonly getConfiguration: (
    input: IpcRequest<'projects:getConfiguration'>,
  ) => Promise<IpcResponse<'projects:getConfiguration'>>;
  readonly updateConfiguration: (
    input: IpcRequest<'projects:updateConfiguration'>,
  ) => Promise<IpcResponse<'projects:updateConfiguration'>>;
  readonly updateDetails: (
    input: IpcRequest<'projects:updateDetails'>,
  ) => Promise<IpcResponse<'projects:updateDetails'>>;
  readonly delete: (
    input: IpcRequest<'projects:delete'>,
  ) => Promise<IpcResponse<'projects:delete'>>;
};
```

Update `SessionsBridge`:

```ts
readonly update: (
  input: IpcRequest<'sessions:update'>,
) => Promise<IpcResponse<'sessions:update'>>;
readonly delete: (
  input: IpcRequest<'sessions:delete'>,
) => Promise<IpcResponse<'sessions:delete'>>;
```

- [ ] **Step 5: Update preload**

In `src/preload/index.ts`:

```ts
projects: {
  list: (input) => invokeDomain('projects:list', input),
  get: (input) => invokeDomain('projects:get', input),
  create: (input) => invokeDomain('projects:create', input),
  createChat: (input) => invokeDomain('projects:createChat', input),
  getConfiguration: (input) => invokeDomain('projects:getConfiguration', input),
  updateConfiguration: (input) => invokeDomain('projects:updateConfiguration', input),
  updateDetails: (input) => invokeDomain('projects:updateDetails', input),
  delete: (input) => invokeDomain('projects:delete', input),
},
sessions: {
  list: (input) => invokeDomain('sessions:list', input),
  get: (input) => invokeDomain('sessions:get', input),
  create: (input) => invokeDomain('sessions:create', input),
  update: (input) => invokeDomain('sessions:update', input),
  delete: (input) => invokeDomain('sessions:delete', input),
},
```

- [ ] **Step 6: Update IPC handlers**

In `src/main/ipc/register-ipc-handlers.ts`, update handlers:

```ts
'projects:list': async (payload) =>
  ok(await services.projects.list(ipcContracts['projects:list'].input.parse(payload))),
'projects:updateDetails': async (payload) =>
  ok(
    await services.projects.updateDetails(
      ipcContracts['projects:updateDetails'].input.parse(payload),
    ),
  ),
'projects:delete': async (payload) =>
  ok(await services.projects.delete(ipcContracts['projects:delete'].input.parse(payload))),
'sessions:update': async (payload) =>
  ok(await services.sessions.update(ipcContracts['sessions:update'].input.parse(payload))),
'sessions:delete': async (payload) =>
  ok(await services.sessions.delete(ipcContracts['sessions:delete'].input.parse(payload))),
```

- [ ] **Step 7: Run green**

```powershell
npm test -- tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: PASS.

## Task 4: Add Archived Project Filtering To Projects Screen

**Files:**
- Modify: `src/features/projects/project-list-model.ts`
- Modify: `src/features/projects/ProjectsScreen.tsx`
- Modify: `src/features/projects/ProjectsScreen.module.css`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/projects-screen.test.tsx`

- [ ] **Step 1: Write failing project list tests**

Update project fixtures in `tests/app/projects-screen.test.tsx` with `status: 'active'` and add an archived project:

```ts
{
  chatModelId: null,
  createdAt: '2026-05-18T08:30:00.000Z',
  embeddingModelId: null,
  id: 'archived-chat',
  language: 'ru',
  lastOpenedAt: '2026-05-18T08:35:00.000Z',
  nsfw: false,
  providerId: null,
  status: 'archived',
  tags: ['архив'],
  title: 'Архивный чат',
  type: 'chat',
  updatedAt: '2026-05-18T08:35:00.000Z',
}
```

Add test:

```ts
it('hides archived projects by default and loads them through the advanced filter', async () => {
  renderProjectsRoute();

  expect(await screen.findByText('Личный ассистент')).toBeInTheDocument();
  expect(screen.queryByText('Архивный чат')).not.toBeInTheDocument();
  expect(projectsList).toHaveBeenCalledWith();

  fireEvent.click(screen.getByRole('button', { name: 'Расширенные фильтры' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Показывать архивные' }));

  await waitFor(() => {
    expect(projectsList).toHaveBeenLastCalledWith({ includeArchived: true });
  });
  expect(await screen.findByText('Архивный чат')).toBeInTheDocument();
  expect(screen.getByText('Архив')).toBeInTheDocument();
});
```

- [ ] **Step 2: Run red**

```powershell
npm test -- tests/app/projects-screen.test.tsx
```

Expected: FAIL because include-archived loading and archived badge are missing.

- [ ] **Step 3: Update model**

In `src/features/projects/project-list-model.ts`, add:

```ts
export type ProjectStatusTone = 'success' | 'warning' | 'info';

export type ProjectFilters = {
  readonly query: string;
  readonly type: ProjectTypeFilter;
  readonly includeArchived?: boolean;
  readonly includeNsfw?: boolean;
  readonly needsAttentionOnly?: boolean;
};
```

Update status:

```ts
export type ProjectStatus = {
  readonly labelKey: 'ready' | 'providerRequired' | 'archived';
  readonly tone: ProjectStatusTone;
};

export function getProjectStatus(project: ProjectListItem): ProjectStatus {
  if (project.status === 'archived') {
    return {
      labelKey: 'archived',
      tone: 'info',
    };
  }

  if (!project.providerId || !project.chatModelId) {
    return {
      labelKey: 'providerRequired',
      tone: 'warning',
    };
  }

  return {
    labelKey: 'ready',
    tone: 'success',
  };
}
```

In `filterProjects`, add:

```ts
if (!filters.includeArchived && project.status === 'archived') {
  return false;
}
```

- [ ] **Step 4: Update `ProjectsScreen` loading**

Use `includeArchived` as a stateful backend filter:

```ts
const [includeArchived, setIncludeArchived] = useState(false);
```

Change loader effect:

```ts
const projects: IpcResponse<'projects:list'> = await window.infinity.projects.list(
  includeArchived ? { includeArchived: true } : undefined,
);
```

Add `includeArchived` to the effect dependencies and filter input.

Add checkbox:

```tsx
<label className={styles.checkboxLabel}>
  <input
    checked={includeArchived}
    onChange={(event) => setIncludeArchived(event.target.checked)}
    type="checkbox"
  />
  <span>{t('routes.projects.includeArchived')}</span>
</label>
```

- [ ] **Step 5: Update i18n**

In `src/shared/i18n/resources.ts`:

```ts
includeArchived: 'Показывать архивные',
status: {
  ready: 'Готов',
  providerRequired: 'Требуется провайдер',
  archived: 'Архив',
},
```

- [ ] **Step 6: Run green**

```powershell
npm test -- tests/app/projects-screen.test.tsx
```

Expected: PASS.

## Task 5: Build Project Hub Session Model And Screen

**Files:**
- Create: `src/features/projects/project-session-list-model.ts`
- Modify: `src/features/projects/ProjectScreen.tsx`
- Modify: `src/features/projects/ProjectWorkspace.module.css`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/routing.test.tsx`
- Create: `tests/app/project-screen.test.tsx`

- [ ] **Step 1: Write failing routing test**

In `tests/app/routing.test.tsx`, change the project route expectation:

```ts
['/projects/personal-assistant', 'Личный ассистент'],
```

Replace the redirect test with:

```ts
it('keeps project overview route open and renders sessions', async () => {
  const router = renderRoute('/projects/personal-assistant');

  expect(await screen.findByRole('heading', { name: 'Личный ассистент' })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe('/projects/personal-assistant');
  expect(screen.getByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
});
```

- [ ] **Step 2: Write focused ProjectScreen tests**

Create `tests/app/project-screen.test.tsx` with fixtures for a project and two sessions. Include tests:

```ts
it('loads project and sessions and opens a session row', async () => {
  const router = renderProjectRoute('/projects/project-1');

  expect(await screen.findByRole('heading', { name: 'Личный ассистент' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('link', { name: /Основная сессия/ }));

  await waitFor(() => {
    expect(router.state.location.pathname).toBe('/projects/project-1/sessions/session-1');
  });
});

it('creates a session and opens it', async () => {
  const router = renderProjectRoute('/projects/project-1');

  fireEvent.click(await screen.findByRole('button', { name: 'Новая сессия' }));

  await waitFor(() => {
    expect(window.infinity.sessions.create).toHaveBeenCalledWith({
      projectId: 'project-1',
      title: 'Новая сессия',
    });
  });
  expect(router.state.location.pathname).toBe('/projects/project-1/sessions/session-new');
});

it('filters active archived and all sessions', async () => {
  renderProjectRoute('/projects/project-1');

  expect(await screen.findByText('Основная сессия')).toBeInTheDocument();
  expect(screen.queryByText('Архивная сессия')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab', { name: 'Архивные' }));
  expect(await screen.findByText('Архивная сессия')).toBeInTheDocument();
  expect(screen.queryByText('Основная сессия')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab', { name: 'Все' }));
  expect(screen.getByText('Основная сессия')).toBeInTheDocument();
  expect(screen.getByText('Архивная сессия')).toBeInTheDocument();
});
```

- [ ] **Step 3: Run red**

```powershell
npm test -- tests/app/routing.test.tsx tests/app/project-screen.test.tsx
```

Expected: FAIL because `ProjectScreen` still redirects.

- [ ] **Step 4: Add session list model**

Create `src/features/projects/project-session-list-model.ts`:

```ts
import type { IpcResponse } from '@shared/ipc';

export type ProjectSessionListItem = IpcResponse<'sessions:list'>[number];
export type SessionStatusFilter = 'active' | 'archived' | 'all';

const sessionDateFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  month: '2-digit',
  timeZone: 'Europe/Kiev',
});

export function filterProjectSessions(
  sessions: readonly ProjectSessionListItem[],
  filter: SessionStatusFilter,
): ProjectSessionListItem[] {
  if (filter === 'all') {
    return [...sessions];
  }

  return sessions.filter((session) => session.status === filter);
}

export function formatSessionActivityDate(session: ProjectSessionListItem): string {
  const value = session.lastMessageAt ?? session.createdAt;
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return sessionDateFormatter.format(date);
}
```

- [ ] **Step 5: Rewrite `ProjectScreen` as hub**

Remove redirect effect. Use local state or TanStack Query. If keeping local state, use this state shape:

```ts
type ProjectHubState =
  | { readonly status: 'loading' }
  | {
      readonly status: 'loaded';
      readonly project: IpcResponse<'projects:get'>;
      readonly sessions: readonly IpcResponse<'sessions:list'>;
    }
  | { readonly status: 'not-found' }
  | { readonly status: 'error' };
```

Load:

```ts
const [project, sessions] = await Promise.all([
  window.infinity.projects.get({ id: projectId }),
  window.infinity.sessions.list({ projectId }),
]);
```

Create session:

```ts
const session = await window.infinity.sessions.create({
  projectId,
  title: t('routes.project.newSessionDefaultTitle'),
});
void navigate({ to: projectSessionPath(projectId, session.id) });
```

Render header, toolbar, `SegmentedControl`, and rows. Row link:

```tsx
<Link
  className={styles.sessionRow}
  key={session.id}
  to={projectSessionPath(projectId, session.id)}
>
```

- [ ] **Step 6: Add styles based on `ProjectsScreen`**

In `ProjectWorkspace.module.css`, add classes:

```css
.screen {
  width: min(var(--screen-width), calc(100vw - 40px));
  margin: 0 auto;
  padding: 112px 0 48px;
}

.header,
.toolbar,
.sessionMeta,
.sessionActions {
  display: flex;
  align-items: center;
}

.header {
  justify-content: space-between;
  gap: 24px;
  margin-bottom: 24px;
}

.titleBlock {
  display: grid;
  gap: 10px;
  min-width: 0;
}

.titleBlock h1 {
  margin: 0;
  font-size: 30px;
  font-weight: 600;
  letter-spacing: 0;
}

.toolbar {
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 18px;
}

.sessionList {
  border-top: 1px solid var(--color-border);
}

.sessionRow {
  display: grid;
  grid-template-columns: minmax(220px, 1fr) auto;
  gap: 18px;
  align-items: center;
  min-height: 72px;
  border-bottom: 1px solid var(--color-border);
  padding: 0 16px;
  color: var(--color-text);
  text-decoration: none;
}
```

- [ ] **Step 7: Add i18n**

In `routes.project`:

```ts
backToProjects: 'К проектам',
newSession: 'Новая сессия',
newSessionDefaultTitle: 'Новая сессия',
sessionsTitle: 'Сессии',
sessionsLoading: 'Загружаем сессии...',
notFound: 'Проект не найден.',
loadError: 'Не удалось загрузить проект.',
createSessionError: 'Не удалось создать сессию.',
sessionFilters: {
  active: 'Активные',
  archived: 'Архивные',
  all: 'Все',
},
sessionStatus: {
  active: 'Активна',
  archived: 'Архив',
},
```

- [ ] **Step 8: Run green**

```powershell
npm test -- tests/app/routing.test.tsx tests/app/project-screen.test.tsx
```

Expected: PASS.

## Task 6: Add Session Row Management

**Files:**
- Modify: `src/features/projects/ProjectScreen.tsx`
- Modify: `src/features/projects/ProjectWorkspace.module.css`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/project-screen.test.tsx`

- [ ] **Step 1: Write failing session management tests**

Add to `tests/app/project-screen.test.tsx`:

```ts
it('renames a session from the project hub', async () => {
  renderProjectRoute('/projects/project-1');

  fireEvent.click(await screen.findByRole('button', { name: 'Переименовать сессию Основная сессия' }));
  fireEvent.change(screen.getByLabelText('Название сессии'), {
    target: { value: 'Новая глава' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

  await waitFor(() => {
    expect(window.infinity.sessions.update).toHaveBeenCalledWith({
      id: 'session-1',
      title: 'Новая глава',
    });
  });
});

it('archives restores and deletes a session from the project hub', async () => {
  renderProjectRoute('/projects/project-1');

  fireEvent.click(await screen.findByRole('button', { name: 'Архивировать сессию Основная сессия' }));
  await waitFor(() => {
    expect(window.infinity.sessions.update).toHaveBeenCalledWith({
      id: 'session-1',
      status: 'archived',
    });
  });

  fireEvent.click(screen.getByRole('tab', { name: 'Архивные' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Восстановить сессию Архивная сессия' }));
  await waitFor(() => {
    expect(window.infinity.sessions.update).toHaveBeenCalledWith({
      id: 'session-archived',
      status: 'active',
    });
  });

  fireEvent.click(screen.getByRole('button', { name: 'Удалить сессию Архивная сессия' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Удалить сессию?' })).getByRole('button', {
    name: 'Удалить',
  }));

  await waitFor(() => {
    expect(window.infinity.sessions.delete).toHaveBeenCalledWith({ id: 'session-archived' });
  });
});
```

- [ ] **Step 2: Run red**

```powershell
npm test -- tests/app/project-screen.test.tsx
```

Expected: FAIL because row actions and dialogs are missing.

- [ ] **Step 3: Implement local dialog state**

In `ProjectScreen.tsx`:

```ts
type SessionDialogState =
  | { readonly type: 'rename'; readonly session: ProjectSessionListItem; readonly title: string }
  | { readonly type: 'delete'; readonly session: ProjectSessionListItem }
  | null;
```

Handlers:

```ts
async function refreshProjectHub(): Promise<void> {
  const [project, sessions] = await Promise.all([
    window.infinity.projects.get({ id: projectId }),
    window.infinity.sessions.list({ projectId }),
  ]);
  setHubState(project ? { status: 'loaded', project, sessions } : { status: 'not-found' });
}

async function updateSession(input: IpcRequest<'sessions:update'>): Promise<void> {
  await window.infinity.sessions.update(input);
  await refreshProjectHub();
}

async function deleteSession(id: string): Promise<void> {
  await window.infinity.sessions.delete({ id });
  await refreshProjectHub();
}
```

- [ ] **Step 4: Render row actions**

Use icon buttons with labels:

```tsx
<IconButton
  label={t('routes.project.sessionRenameLabel', { title: session.title })}
  onClick={(event) => {
    event.preventDefault();
    setSessionDialog({ type: 'rename', session, title: session.title });
  }}
>
  <Pencil size={16} aria-hidden="true" />
</IconButton>
<IconButton
  label={t(
    session.status === 'archived'
      ? 'routes.project.sessionRestoreLabel'
      : 'routes.project.sessionArchiveLabel',
    { title: session.title },
  )}
  onClick={(event) => {
    event.preventDefault();
    void updateSession({
      id: session.id,
      status: session.status === 'archived' ? 'active' : 'archived',
    });
  }}
>
  {session.status === 'archived' ? (
    <ArchiveRestore size={16} aria-hidden="true" />
  ) : (
    <Archive size={16} aria-hidden="true" />
  )}
</IconButton>
<IconButton
  label={t('routes.project.sessionDeleteLabel', { title: session.title })}
  onClick={(event) => {
    event.preventDefault();
    setSessionDialog({ type: 'delete', session });
  }}
  tone="danger"
>
  <Trash2 size={16} aria-hidden="true" />
</IconButton>
```

- [ ] **Step 5: Render rename and delete dialogs**

Use existing `ModalBackdrop`, `ModalDialog`, `ModalHeader`, `ModalBody`, `ModalFooter`, `Field`, `TextInput`, and `Button`.

Rename submit:

```ts
const title = sessionDialog.title.trim();

if (title.length > 0) {
  await updateSession({ id: sessionDialog.session.id, title });
  setSessionDialog(null);
}
```

Delete confirm:

```ts
await deleteSession(sessionDialog.session.id);
setSessionDialog(null);
```

- [ ] **Step 6: Add i18n**

```ts
sessionRenameLabel: 'Переименовать сессию {{title}}',
sessionArchiveLabel: 'Архивировать сессию {{title}}',
sessionRestoreLabel: 'Восстановить сессию {{title}}',
sessionDeleteLabel: 'Удалить сессию {{title}}',
sessionName: 'Название сессии',
renameSessionTitle: 'Переименовать сессию',
deleteSessionTitle: 'Удалить сессию?',
deleteSessionDescription: 'Будут удалены сообщения и данные этой сессии.',
```

- [ ] **Step 7: Run green**

```powershell
npm test -- tests/app/project-screen.test.tsx
```

Expected: PASS.

## Task 7: Make Search Reusable For Project Hub

**Files:**
- Create: `src/features/projects/ProjectSearchOverlay.tsx`
- Modify: `src/features/chat/ChatSearchOverlay.tsx`
- Modify: `src/features/chat/chat-query-keys.ts`
- Modify: `src/features/chat/ChatScreen.tsx`
- Modify: `src/app/routing/routes.tsx`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/chat-search-overlay.test.tsx`
- Test: `tests/app/project-screen.test.tsx`
- Test: `tests/app/project-session-runtime.test.tsx`

- [ ] **Step 1: Write failing project search test**

In `tests/app/project-screen.test.tsx`:

```ts
it('searches project messages and opens the result session with messageId search', async () => {
  const router = renderProjectRoute('/projects/project-1');

  fireEvent.click(await screen.findByRole('button', { name: 'Открыть поиск по проекту' }));
  fireEvent.change(screen.getByLabelText('Поисковый запрос'), {
    target: { value: 'луна' },
  });

  await waitFor(() => {
    expect(window.infinity.messages.search).toHaveBeenCalledWith({
      projectId: 'project-1',
      query: 'луна',
      limit: 20,
      contextLimit: 2,
    });
  });

  fireEvent.click(await screen.findByRole('button', { name: /Перейти к сообщению/i }));

  await waitFor(() => {
    expect(router.state.location.pathname).toBe('/projects/project-1/sessions/session-1');
    expect(router.state.location.search).toEqual({ messageId: 'message-1' });
  });
});
```

- [ ] **Step 2: Write failing chat search compatibility test**

In `tests/app/chat-search-overlay.test.tsx`, keep the existing session and project-scope tests and add:

```ts
it('can render in project-only mode without the scope switcher', async () => {
  const searchMessages = vi.fn(async () => [searchResult()]);

  render(
    <QueryClientProvider client={createInfinityQueryClient()}>
      <ProjectSearchOverlay
        onClose={vi.fn()}
        onJumpToMessage={vi.fn()}
        projectId="project-1"
        searchMessages={searchMessages}
      />
    </QueryClientProvider>,
  );

  expect(screen.queryByRole('tablist', { name: 'Область поиска' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Поисковый запрос'), {
    target: { value: 'луна' },
  });

  await waitFor(() => {
    expect(searchMessages).toHaveBeenCalledWith({
      projectId: 'project-1',
      query: 'луна',
      limit: 20,
      contextLimit: 2,
    });
  });
});
```

- [ ] **Step 3: Run red**

```powershell
npm test -- tests/app/chat-search-overlay.test.tsx tests/app/project-screen.test.tsx
```

Expected: FAIL because project-only search overlay and route search handling are missing.

- [ ] **Step 4: Extract project search wrapper**

Create `src/features/projects/ProjectSearchOverlay.tsx`:

```tsx
import type { JSX } from 'react';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { ChatSearchOverlay } from '@features/chat/ChatSearchOverlay';

type SearchMessages = (
  input: IpcRequest<'messages:search'>,
) => Promise<IpcResponse<'messages:search'>>;

type ProjectSearchOverlayProps = {
  readonly onClose: () => void;
  readonly onJumpToMessage: (messageId: string, sessionId: string) => Promise<void> | void;
  readonly projectId: string;
  readonly searchMessages?: SearchMessages;
};

export function ProjectSearchOverlay({
  onClose,
  onJumpToMessage,
  projectId,
  searchMessages,
}: ProjectSearchOverlayProps): JSX.Element {
  return (
    <ChatSearchOverlay
      defaultScope="project"
      hideScopeSwitcher
      onClose={onClose}
      onJumpToMessage={(messageId, result) => onJumpToMessage(messageId, result.message.sessionId)}
      projectId={projectId}
      searchMessages={searchMessages}
      sessionId={null}
    />
  );
}
```

Update `ChatSearchOverlay` props:

```ts
readonly defaultScope?: SearchScope;
readonly hideScopeSwitcher?: boolean;
readonly onJumpToMessage: (
  messageId: string,
  result: SearchResult,
) => Promise<void> | void;
readonly sessionId: string | null;
```

In `buildSearchInput`, require `sessionId` only for session scope:

```ts
if (scope === 'session' && sessionId !== null) {
  return {
    sessionId,
    ...(role === null ? {} : { role }),
    query,
    limit: 20,
    contextLimit: 2,
  };
}

return {
  projectId,
  ...(role === null ? {} : { role }),
  query,
  limit: 20,
  contextLimit: 2,
};
```

- [ ] **Step 5: Add route search support**

Use TanStack Router search params in `routes.tsx`:

```ts
const projectSessionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/sessions/$sessionId',
  validateSearch: (search: Record<string, unknown>) => ({
    messageId: typeof search.messageId === 'string' ? search.messageId : null,
  }),
  component: ProjectSessionRouteScreen,
});
```

Pass:

```tsx
const search = projectSessionRoute.useSearch();
return (
  <ProjectSessionScreen
    highlightedMessageId={search.messageId}
    projectId={projectId}
    sessionId={sessionId}
  />
);
```

Update `ProjectSessionScreen` and `ChatScreen` props:

```ts
readonly highlightedMessageId?: string | null;
```

In `ChatScreen`, on mount or when prop changes:

```ts
useEffect(() => {
  if (!initialHighlightedMessageId) {
    return;
  }

  void handleJumpToMessage(initialHighlightedMessageId);
}, [handleJumpToMessage, initialHighlightedMessageId]);
```

- [ ] **Step 6: Wire project hub search button**

In `ProjectScreen`, add `ProjectSearchOverlay` for local overlay state:

```tsx
{activeProjectOverlay === 'search' ? (
  <ProjectSearchOverlay
    onClose={() => setActiveProjectOverlay(null)}
    onJumpToMessage={(messageId, sessionId) => {
      void navigate({
        to: projectSessionPath(projectId, sessionId),
        search: { messageId },
      });
    }}
    projectId={projectId}
  />
) : null}
```

- [ ] **Step 7: Run green**

```powershell
npm test -- tests/app/chat-search-overlay.test.tsx tests/app/project-screen.test.tsx tests/app/project-session-runtime.test.tsx
```

Expected: PASS.

## Task 8: Support Project-Level Memory Drawer

**Files:**
- Modify: `src/features/memory/MemoryReviewDrawer.tsx`
- Modify: `src/app/shell/GlobalOverlayHost.tsx`
- Modify: `src/features/projects/ProjectScreen.tsx`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/memory-review-overlay.test.tsx`
- Test: `tests/app/project-screen.test.tsx`

- [ ] **Step 1: Write failing project memory tests**

In `tests/app/memory-review-overlay.test.tsx`, add:

```ts
it('renders project-level memory without session-only extraction controls', async () => {
  render(
    <QueryClientProvider client={createInfinityQueryClient()}>
      <MemoryReviewDrawer onClose={vi.fn()} projectId="project-1" sessionId={null} />
    </QueryClientProvider>,
  );

  expect(await screen.findByRole('complementary', { name: 'Память проекта' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Найти кандидаты' })).toBeDisabled();
  expect(window.infinity.memory.listProjectMemory).toHaveBeenCalledWith({
    projectId: 'project-1',
    sessionId: null,
  });
  expect(window.infinity.journal.list).not.toHaveBeenCalled();
});
```

In `tests/app/project-screen.test.tsx`, add:

```ts
it('opens project memory with null session scope', async () => {
  renderProjectRoute('/projects/project-1');

  fireEvent.click(await screen.findByRole('button', { name: 'Открыть память проекта' }));

  expect(await screen.findByRole('complementary', { name: 'Память проекта' })).toBeInTheDocument();
  expect(window.infinity.memory.listProjectMemory).toHaveBeenCalledWith({
    projectId: 'project-1',
    sessionId: null,
  });
});
```

- [ ] **Step 2: Run red**

```powershell
npm test -- tests/app/memory-review-overlay.test.tsx tests/app/project-screen.test.tsx
```

Expected: FAIL if project route cannot open memory or drawer still assumes session-only actions.

- [ ] **Step 3: Guard session-only extraction**

In `MemoryReviewDrawer`, keep current disabled state but add a project-level label:

```tsx
<IconButton
  disabled={extractMutation.isPending || sessionId === null}
  label={
    sessionId === null
      ? t('memory.extractRequiresSession')
      : t('memory.extract')
  }
  onClick={() => extractMutation.mutate()}
>
```

In i18n:

```ts
extractRequiresSession: 'Кандидаты ищутся из конкретной сессии',
```

Make context debug query inactive without a session:

```ts
const contextDebugQuery = useQuery({
  enabled: activeTab === 'context' && sessionId !== null,
  queryKey: memoryQueryKeys.contextDebug(projectId, sessionId),
  queryFn: () =>
    window.infinity.journal.list({
      projectId,
      sessionId: sessionId ?? undefined,
      areas: ['chat'],
      limit: 30,
    }),
  refetchInterval: activeTab === 'context' && sessionId !== null ? 3000 : false,
});
```

- [ ] **Step 4: Wire project hub memory button**

In `ProjectScreen`:

```tsx
{activeProjectOverlay === 'memory' ? (
  <MemoryReviewDrawer
    onClose={() => setActiveProjectOverlay(null)}
    projectId={projectId}
    sessionId={null}
  />
) : null}
```

Button:

```tsx
<IconButton
  label={t('memory.openProject')}
  onClick={() => setActiveProjectOverlay('memory')}
>
  <Brain size={17} aria-hidden="true" />
</IconButton>
```

Add i18n:

```ts
openProject: 'Открыть память проекта',
```

- [ ] **Step 5: Run green**

```powershell
npm test -- tests/app/memory-review-overlay.test.tsx tests/app/project-screen.test.tsx
```

Expected: PASS.

## Task 9: Add Project Settings General Tab And Destructive Project Actions

**Files:**
- Modify or move: `src/features/chat/ProjectSettingsOverlay.tsx`
- Modify: `src/features/chat/ProjectSettingsOverlay.module.css`
- Modify: `src/features/projects/ProjectScreen.tsx`
- Modify: `src/features/chat/ChatScreen.tsx`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/project-screen.test.tsx`

- [ ] **Step 1: Write failing project settings tests**

In `tests/app/project-screen.test.tsx`:

```ts
it('updates project general settings from the project hub', async () => {
  renderProjectRoute('/projects/project-1');

  fireEvent.click(await screen.findByRole('button', { name: 'Открыть настройки проекта' }));
  expect(await screen.findByRole('tab', { name: 'Общее', selected: true })).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('Название проекта'), {
    target: { value: 'Переименованный проект' },
  });
  fireEvent.click(screen.getByLabelText('NSFW'));
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить настройки проекта' }));

  await waitFor(() => {
    expect(window.infinity.projects.updateDetails).toHaveBeenCalledWith({
      id: 'project-1',
      title: 'Переименованный проект',
      nsfw: true,
    });
  });
});

it('archives restores and deletes a project from settings', async () => {
  const router = renderProjectRoute('/projects/project-1');

  fireEvent.click(await screen.findByRole('button', { name: 'Открыть настройки проекта' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Архивировать проект' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Архивировать проект?' })).getByRole('button', {
    name: 'Архивировать',
  }));

  await waitFor(() => {
    expect(window.infinity.projects.updateDetails).toHaveBeenCalledWith({
      id: 'project-1',
      status: 'archived',
    });
  });

  fireEvent.click(screen.getByRole('button', { name: 'Удалить проект' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Удалить проект?' })).getByRole('button', {
    name: 'Удалить',
  }));

  await waitFor(() => {
    expect(window.infinity.projects.delete).toHaveBeenCalledWith({ id: 'project-1' });
    expect(router.state.location.pathname).toBe('/projects');
  });
});
```

- [ ] **Step 2: Run red**

```powershell
npm test -- tests/app/project-screen.test.tsx
```

Expected: FAIL because General tab and project destructive actions are missing.

- [ ] **Step 3: Move or neutralize settings import**

If `ProjectSettingsOverlay` remains in `features/chat`, ensure `ProjectScreen` imports it without creating cycles. Preferred path:

- Move `src/features/chat/ProjectSettingsOverlay.tsx` to `src/features/projects/ProjectSettingsOverlay.tsx`.
- Move `src/features/chat/ProjectSettingsOverlay.module.css` to `src/features/projects/ProjectSettingsOverlay.module.css`.
- Update `ChatScreen.tsx` import:

```ts
import { ProjectSettingsOverlay } from '@features/projects/ProjectSettingsOverlay';
```

Do not duplicate the overlay.

- [ ] **Step 4: Extend overlay props**

```ts
type ProjectSettingsOverlayProps = {
  readonly onClose: () => void;
  readonly onDeleted?: () => void;
  readonly onProjectChanged?: () => void;
  readonly projectId: string;
};
```

Load project:

```ts
const projectQuery = useQuery({
  queryKey: ['project-settings', projectId, 'details'],
  queryFn: () => window.infinity.projects.get({ id: projectId }),
});
```

Add `activeTab`:

```ts
type ProjectSettingsTab = 'general' | 'provider' | 'model' | 'memory' | 'prompts';
const projectSettingsTabs: readonly ProjectSettingsTab[] = [
  'general',
  'provider',
  'model',
  'memory',
  'prompts',
];
```

- [ ] **Step 5: Implement general panel**

General panel fields:

```tsx
<Field label={t('projectSettings.general.titleLabel')}>
  <TextInput
    aria-label={t('projectSettings.general.titleLabel')}
    onChange={(event) => onTitleChange(event.currentTarget.value)}
    value={title}
  />
</Field>
<label className={styles.checkboxLabel}>
  <input
    aria-label={t('projectSettings.general.nsfw')}
    checked={nsfw}
    onChange={(event) => onNsfwChange(event.currentTarget.checked)}
    type="checkbox"
  />
  <span>{t('projectSettings.general.nsfw')}</span>
</label>
```

Save sequence:

```ts
if (projectDraftChanged) {
  await updateDetailsMutation.mutateAsync({
    id: projectId,
    ...(trimmedTitle !== project.title ? { title: trimmedTitle } : {}),
    ...(draftNsfw !== project.nsfw ? { nsfw: draftNsfw } : {}),
  });
}

if (configurationChanged) {
  await updateConfigurationMutation.mutateAsync(configurationDraft);
}
```

- [ ] **Step 6: Implement archive/restore/delete confirmations**

State:

```ts
type ProjectDangerDialog = 'archive' | 'restore' | 'delete' | null;
```

Archive:

```ts
await window.infinity.projects.updateDetails({
  id: projectId,
  status: project?.status === 'archived' ? 'active' : 'archived',
});
onProjectChanged?.();
```

Delete:

```ts
await window.infinity.projects.delete({ id: projectId });
onDeleted?.();
onClose();
```

- [ ] **Step 7: Wire project hub settings callbacks**

In `ProjectScreen`:

```tsx
<ProjectSettingsOverlay
  onClose={() => setActiveProjectOverlay(null)}
  onDeleted={() => {
    setActiveProjectOverlay(null);
    void navigate({ to: routePaths.projects });
  }}
  onProjectChanged={() => {
    void refreshProjectHub();
  }}
  projectId={projectId}
/>
```

In `ChatScreen`, keep settings shortcut:

```tsx
<ProjectSettingsOverlay onClose={closeOverlay} projectId={projectId} />
```

- [ ] **Step 8: Add i18n**

```ts
tabs: {
  general: 'Общее',
  prompts: 'Промпты',
  provider: 'Провайдер',
  model: 'Модель',
  memory: 'Память',
},
general: {
  titleLabel: 'Название проекта',
  nsfw: 'NSFW',
  archive: 'Архивировать проект',
  restore: 'Восстановить проект',
  delete: 'Удалить проект',
  archiveTitle: 'Архивировать проект?',
  restoreTitle: 'Восстановить проект?',
  deleteTitle: 'Удалить проект?',
  archiveDescription: 'Проект исчезнет из обычного списка и будет доступен через фильтр архивных.',
  deleteDescription: 'Будут удалены сессии, сообщения, файлы, память и связанные данные проекта.',
},
```

- [ ] **Step 9: Run green**

```powershell
npm test -- tests/app/project-screen.test.tsx tests/app/project-session-runtime.test.tsx
```

Expected: PASS.

## Task 10: Clean Up Routing, Global Overlays, And Chat Compatibility

**Files:**
- Modify: `src/app/shell/GlobalOverlayHost.tsx`
- Modify: `src/app/state/ui-store.ts`
- Modify: `src/features/chat/ChatScreen.tsx`
- Modify: `src/features/projects/ProjectSessionScreen.tsx`
- Test: `tests/app/routing.test.tsx`
- Test: `tests/app/project-session-runtime.test.tsx`

- [ ] **Step 1: Write compatibility tests**

In `tests/app/project-session-runtime.test.tsx`, add:

```ts
it('loads a target message from route search params', async () => {
  renderSession({ highlightedMessageId: 'message-2' });

  await waitFor(() => {
    expect(window.infinity.messages.getAround).toHaveBeenCalledWith({
      messageId: 'message-2',
      beforeLimit: 40,
      afterLimit: 20,
    });
  });
  expect(await screen.findByText('Сохраненный ответ')).toBeInTheDocument();
});
```

Keep existing tests for `memory`, `files`, `search`, and `projectSettings` overlays in chat route.

- [ ] **Step 2: Run red**

```powershell
npm test -- tests/app/routing.test.tsx tests/app/project-session-runtime.test.tsx
```

Expected: FAIL until route search and prop plumbing are complete.

- [ ] **Step 3: Keep global memory overlay session-only**

In `GlobalOverlayHost`, keep the current guard:

```ts
if (activeOverlay === 'memory' && chatScope === null) {
  closeOverlay();
}
```

Project hub uses local overlay state for memory and search, so the global guard should not be broadened.

- [ ] **Step 4: Preserve chat overlay behavior**

`UiOverlay` can remain:

```ts
export type UiOverlay =
  | 'backgroundJobs'
  | 'commandPalette'
  | 'files'
  | 'health'
  | 'journal'
  | 'memory'
  | 'projectSettings'
  | 'search';
```

Do not add project hub overlays to global `UiOverlay`; use local state in `ProjectScreen`:

```ts
type ProjectOverlay = 'memory' | 'projectSettings' | 'search' | null;
```

- [ ] **Step 5: Run green**

```powershell
npm test -- tests/app/routing.test.tsx tests/app/project-session-runtime.test.tsx
```

Expected: PASS.

## Task 11: Final Frontend And Backend Regression Pass

**Files:**
- Modify any touched test fixtures that require `project.status`.
- Modify `00docs/v1-ready-functionality.md` only if this feature is considered ready functionality after implementation.

- [ ] **Step 1: Run targeted test suite**

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/db/repositories.test.ts tests/main/services/backend-services.test.ts tests/app/routing.test.tsx tests/app/projects-screen.test.tsx tests/app/project-screen.test.tsx tests/app/chat-search-overlay.test.tsx tests/app/memory-review-overlay.test.tsx tests/app/project-session-runtime.test.tsx
```

Expected: PASS.

- [ ] **Step 2: Run typecheck**

```powershell
npm run typecheck
```

Expected: exit code 0.

- [ ] **Step 3: Run lint**

```powershell
npm run lint
```

Expected: exit code 0.

- [ ] **Step 4: Run full unit suite**

```powershell
npm run test
```

Expected: exit code 0.

- [ ] **Step 5: Run build**

```powershell
npm run build
```

Expected: exit code 0.

- [ ] **Step 6: Check whitespace**

```powershell
git diff --check
```

Expected: no output.

## Manual QA Checklist

- Opening a project from `/projects` lands on `/projects/:projectId`, not on a session route.
- Project hub shows project title, metadata badges, status badges, and session list.
- Active sessions are shown by default.
- Archived sessions are hidden until the session filter changes.
- New session button creates a session and opens its chat route.
- Session rename, archive, restore, and delete actions work from the project hub.
- Project settings open from the project hub and show `Общее` first.
- Project rename, NSFW toggle, archive, restore, and delete actions work from settings.
- Archived project disappears from the default project list.
- Archived project appears when `Показывать архивные` is enabled.
- Project search from the hub searches by `projectId` and opens the result session.
- Chat search from a session still supports both session and project scopes.
- Project memory opens with `sessionId: null` and does not run session extraction.
- Chat memory still opens with the current session scope.
- Deleting a project returns the app to `/projects`.
- Deleting the current session from any project-level action leaves the user on `/projects/:projectId`.

## Self-Review Notes

- Spec coverage: project hub, project archive filter, project settings, provider/model settings reuse, project memory, project search, session management, and destructive actions are all mapped to tasks.
- Type consistency: use `project.status` for project lifecycle, `session.status` for session lifecycle, `projects:updateDetails` for title/NSFW/status, and `projects:updateConfiguration` for provider/model/prompt/memory configuration.
- Scope control: this plan does not add batch actions, folders, new project types, or chat runtime changes beyond search-result highlighting.
- Shared UI rule: use existing shared primitives for buttons, segmented controls, fields, modal surfaces, badges, and status chips; add shared primitives only if duplication appears while implementing confirmations.
