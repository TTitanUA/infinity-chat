# Stage 3: IPC Boundary And Backend Services Implementation Plan

> **Post-migration status:** HISTORICAL. This plan was written before the Docker/Postgres/Qdrant/file-vault cutover. Do not execute it task-by-task. Use it only as UX/product context together with `00plans/v1-rough-implementation-plan.md` and `00plans/v1-stages-0-8-post-migration-audit-and-rewrite-plan.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** создать безопасный typed IPC boundary между React renderer и Electron main/backend, добавить Zod-валидацию входных данных, backend service layer поверх Stage 2 repositories, единый user-facing формат ошибок и первый UI-путь для health/background jobs.

**Architecture:** Renderer продолжает жить без Node.js, Electron, SQLite, Kysely и filesystem imports. Preload раскрывает только доменные wrapper-функции через `contextBridge`, main регистрирует IPC handlers через единый router, валидирует каждый payload Zod-схемой и вызывает backend services. SQLite остается canonical state; Zustand остается только для UI-only state, уже созданный `src/app/state` не превращается в storage для проектов, сообщений, файлов, памяти или jobs.

**Tech Stack:** Electron, TypeScript, React, CSS Modules, Zustand, Zod, SQLite, Kysely, Vitest, React Testing Library, npm.

---

## Sources And Current State

- Stage source: `00plans/v1-rough-implementation-plan.md`, раздел `Stage 3: IPC boundary и backend services`.
- Development rules: `00docs/development-rules-v1.md`.
- Technical source: `00docs/technical-spec-v1.md`, разделы `Backend внутри Electron`, `IPC`, `State management`, `Background jobs`.
- Zustand foundation already exists:
  - `src/app/state/ui-store.ts`;
  - `src/app/state/index.ts`;
  - `tests/app/ui-store.test.ts`;
  - `tests/app/settings-state.test.tsx`.
- SQLite/Kysely foundation already exists:
  - `src/main/backend.ts`;
  - `src/main/db/repositories/*`;
  - `migrations/0001_initial_schema.sql`;
  - `tests/main/db/*`;
  - `tests/main/backend.test.ts`.
- Existing preload bridge:
  - `src/preload/index.ts` exposes `window.infinity.ping`, `getAppInfo`, and `windowControls`.
  - `src/shared/lib/electron-api.ts` owns the `ElectronBridge` type.
- Electron docs checked during planning through Context7:
  - best match: `/electron/electron`;
  - security pattern: expose narrow APIs with `contextBridge`, wrap `ipcRenderer.invoke`, never expose raw `ipcRenderer` or event objects to renderer.

## Stage Decisions

- Stage 3 installs `zod` only. Do not add TanStack Query in this stage; keep async UI proof small and local. TanStack Query can enter when Stage 4/5 starts real setup/projects data flows.
- Domain IPC methods return promises from `window.infinity.<domain>.<method>()`. Renderer components do not call `ipcRenderer`, channel strings, or `window.electron`.
- IPC handlers return an internal envelope:

```ts
type IpcEnvelope<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: UserFacingError };
```

  Preload unwraps the envelope and throws `InfinityApiError` for `ok: false`, so renderer code works with normal `try/catch` while still receiving typed user-facing errors.
- Shared IPC DTOs use camelCase. Repository rows remain snake_case and are mapped in `src/main/services/mappers.ts`.
- Expose CRUD only where Stage 3 needs it:
  - projects/sessions/messages expose enough for backend service tests and future screens;
  - files/memory expose read/list plus manual create where the service is safe;
  - jobs expose create/update/listActive because Stage 3 acceptance requires jobs can be created, updated, and shown in UI.
- Search remains Stage 8. Do not expose message FTS search in Stage 3.
- File upload and OS file picking remain Stage 9. Do not expose arbitrary filesystem read/write APIs.

## File Structure

- Modify: `package.json` - add exact runtime dependency `zod`.
- Modify: `package-lock.json` - lock `zod`.
- Create: `src/shared/ipc/json.ts` - JSON-safe value schema and type.
- Create: `src/shared/ipc/errors.ts` - shared error codes, error DTO, `InfinityApiError`.
- Create: `src/shared/ipc/contracts.ts` - Zod schemas, DTOs, channel map and typed channel helpers.
- Create: `src/shared/ipc/index.ts` - stable IPC exports.
- Modify: `src/shared/lib/electron-api.ts` - extend `ElectronBridge` with domain APIs.
- Create: `src/main/services/mappers.ts` - row-to-DTO mapping and JSON decode helpers.
- Create: `src/main/services/app-settings-service.ts`.
- Create: `src/main/services/projects-service.ts`.
- Create: `src/main/services/sessions-service.ts`.
- Create: `src/main/services/messages-service.ts`.
- Create: `src/main/services/providers-service.ts`.
- Create: `src/main/services/health-service.ts`.
- Create: `src/main/services/files-service.ts`.
- Create: `src/main/services/memory-service.ts`.
- Create: `src/main/services/jobs-service.ts`.
- Create: `src/main/services/index.ts` - service container.
- Modify: `src/main/backend.ts` - add `services` to `MainBackend`.
- Create: `src/main/ipc/error-mapping.ts` - maps unknown errors to `UserFacingError`.
- Create: `src/main/ipc/register-ipc-handlers.ts` - validates payloads and registers domain IPC handlers.
- Modify: `src/main/index.ts` - register domain handlers after backend init and remove them during quit disposal.
- Create: `src/preload/invoke.ts` - typed `ipcRenderer.invoke` wrapper and envelope unwrapping.
- Modify: `src/preload/index.ts` - expose the domain API without raw `ipcRenderer`.
- Modify: `src/features/health/HealthScreen.tsx` - load backend health and active jobs through the bridge.
- Modify: `src/features/health/HealthScreen.module.css` - compact status/job layout.
- Modify: `src/shared/i18n/resources.ts` - health/jobs/error copy.
- Test: `tests/shared/ipc-contracts.test.ts`.
- Test: `tests/main/services/backend-services.test.ts`.
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`.
- Test: `tests/preload/domain-api.test.ts`.
- Test: `tests/app/health-screen-backend.test.tsx`.
- Modify: `00plans/v1-rough-implementation-plan.md` - add Stage 3 detailed plan link.

## IPC Surface

Stage 3 exposes this initial API under `window.infinity`:

```ts
export type ElectronBridge = {
  readonly ping: () => Promise<'pong'>;
  readonly getAppInfo: () => Promise<AppInfo>;
  readonly windowControls: WindowControlsBridge;
  readonly appSettings: AppSettingsBridge;
  readonly projects: ProjectsBridge;
  readonly sessions: SessionsBridge;
  readonly messages: MessagesBridge;
  readonly providers: ProvidersBridge;
  readonly health: HealthBridge;
  readonly files: FilesBridge;
  readonly memory: MemoryBridge;
  readonly jobs: JobsBridge;
};
```

Domain methods:

- `appSettings.get({ key })`
- `appSettings.set({ key, value })`
- `projects.list()`
- `projects.get({ id })`
- `projects.create(input)`
- `sessions.list({ projectId })`
- `sessions.get({ id })`
- `sessions.create(input)`
- `messages.listRecent({ sessionId, limit })`
- `messages.append(input)`
- `providers.list()`
- `providers.listModels({ providerId })`
- `health.get()`
- `files.listProjectFiles({ projectId })`
- `memory.listActive(input)`
- `memory.createManual(input)`
- `jobs.create(input)`
- `jobs.update(input)`
- `jobs.listActive()`

## Task 1: Preflight, Docs And Dependency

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

- [ ] **Step 2: Inspect worktree state before editing**

Run:

```powershell
git status --short
```

Expected: no unrelated user edits. If there are unrelated edits, preserve them and do not reformat touched files outside Stage 3.

- [ ] **Step 3: Create the implementation branch**

Run:

```powershell
git checkout -b codex/v1-stage-3-ipc-boundary-backend-services
```

Expected: branch `codex/v1-stage-3-ipc-boundary-backend-services` is created. If it already exists, run:

```powershell
git switch codex/v1-stage-3-ipc-boundary-backend-services
```

- [ ] **Step 4: Read required project instructions**

Run each command from `F:\projects\infinity-chat`:

```powershell
Get-Content -Raw -Encoding UTF8 AGENTS.md
Get-Content -Raw -Encoding UTF8 00docs\development-rules-v1.md
Get-Content -Raw -Encoding UTF8 00docs\technical-spec-v1.md
Get-Content -Raw -Encoding UTF8 00plans\v1-rough-implementation-plan.md
```

Expected: instructions confirm typed IPC, renderer security boundary, Zod validation, SQLite as canonical state, Zustand UI-only boundary and final verification with `typecheck`, `lint`, `test`, and `build`.

- [ ] **Step 5: Check current Zod docs through Context7**

Run:

```powershell
npx ctx7@latest library "Zod" "Use Zod in a TypeScript Electron app to validate IPC payloads, infer input/output types, define discriminated unions, validate unknown JSON values, and return user-facing validation errors"
npx ctx7@latest docs "/colinhacks/zod" "Validate unknown IPC payloads with Zod object schemas, safeParse, z.infer, discriminated unions, recursive JSON values, and formatted validation errors"
```

Expected: Context7 returns current Zod docs. If the library ID differs from `/colinhacks/zod`, use the best exact Zod match from the `library` output. If quota is exhausted, stop and ask the user to authenticate with `npx ctx7@latest login` or set `CONTEXT7_API_KEY`.

- [ ] **Step 6: Install Zod**

Run:

```powershell
npm install zod
```

Expected:

- `package.json` gains exact runtime dependency `zod`.
- `package-lock.json` updates.

- [ ] **Step 7: Run baseline checks**

Run:

```powershell
npm run typecheck
npm run test
```

Expected: current Stage 0-2 source still typechecks and tests pass before IPC edits.

- [ ] **Step 8: Commit dependency baseline**

Run:

```powershell
git add package.json package-lock.json
git commit -m "chore: add ipc validation dependency"
```

Expected: commit succeeds.

## Task 2: Shared IPC Contracts And Errors

**Files:**

- Create: `src/shared/ipc/json.ts`
- Create: `src/shared/ipc/errors.ts`
- Create: `src/shared/ipc/contracts.ts`
- Create: `src/shared/ipc/index.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Test: `tests/shared/ipc-contracts.test.ts`

- [ ] **Step 1: Write shared contract tests**

Create `tests/shared/ipc-contracts.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  InfinityApiError,
  ipcContracts,
  isIpcChannel,
  mapZodIssuesToFieldErrors,
  type IpcRequest,
} from '@shared/ipc';

describe('shared IPC contracts', () => {
  it('knows the Stage 3 domain channels', () => {
    expect(isIpcChannel('health:get')).toBe(true);
    expect(isIpcChannel('jobs:create')).toBe(true);
    expect(isIpcChannel('ipc:unknown')).toBe(false);
  });

  it('validates project creation payloads', () => {
    const payload = {
      title: 'Local Chat',
      type: 'chat',
      tags: ['local-first'],
    } satisfies IpcRequest<'projects:create'>;

    expect(ipcContracts['projects:create'].input.parse(payload)).toEqual({
      language: 'ru',
      nsfw: false,
      tags: ['local-first'],
      title: 'Local Chat',
      type: 'chat',
    });
  });

  it('rejects invalid job progress before it reaches services', () => {
    const result = ipcContracts['jobs:update'].input.safeParse({
      id: 'job-1',
      progress: 2,
    });

    expect(result.success).toBe(false);
  });

  it('formats validation issues as field errors', () => {
    const result = ipcContracts['messages:append'].input.safeParse({
      projectId: '',
      sessionId: 'session-1',
      role: 'user',
      content: '',
    });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(mapZodIssuesToFieldErrors(result.error.issues)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: 'projectId' }),
          expect.objectContaining({ path: 'content' }),
        ]),
      );
    }
  });

  it('preserves user-facing error details in InfinityApiError', () => {
    const error = new InfinityApiError({
      code: 'validation',
      message: 'Некорректные данные запроса.',
      fieldErrors: [{ message: 'Required', path: 'title' }],
    });

    expect(error.name).toBe('InfinityApiError');
    expect(error.userFacing.code).toBe('validation');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts
```

Expected: FAIL because `@shared/ipc` does not exist.

- [ ] **Step 3: Add JSON value schema**

Create `src/shared/ipc/json.ts`:

```ts
import { z } from 'zod';

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.null(),
    z.boolean(),
    z.number().finite(),
    z.string(),
    z.array(jsonValueSchema),
    z.record(z.string(), jsonValueSchema),
  ]),
);
```

- [ ] **Step 4: Add shared error types**

Create `src/shared/ipc/errors.ts`:

```ts
import type { ZodIssue } from 'zod';

export type UserFacingErrorCode =
  | 'validation'
  | 'not_found'
  | 'conflict'
  | 'unavailable'
  | 'internal';

export type FieldError = {
  readonly path: string;
  readonly message: string;
};

export type UserFacingError = {
  readonly code: UserFacingErrorCode;
  readonly message: string;
  readonly fieldErrors?: readonly FieldError[];
};

export type IpcEnvelope<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: UserFacingError };

export class InfinityApiError extends Error {
  readonly userFacing: UserFacingError;

  constructor(userFacing: UserFacingError) {
    super(userFacing.message);
    this.name = 'InfinityApiError';
    this.userFacing = userFacing;
  }
}

export function mapZodIssuesToFieldErrors(issues: readonly ZodIssue[]): FieldError[] {
  return issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
}
```

- [ ] **Step 5: Add shared IPC contracts**

Create `src/shared/ipc/contracts.ts` with these rules:

- Keep renderer-facing DTOs camelCase.
- Use `z.object(...).strict()` for payloads.
- Use `emptyPayloadSchema` for channels that accept no data.
- Use `entityIdSchema` as non-empty text, not UUID-only, because route params and imported data may not always be UUIDs.

Add this contract skeleton and complete every DTO listed below:

```ts
import { z } from 'zod';
import { jsonValueSchema } from './json';

const entityIdSchema = z.string().trim().min(1).max(160);
const nonEmptyTextSchema = z.string().trim().min(1);
const isoTimestampSchema = z.string().trim().min(1);
const nullableIsoTimestampSchema = isoTimestampSchema.nullable();
const emptyPayloadSchema = z.undefined().optional();

export const projectTypeSchema = z.enum(['chat', 'interactive-story', 'roleplay']);
export const messageRoleSchema = z.enum(['system', 'user', 'assistant', 'tool']);
export const messageStatusSchema = z.enum(['pending', 'streaming', 'complete', 'error']);
export const jobStatusSchema = z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled']);
export const memoryScopeSchema = z.enum(['user', 'project', 'session', 'file']);
export const memoryTypeSchema = z.enum([
  'fact',
  'preference',
  'rule',
  'note',
  'project-state',
  'session-state',
]);

export const projectDtoSchema = z.object({
  id: entityIdSchema,
  type: projectTypeSchema,
  title: nonEmptyTextSchema,
  language: nonEmptyTextSchema,
  nsfw: z.boolean(),
  tags: z.array(z.string()),
  providerId: entityIdSchema.nullable(),
  chatModelId: entityIdSchema.nullable(),
  embeddingModelId: entityIdSchema.nullable(),
  createdAt: isoTimestampSchema,
  updatedAt: isoTimestampSchema,
  lastOpenedAt: nullableIsoTimestampSchema,
}).strict();

export const createProjectInputSchema = z.object({
  title: nonEmptyTextSchema,
  type: projectTypeSchema.default('chat'),
  language: nonEmptyTextSchema.default('ru'),
  nsfw: z.boolean().default(false),
  tags: z.array(z.string().trim().min(1)).default([]),
  providerId: entityIdSchema.nullable().optional(),
  chatModelId: entityIdSchema.nullable().optional(),
  embeddingModelId: entityIdSchema.nullable().optional(),
  settings: jsonValueSchema.optional(),
}).strict();
```

Then define matching schemas for:

- `SessionDto`, `CreateSessionInput`;
- `MessageDto`, `AppendMessageInput`, `ListRecentMessagesInput`;
- `ProviderDto`, `ProviderModelDto`, `ListProviderModelsInput`;
- `HealthStatusDto`;
- `FileDto`, `ListProjectFilesInput`;
- `MemoryItemDto`, `ListActiveMemoryInput`, `CreateManualMemoryInput`;
- `BackgroundJobDto`, `CreateJobInput`, `UpdateJobInput`;
- `AppSettingKey`, `GetAppSettingInput`, `SetAppSettingInput`.

Use this channel map shape:

```ts
export const ipcContracts = {
  'settings:get': {
    input: getAppSettingInputSchema,
    output: appSettingDtoSchema,
  },
  'settings:set': {
    input: setAppSettingInputSchema,
    output: appSettingDtoSchema,
  },
  'projects:list': {
    input: emptyPayloadSchema,
    output: z.array(projectDtoSchema),
  },
  'projects:get': {
    input: z.object({ id: entityIdSchema }).strict(),
    output: projectDtoSchema.nullable(),
  },
  'projects:create': {
    input: createProjectInputSchema,
    output: projectDtoSchema,
  },
  'sessions:list': {
    input: z.object({ projectId: entityIdSchema }).strict(),
    output: z.array(sessionDtoSchema),
  },
  'sessions:get': {
    input: z.object({ id: entityIdSchema }).strict(),
    output: sessionDtoSchema.nullable(),
  },
  'sessions:create': {
    input: createSessionInputSchema,
    output: sessionDtoSchema,
  },
  'messages:listRecent': {
    input: listRecentMessagesInputSchema,
    output: z.array(messageDtoSchema),
  },
  'messages:append': {
    input: appendMessageInputSchema,
    output: messageDtoSchema,
  },
  'providers:list': {
    input: emptyPayloadSchema,
    output: z.array(providerDtoSchema),
  },
  'providers:listModels': {
    input: listProviderModelsInputSchema,
    output: z.array(providerModelDtoSchema),
  },
  'health:get': {
    input: emptyPayloadSchema,
    output: healthStatusDtoSchema,
  },
  'files:listProjectFiles': {
    input: listProjectFilesInputSchema,
    output: z.array(fileDtoSchema),
  },
  'memory:listActive': {
    input: listActiveMemoryInputSchema,
    output: z.array(memoryItemDtoSchema),
  },
  'memory:createManual': {
    input: createManualMemoryInputSchema,
    output: memoryItemDtoSchema,
  },
  'jobs:create': {
    input: createJobInputSchema,
    output: backgroundJobDtoSchema,
  },
  'jobs:update': {
    input: updateJobInputSchema,
    output: backgroundJobDtoSchema,
  },
  'jobs:listActive': {
    input: emptyPayloadSchema,
    output: z.array(backgroundJobDtoSchema),
  },
} as const;

export type IpcChannel = keyof typeof ipcContracts;
export type IpcRequest<C extends IpcChannel> = z.input<(typeof ipcContracts)[C]['input']>;
export type IpcResponse<C extends IpcChannel> = z.output<(typeof ipcContracts)[C]['output']>;

export function isIpcChannel(channel: string): channel is IpcChannel {
  return Object.prototype.hasOwnProperty.call(ipcContracts, channel);
}
```

Validation details:

- `ListRecentMessagesInput.limit` defaults to `50`, min `1`, max `100`.
- `CreateJobInput.progress` defaults to `0`, min `0`, max `1`.
- `UpdateJobInput.progress` is optional, min `0`, max `1`.
- `SetAppSettingInput.key` is limited to `configured`, `locale`, `theme`.
- `SetAppSettingInput.value` uses `jsonValueSchema`.

- [ ] **Step 6: Add stable IPC exports**

Create `src/shared/ipc/index.ts`:

```ts
export type { JsonValue } from './json';
export { jsonValueSchema } from './json';
export {
  InfinityApiError,
  mapZodIssuesToFieldErrors,
} from './errors';
export type {
  FieldError,
  IpcEnvelope,
  UserFacingError,
  UserFacingErrorCode,
} from './errors';
export {
  ipcContracts,
  isIpcChannel,
} from './contracts';
export type {
  IpcChannel,
  IpcRequest,
  IpcResponse,
} from './contracts';
```

- [ ] **Step 7: Extend the Electron bridge type**

Modify `src/shared/lib/electron-api.ts` so it keeps the existing `AppInfo`, `WindowState`, and `WindowControlsBridge` exports, then adds domain bridge types:

```ts
import type { IpcRequest, IpcResponse } from '@shared/ipc';

export type AppSettingsBridge = {
  readonly get: (input: IpcRequest<'settings:get'>) => Promise<IpcResponse<'settings:get'>>;
  readonly set: (input: IpcRequest<'settings:set'>) => Promise<IpcResponse<'settings:set'>>;
};

export type ProjectsBridge = {
  readonly list: () => Promise<IpcResponse<'projects:list'>>;
  readonly get: (input: IpcRequest<'projects:get'>) => Promise<IpcResponse<'projects:get'>>;
  readonly create: (input: IpcRequest<'projects:create'>) => Promise<IpcResponse<'projects:create'>>;
};
```

Add the remaining bridges for sessions, messages, providers, health, files, memory and jobs, then extend `ElectronBridge`:

```ts
export type ElectronBridge = {
  readonly ping: () => Promise<'pong'>;
  readonly getAppInfo: () => Promise<AppInfo>;
  readonly windowControls: WindowControlsBridge;
  readonly appSettings: AppSettingsBridge;
  readonly projects: ProjectsBridge;
  readonly sessions: SessionsBridge;
  readonly messages: MessagesBridge;
  readonly providers: ProvidersBridge;
  readonly health: HealthBridge;
  readonly files: FilesBridge;
  readonly memory: MemoryBridge;
  readonly jobs: JobsBridge;
};
```

- [ ] **Step 8: Run shared contract tests**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts
```

Expected: PASS.

- [ ] **Step 9: Run typecheck**

Run:

```powershell
npm run typecheck
```

Expected: PASS.

- [ ] **Step 10: Commit shared contracts**

Run:

```powershell
git add src/shared/ipc src/shared/lib/electron-api.ts tests/shared/ipc-contracts.test.ts
git commit -m "feat: add shared ipc contracts"
```

Expected: commit succeeds.

## Task 3: Backend Services Over Repositories

**Files:**

- Create: `src/main/services/mappers.ts`
- Create: `src/main/services/app-settings-service.ts`
- Create: `src/main/services/projects-service.ts`
- Create: `src/main/services/sessions-service.ts`
- Create: `src/main/services/messages-service.ts`
- Create: `src/main/services/providers-service.ts`
- Create: `src/main/services/health-service.ts`
- Create: `src/main/services/files-service.ts`
- Create: `src/main/services/memory-service.ts`
- Create: `src/main/services/jobs-service.ts`
- Create: `src/main/services/index.ts`
- Modify: `src/main/backend.ts`
- Test: `tests/main/services/backend-services.test.ts`

- [ ] **Step 1: Write service tests**

Create `tests/main/services/backend-services.test.ts`:

```ts
// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMainBackend } from '@main/backend';

async function createBackendFixture() {
  const userDataPath = join(tmpdir(), `infinity-chat-services-${crypto.randomUUID()}`);
  await mkdir(userDataPath, { recursive: true });
  const backend = await createMainBackend({ userDataPath });

  return {
    backend,
    cleanup: async () => {
      await backend.dispose();
      await rm(userDataPath, { force: true, recursive: true });
    },
  };
}

describe('backend services', () => {
  it('stores and returns allowed app settings', async () => {
    const fixture = await createBackendFixture();

    try {
      await fixture.backend.services.appSettings.set({
        key: 'configured',
        value: true,
      });

      await expect(fixture.backend.services.appSettings.get({ key: 'configured' })).resolves.toEqual({
        key: 'configured',
        value: true,
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('creates projects, sessions and messages through camelCase DTOs', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await fixture.backend.services.projects.create({
        title: 'Service Project',
        type: 'chat',
        tags: ['ipc'],
      });
      const session = await fixture.backend.services.sessions.create({
        projectId: project.id,
        title: 'General',
      });
      const message = await fixture.backend.services.messages.append({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Привет',
      });

      expect(project.tags).toEqual(['ipc']);
      expect(session.projectId).toBe(project.id);
      expect(message.orderIndex).toBe(0);
      await expect(fixture.backend.services.messages.listRecent({
        sessionId: session.id,
        limit: 10,
      })).resolves.toHaveLength(1);
    } finally {
      await fixture.cleanup();
    }
  });

  it('creates, updates and lists active background jobs', async () => {
    const fixture = await createBackendFixture();

    try {
      const job = await fixture.backend.services.jobs.create({
        type: 'health.check',
        userStatus: 'Проверка ожидает запуска',
      });
      const running = await fixture.backend.services.jobs.update({
        id: job.id,
        status: 'running',
        progress: 0.5,
        userStatus: 'Проверка выполняется',
      });

      expect(running.status).toBe('running');
      expect(running.progress).toBe(0.5);
      await expect(fixture.backend.services.jobs.listActive()).resolves.toHaveLength(1);

      await fixture.backend.services.jobs.update({
        id: job.id,
        status: 'succeeded',
        progress: 1,
        userStatus: 'Проверка завершена',
      });

      await expect(fixture.backend.services.jobs.listActive()).resolves.toEqual([]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('returns health status based on database and active jobs', async () => {
    const fixture = await createBackendFixture();

    try {
      await fixture.backend.services.jobs.create({
        type: 'health.check',
        userStatus: 'Фоновая проверка',
      });

      const health = await fixture.backend.services.health.get();

      expect(health.database.status).toBe('ok');
      expect(health.backgroundJobs.active).toBe(1);
      expect(health.overall).toBe('warning');
    } finally {
      await fixture.cleanup();
    }
  });
});
```

- [ ] **Step 2: Run service tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/services/backend-services.test.ts
```

Expected: FAIL because `MainBackend` does not expose `services`.

- [ ] **Step 3: Add row mappers**

Create `src/main/services/mappers.ts`:

```ts
import { decodeJson } from '@main/db/json';
import type {
  BackgroundJobRow,
  FileRow,
  MemoryItemRow,
  MessageRow,
  ProjectRow,
  ProviderModelRow,
  ProviderRow,
  SessionRow,
} from '@main/db/schema';
import type {
  IpcResponse,
  JsonValue,
} from '@shared/ipc';

function decodeJsonValue(value: string): JsonValue {
  return decodeJson<JsonValue>(value);
}

export function mapProject(row: ProjectRow): IpcResponse<'projects:get'> {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    language: row.language,
    nsfw: row.nsfw === 1,
    tags: decodeJson<string[]>(row.tags_json),
    providerId: row.provider_id,
    chatModelId: row.chat_model_id,
    embeddingModelId: row.embedding_model_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastOpenedAt: row.last_opened_at,
  };
}
```

Add equivalent mappers:

- `mapSession(row: SessionRow)`;
- `mapMessage(row: MessageRow)`;
- `mapProvider(row: ProviderRow)`;
- `mapProviderModel(row: ProviderModelRow)`;
- `mapFile(row: FileRow)`;
- `mapMemoryItem(row: MemoryItemRow)`;
- `mapBackgroundJob(row: BackgroundJobRow)`.

Mapping rules:

- Convert `snake_case` to `camelCase`.
- Convert SQLite boolean integers to booleans.
- Decode `metadata_json`, `details_json`, `error_json`, and `settings_json` through `decodeJsonValue`.
- If `error_json` is `null`, return `error: null`.

- [ ] **Step 4: Implement app settings service**

Create `src/main/services/app-settings-service.ts`:

```ts
import type { Repositories } from '@main/db/repositories';
import type { IpcRequest, IpcResponse } from '@shared/ipc';

export type AppSettingsService = {
  get(input: IpcRequest<'settings:get'>): Promise<IpcResponse<'settings:get'>>;
  set(input: IpcRequest<'settings:set'>): Promise<IpcResponse<'settings:set'>>;
};

export function createAppSettingsService(repositories: Repositories): AppSettingsService {
  return {
    async get(input) {
      return {
        key: input.key,
        value: await repositories.appSettings.get(input.key),
      };
    },

    async set(input) {
      await repositories.appSettings.set(input.key, input.value);

      return {
        key: input.key,
        value: input.value,
      };
    },
  };
}
```

- [ ] **Step 5: Implement projects, sessions and messages services**

Create focused service files with these method signatures:

```ts
export type ProjectsService = {
  list(): Promise<IpcResponse<'projects:list'>>;
  get(input: IpcRequest<'projects:get'>): Promise<IpcResponse<'projects:get'>>;
  create(input: IpcRequest<'projects:create'>): Promise<IpcResponse<'projects:create'>>;
};
```

Implementation rules:

- `projects.list()` maps `repositories.projects.listProjects()`.
- `projects.get({ id })` maps `repositories.projects.getProject(id)` and returns `null` if missing.
- `projects.create(input)` passes `providerId`, `chatModelId`, `embeddingModelId`, `settings`, `language`, `nsfw`, `tags`, `title`, and `type` into `repositories.projects.createProject()`.
- `sessions.list({ projectId })`, `sessions.get({ id })`, `sessions.create(input)` map the sessions repository.
- `messages.listRecent({ sessionId, limit })` maps `repositories.messages.listRecentMessages(sessionId, limit)`.
- `messages.append(input)` maps `repositories.messages.appendMessage(input)`.

- [ ] **Step 6: Implement providers, files and memory services**

Implementation rules:

- `providers.list()` maps `repositories.providers.listProviders()`.
- `providers.listModels({ providerId })` maps `repositories.providers.listModels(providerId)`.
- `files.listProjectFiles({ projectId })` maps `repositories.files.listProjectFiles(projectId)`.
- `memory.listActive(input)` maps `repositories.memory.listActiveMemory(input)`.
- `memory.createManual(input)` calls `repositories.memory.createMemoryItem()` with `sourceType: 'manual'`.

Memory manual create must validate scope at repository level as Stage 2 already does; service does not duplicate that business rule.

- [ ] **Step 7: Implement jobs service**

Create `src/main/services/jobs-service.ts`:

```ts
import type { Repositories } from '@main/db/repositories';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { mapBackgroundJob } from './mappers';

export type JobsService = {
  create(input: IpcRequest<'jobs:create'>): Promise<IpcResponse<'jobs:create'>>;
  update(input: IpcRequest<'jobs:update'>): Promise<IpcResponse<'jobs:update'>>;
  listActive(): Promise<IpcResponse<'jobs:listActive'>>;
};

export function createJobsService(repositories: Repositories): JobsService {
  return {
    async create(input) {
      const job = await repositories.jobs.createJob({
        type: input.type,
        userStatus: input.userStatus,
        scopeType: input.scopeType,
        projectId: input.projectId,
        sessionId: input.sessionId,
        fileId: input.fileId,
        details: input.details,
      });

      if (input.status !== undefined || input.progress !== undefined) {
        return mapBackgroundJob(
          await repositories.jobs.updateJob(job.id, {
            status: input.status,
            progress: input.progress,
          }),
        );
      }

      return mapBackgroundJob(job);
    },

    async update(input) {
      return mapBackgroundJob(
        await repositories.jobs.updateJob(input.id, {
          status: input.status,
          progress: input.progress,
          userStatus: input.userStatus,
          details: input.details,
          error: input.error,
        }),
      );
    },

    async listActive() {
      return (await repositories.jobs.listActiveJobs()).map(mapBackgroundJob);
    },
  };
}
```

- [ ] **Step 8: Implement health service**

Create `src/main/services/health-service.ts`:

```ts
import type { SqliteConnection } from '@main/db/sqlite';
import type { Repositories } from '@main/db/repositories';
import type { IpcResponse } from '@shared/ipc';

export type HealthService = {
  get(): Promise<IpcResponse<'health:get'>>;
};

export function createHealthService(
  connection: SqliteConnection,
  repositories: Repositories,
): HealthService {
  return {
    async get() {
      const databaseOk =
        (connection.native.prepare('SELECT 1 AS ok').get() as { ok?: number } | undefined)?.ok === 1;
      const providers = await repositories.providers.listProviders();
      const activeJobs = await repositories.jobs.listActiveJobs();
      const hasEnabledProvider = providers.some((provider) => provider.enabled === 1);

      return {
        overall: databaseOk && hasEnabledProvider && activeJobs.length === 0 ? 'ok' : 'warning',
        database: {
          status: databaseOk ? 'ok' : 'error',
          path: connection.databasePath,
        },
        providers: {
          configured: hasEnabledProvider,
          count: providers.length,
        },
        backgroundJobs: {
          active: activeJobs.length,
        },
      };
    },
  };
}
```

- [ ] **Step 9: Add service container**

Create `src/main/services/index.ts`:

```ts
import type { Repositories } from '@main/db/repositories';
import type { SqliteConnection } from '@main/db/sqlite';
import { createAppSettingsService } from './app-settings-service';
import { createFilesService } from './files-service';
import { createHealthService } from './health-service';
import { createJobsService } from './jobs-service';
import { createMemoryService } from './memory-service';
import { createMessagesService } from './messages-service';
import { createProjectsService } from './projects-service';
import { createProvidersService } from './providers-service';
import { createSessionsService } from './sessions-service';

export function createBackendServices(connection: SqliteConnection, repositories: Repositories) {
  return {
    appSettings: createAppSettingsService(repositories),
    files: createFilesService(repositories),
    health: createHealthService(connection, repositories),
    jobs: createJobsService(repositories),
    memory: createMemoryService(repositories),
    messages: createMessagesService(repositories),
    projects: createProjectsService(repositories),
    providers: createProvidersService(repositories),
    sessions: createSessionsService(repositories),
  };
}

export type BackendServices = ReturnType<typeof createBackendServices>;
```

- [ ] **Step 10: Wire services into backend**

Modify `src/main/backend.ts`:

```ts
import { createBackendServices, type BackendServices } from './services';
```

Extend `MainBackend`:

```ts
export type MainBackend = {
  readonly connection: SqliteConnection;
  readonly paths: DatabasePaths;
  readonly repositories: Repositories;
  readonly services: BackendServices;
  readonly dispose: () => Promise<void>;
};
```

Inside `createMainBackend`, create repositories once and services from them:

```ts
const repositories = createRepositories(connection.db);
const services = createBackendServices(connection, repositories);
```

Return both.

- [ ] **Step 11: Run service tests**

Run:

```powershell
npm run test -- tests/main/services/backend-services.test.ts tests/main/backend.test.ts
```

Expected: PASS.

- [ ] **Step 12: Commit backend services**

Run:

```powershell
git add src/main/backend.ts src/main/services tests/main/services/backend-services.test.ts
git commit -m "feat: add backend services"
```

Expected: commit succeeds.

## Task 4: Main IPC Handler Registration

**Files:**

- Create: `src/main/ipc/error-mapping.ts`
- Create: `src/main/ipc/register-ipc-handlers.ts`
- Modify: `src/main/index.ts`
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`

- [ ] **Step 1: Write IPC handler tests**

Create `tests/main/ipc/register-ipc-handlers.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { registerIpcHandlers } from '@main/ipc/register-ipc-handlers';
import type { BackendServices } from '@main/services';

function createIpcMainMock() {
  const handlers = new Map<string, (event: unknown, payload: unknown) => Promise<unknown>>();

  return {
    handlers,
    ipcMain: {
      handle: vi.fn((channel: string, handler: (event: unknown, payload: unknown) => Promise<unknown>) => {
        handlers.set(channel, handler);
      }),
      removeHandler: vi.fn((channel: string) => {
        handlers.delete(channel);
      }),
    },
  };
}

describe('registerIpcHandlers', () => {
  it('registers domain handlers and disposes them', () => {
    const mock = createIpcMainMock();
    const dispose = registerIpcHandlers(mock.ipcMain, createServicesMock());

    expect(mock.ipcMain.handle).toHaveBeenCalledWith('health:get', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('jobs:create', expect.any(Function));

    dispose();

    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('health:get');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('jobs:create');
  });

  it('validates payload before calling a service', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const handler = mock.handlers.get('jobs:update');
    expect(handler).toBeDefined();

    const envelope = await handler?.({}, { id: 'job-1', progress: 2 });

    expect(envelope).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: 'validation',
        fieldErrors: expect.arrayContaining([expect.objectContaining({ path: 'progress' })]),
      }),
    });
    expect(services.jobs.update).not.toHaveBeenCalled();
  });

  it('returns service data in an ok envelope', async () => {
    const mock = createIpcMainMock();
    registerIpcHandlers(mock.ipcMain, createServicesMock());

    const handler = mock.handlers.get('health:get');
    const envelope = await handler?.({}, undefined);

    expect(envelope).toEqual({
      ok: true,
      data: expect.objectContaining({
        overall: 'ok',
      }),
    });
  });
});

function createServicesMock(): BackendServices {
  return {
    appSettings: {
      get: vi.fn(),
      set: vi.fn(),
    },
    files: {
      listProjectFiles: vi.fn(),
    },
    health: {
      get: vi.fn().mockResolvedValue({
        overall: 'ok',
        database: { status: 'ok', path: 'F:\\mock\\infinity.sqlite' },
        providers: { configured: true, count: 1 },
        backgroundJobs: { active: 0 },
      }),
    },
    jobs: {
      create: vi.fn(),
      update: vi.fn(),
      listActive: vi.fn(),
    },
    memory: {
      createManual: vi.fn(),
      listActive: vi.fn(),
    },
    messages: {
      append: vi.fn(),
      listRecent: vi.fn(),
    },
    projects: {
      create: vi.fn(),
      get: vi.fn(),
      list: vi.fn(),
    },
    providers: {
      list: vi.fn(),
      listModels: vi.fn(),
    },
    sessions: {
      create: vi.fn(),
      get: vi.fn(),
      list: vi.fn(),
    },
  };
}
```

- [ ] **Step 2: Run IPC tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: FAIL because `@main/ipc/register-ipc-handlers` does not exist.

- [ ] **Step 3: Implement error mapping**

Create `src/main/ipc/error-mapping.ts`:

```ts
import { ZodError } from 'zod';
import { mapZodIssuesToFieldErrors, type UserFacingError } from '@shared/ipc';

export function toUserFacingError(error: unknown): UserFacingError {
  if (error instanceof ZodError) {
    return {
      code: 'validation',
      message: 'Некорректные данные запроса.',
      fieldErrors: mapZodIssuesToFieldErrors(error.issues),
    };
  }

  if (error instanceof RangeError) {
    return {
      code: 'validation',
      message: error.message,
    };
  }

  if (error instanceof Error && /not found|missing/i.test(error.message)) {
    return {
      code: 'not_found',
      message: 'Запрошенная запись не найдена.',
    };
  }

  return {
    code: 'internal',
    message: 'Не удалось выполнить действие. Попробуйте еще раз.',
  };
}
```

- [ ] **Step 4: Implement typed IPC handler registration**

Create `src/main/ipc/register-ipc-handlers.ts`:

```ts
import type { IpcMain } from 'electron';
import { ipcContracts, type IpcChannel, type IpcEnvelope } from '@shared/ipc';
import type { BackendServices } from '@main/services';
import { toUserFacingError } from './error-mapping';

type DomainHandler<C extends IpcChannel> = (
  payload: unknown,
) => Promise<IpcEnvelope<unknown>>;

function ok<T>(data: T): IpcEnvelope<T> {
  return { ok: true, data };
}

function createHandlers(services: BackendServices): Record<IpcChannel, DomainHandler<IpcChannel>> {
  return {
    'settings:get': async (payload) => ok(await services.appSettings.get(ipcContracts['settings:get'].input.parse(payload))),
    'settings:set': async (payload) => ok(await services.appSettings.set(ipcContracts['settings:set'].input.parse(payload))),
    'projects:list': async (payload) => {
      ipcContracts['projects:list'].input.parse(payload);
      return ok(await services.projects.list());
    },
    'projects:get': async (payload) => ok(await services.projects.get(ipcContracts['projects:get'].input.parse(payload))),
    'projects:create': async (payload) => ok(await services.projects.create(ipcContracts['projects:create'].input.parse(payload))),
    'sessions:list': async (payload) => ok(await services.sessions.list(ipcContracts['sessions:list'].input.parse(payload))),
    'sessions:get': async (payload) => ok(await services.sessions.get(ipcContracts['sessions:get'].input.parse(payload))),
    'sessions:create': async (payload) => ok(await services.sessions.create(ipcContracts['sessions:create'].input.parse(payload))),
    'messages:listRecent': async (payload) => ok(await services.messages.listRecent(ipcContracts['messages:listRecent'].input.parse(payload))),
    'messages:append': async (payload) => ok(await services.messages.append(ipcContracts['messages:append'].input.parse(payload))),
    'providers:list': async (payload) => {
      ipcContracts['providers:list'].input.parse(payload);
      return ok(await services.providers.list());
    },
    'providers:listModels': async (payload) => ok(await services.providers.listModels(ipcContracts['providers:listModels'].input.parse(payload))),
    'health:get': async (payload) => {
      ipcContracts['health:get'].input.parse(payload);
      return ok(await services.health.get());
    },
    'files:listProjectFiles': async (payload) => ok(await services.files.listProjectFiles(ipcContracts['files:listProjectFiles'].input.parse(payload))),
    'memory:listActive': async (payload) => ok(await services.memory.listActive(ipcContracts['memory:listActive'].input.parse(payload))),
    'memory:createManual': async (payload) => ok(await services.memory.createManual(ipcContracts['memory:createManual'].input.parse(payload))),
    'jobs:create': async (payload) => ok(await services.jobs.create(ipcContracts['jobs:create'].input.parse(payload))),
    'jobs:update': async (payload) => ok(await services.jobs.update(ipcContracts['jobs:update'].input.parse(payload))),
    'jobs:listActive': async (payload) => {
      ipcContracts['jobs:listActive'].input.parse(payload);
      return ok(await services.jobs.listActive());
    },
  };
}

export function registerIpcHandlers(
  ipcMain: Pick<IpcMain, 'handle' | 'removeHandler'>,
  services: BackendServices,
): () => void {
  const handlers = createHandlers(services);
  const channels = Object.keys(handlers) as IpcChannel[];

  for (const channel of channels) {
    ipcMain.handle(channel, async (_event, payload: unknown) => {
      try {
        return await handlers[channel](payload);
      } catch (error) {
        return {
          ok: false,
          error: toUserFacingError(error),
        };
      }
    });
  }

  return () => {
    for (const channel of channels) {
      ipcMain.removeHandler(channel);
    }
  };
}
```

Formatting note: after implementation, let Prettier wrap the long handler lines.

- [ ] **Step 5: Wire domain handlers into Electron main lifecycle**

Modify `src/main/index.ts`:

- Import `registerIpcHandlers`.
- Add module variable:

```ts
let disposeDomainIpcHandlers: (() => void) | undefined;
```

- After backend initialization and before `createMainWindow()`:

```ts
disposeDomainIpcHandlers = registerIpcHandlers(ipcMain, mainBackend.services);
```

- In the `before-quit` flow, before disposing the backend:

```ts
disposeDomainIpcHandlers?.();
disposeDomainIpcHandlers = undefined;
```

Expected: domain handlers are available only after backend services exist and are removed during app shutdown.

- [ ] **Step 6: Update main process tests**

Modify `tests/main/dev-renderer-url.test.ts` backend mock so it includes `services` with all keys used by `registerIpcHandlers`. Mock `@main/ipc/register-ipc-handlers` if the test only needs to assert lifecycle ordering:

```ts
const ipcRegistrationMock = vi.hoisted(() => {
  return {
    dispose: vi.fn(),
    registerIpcHandlers: vi.fn(() => ipcRegistrationMock.dispose),
  };
});

vi.mock('@main/ipc/register-ipc-handlers', () => {
  return {
    registerIpcHandlers: ipcRegistrationMock.registerIpcHandlers,
  };
});
```

Add an assertion in `initializes the backend with Electron userData before creating the main window`:

```ts
expect(ipcRegistrationMock.registerIpcHandlers).toHaveBeenCalledWith(
  electronMock.ipcMain,
  backendMock.backend.services,
);
```

Add an assertion in the quit test:

```ts
expect(ipcRegistrationMock.dispose).toHaveBeenCalledTimes(1);
```

- [ ] **Step 7: Run main IPC tests**

Run:

```powershell
npm run test -- tests/main/ipc/register-ipc-handlers.test.ts tests/main/dev-renderer-url.test.ts
```

Expected: PASS.

- [ ] **Step 8: Commit IPC handler registration**

Run:

```powershell
git add src/main/ipc src/main/index.ts tests/main/ipc tests/main/dev-renderer-url.test.ts
git commit -m "feat: register validated ipc handlers"
```

Expected: commit succeeds.

## Task 5: Preload Domain API

**Files:**

- Create: `src/preload/invoke.ts`
- Modify: `src/preload/index.ts`
- Test: `tests/preload/domain-api.test.ts`
- Test: `tests/preload/window-controls.test.ts`

- [ ] **Step 1: Write preload domain API tests**

Create `tests/preload/domain-api.test.ts`:

```ts
import type { ElectronBridge } from '../../src/shared/lib/electron-api';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => {
  return {
    exposeInMainWorld: vi.fn(),
    invoke: vi.fn(),
  };
});

vi.mock('electron', () => {
  return {
    contextBridge: {
      exposeInMainWorld: electronMock.exposeInMainWorld,
    },
    ipcRenderer: {
      invoke: electronMock.invoke,
    },
  };
});

describe('preload domain API bridge', () => {
  beforeEach(() => {
    vi.resetModules();
    electronMock.exposeInMainWorld.mockClear();
    electronMock.invoke.mockReset();
  });

  it('maps domain methods to fixed IPC channels', async () => {
    electronMock.invoke.mockResolvedValue({ ok: true, data: [] });

    await import('../../src/preload/index');

    const bridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as ElectronBridge;

    await bridge.projects.list();
    await bridge.jobs.listActive();

    expect(electronMock.invoke).toHaveBeenNthCalledWith(1, 'projects:list', undefined);
    expect(electronMock.invoke).toHaveBeenNthCalledWith(2, 'jobs:listActive', undefined);
  });

  it('unwraps user-facing errors as InfinityApiError', async () => {
    electronMock.invoke.mockResolvedValue({
      ok: false,
      error: {
        code: 'validation',
        message: 'Некорректные данные запроса.',
      },
    });

    await import('../../src/preload/index');

    const bridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as ElectronBridge;

    await expect(bridge.jobs.update({ id: 'job-1', progress: 0.5 })).rejects.toMatchObject({
      name: 'InfinityApiError',
      userFacing: {
        code: 'validation',
      },
    });
  });

  it('does not expose raw ipcRenderer methods', async () => {
    electronMock.invoke.mockResolvedValue({ ok: true, data: [] });

    await import('../../src/preload/index');

    const bridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as Record<string, unknown>;

    expect(bridge.ipcRenderer).toBeUndefined();
    expect(bridge.invoke).toBeUndefined();
    expect(bridge.on).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run preload tests to verify they fail**

Run:

```powershell
npm run test -- tests/preload/domain-api.test.ts
```

Expected: FAIL because the domain API is not exposed yet.

- [ ] **Step 3: Implement typed preload invoke helper**

Create `src/preload/invoke.ts`:

```ts
import { ipcRenderer } from 'electron';
import { InfinityApiError, type IpcChannel, type IpcEnvelope, type IpcRequest, type IpcResponse } from '@shared/ipc';

export async function invokeDomain<C extends IpcChannel>(
  channel: C,
  payload?: IpcRequest<C>,
): Promise<IpcResponse<C>> {
  const envelope = (await ipcRenderer.invoke(channel, payload)) as IpcEnvelope<IpcResponse<C>>;

  if (!envelope.ok) {
    throw new InfinityApiError(envelope.error);
  }

  return envelope.data;
}
```

- [ ] **Step 4: Expose domain methods from preload**

Modify `src/preload/index.ts`:

```ts
import { contextBridge, ipcRenderer } from 'electron';
import type { ElectronBridge } from '@shared/lib/electron-api';
import { invokeDomain } from './invoke';

const bridge: ElectronBridge = {
  ping: () => ipcRenderer.invoke('app:ping'),
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  windowControls: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    getState: () => ipcRenderer.invoke('window:get-state'),
  },
  appSettings: {
    get: (input) => invokeDomain('settings:get', input),
    set: (input) => invokeDomain('settings:set', input),
  },
  projects: {
    list: () => invokeDomain('projects:list'),
    get: (input) => invokeDomain('projects:get', input),
    create: (input) => invokeDomain('projects:create', input),
  },
  sessions: {
    list: (input) => invokeDomain('sessions:list', input),
    get: (input) => invokeDomain('sessions:get', input),
    create: (input) => invokeDomain('sessions:create', input),
  },
  messages: {
    listRecent: (input) => invokeDomain('messages:listRecent', input),
    append: (input) => invokeDomain('messages:append', input),
  },
  providers: {
    list: () => invokeDomain('providers:list'),
    listModels: (input) => invokeDomain('providers:listModels', input),
  },
  health: {
    get: () => invokeDomain('health:get'),
  },
  files: {
    listProjectFiles: (input) => invokeDomain('files:listProjectFiles', input),
  },
  memory: {
    listActive: (input) => invokeDomain('memory:listActive', input),
    createManual: (input) => invokeDomain('memory:createManual', input),
  },
  jobs: {
    create: (input) => invokeDomain('jobs:create', input),
    update: (input) => invokeDomain('jobs:update', input),
    listActive: () => invokeDomain('jobs:listActive'),
  },
};

contextBridge.exposeInMainWorld('infinity', bridge);
```

- [ ] **Step 5: Update existing preload window controls test**

Modify `tests/preload/window-controls.test.ts` so `electronMock.invoke` returns domain envelopes only for domain tests and preserves window-control return shapes:

```ts
invoke: vi.fn((channel: string) => {
  if (channel === 'window:toggle-maximize' || channel === 'window:get-state') {
    return Promise.resolve({ isMaximized: false });
  }

  if (channel.startsWith('window:')) {
    return Promise.resolve(undefined);
  }

  if (channel === 'app:ping') {
    return Promise.resolve('pong');
  }

  return Promise.resolve({ ok: true, data: undefined });
}),
```

Expected: existing window controls still call only fixed window channels.

- [ ] **Step 6: Run preload tests**

Run:

```powershell
npm run test -- tests/preload/domain-api.test.ts tests/preload/window-controls.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit preload domain API**

Run:

```powershell
git add src/preload src/shared/lib/electron-api.ts tests/preload
git commit -m "feat: expose typed domain api from preload"
```

Expected: commit succeeds.

## Task 6: Health And Background Jobs UI Proof

**Files:**

- Modify: `src/features/health/HealthScreen.tsx`
- Modify: `src/features/health/HealthScreen.module.css`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/health-screen-backend.test.tsx`

- [ ] **Step 1: Write health UI test**

Create `tests/app/health-screen-backend.test.tsx`:

```tsx
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import type { ElectronBridge } from '@shared/lib/electron-api';
import { HealthScreen } from '@features/health/HealthScreen';

describe('HealthScreen backend integration', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        health: {
          get: vi.fn().mockResolvedValue({
            overall: 'warning',
            database: {
              status: 'ok',
              path: 'F:\\mock-user-data\\data\\infinity.sqlite',
            },
            providers: {
              configured: false,
              count: 0,
            },
            backgroundJobs: {
              active: 1,
            },
          }),
        },
        jobs: {
          listActive: vi.fn().mockResolvedValue([
            {
              id: 'job-1',
              type: 'health.check',
              status: 'running',
              scopeType: 'app',
              projectId: null,
              sessionId: null,
              fileId: null,
              progress: 0.5,
              userStatus: 'Фоновая проверка',
              details: {},
              error: null,
              createdAt: '2026-05-18T00:00:00.000Z',
              updatedAt: '2026-05-18T00:00:00.000Z',
              startedAt: '2026-05-18T00:00:00.000Z',
              finishedAt: null,
            },
          ]),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  it('renders backend health and active background jobs', async () => {
    render(<HealthScreen />);

    expect(screen.getByRole('heading', { name: 'Состояние приложения' })).toBeInTheDocument();

    await waitFor(() => {
      expect(window.infinity.health.get).toHaveBeenCalledTimes(1);
      expect(window.infinity.jobs.listActive).toHaveBeenCalledTimes(1);
    });

    expect(await screen.findByText('База данных активна')).toBeInTheDocument();
    expect(screen.getByText('Провайдер не настроен')).toBeInTheDocument();
    expect(screen.getByText('Фоновая проверка')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
  });

  it('renders user-facing API errors quietly', async () => {
    vi.mocked(window.infinity.health.get).mockRejectedValueOnce({
      userFacing: {
        code: 'internal',
        message: 'Не удалось выполнить действие. Попробуйте еще раз.',
      },
    });

    render(<HealthScreen />);

    expect(await screen.findByText('Не удалось выполнить действие. Попробуйте еще раз.')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run UI test to verify it fails**

Run:

```powershell
npm run test -- tests/app/health-screen-backend.test.tsx
```

Expected: FAIL because `HealthScreen` still renders static content.

- [ ] **Step 3: Update health i18n copy**

Modify `src/shared/i18n/resources.ts` under `routes.health`:

```ts
health: {
  title: 'Состояние приложения',
  description: 'Тихая проверка базы, провайдеров, моделей, embeddings и фоновых задач.',
  loading: 'Проверяем локальное состояние...',
  databaseActive: 'База данных активна',
  databaseUnavailable: 'База данных недоступна',
  providerReady: 'Провайдер настроен',
  providerMissing: 'Провайдер не настроен',
  activeJobs: 'Фоновые задачи',
  noActiveJobs: 'Активных фоновых задач нет',
  progressLabel: '{{value}}%',
},
```

- [ ] **Step 4: Implement health screen backend loading**

Modify `src/features/health/HealthScreen.tsx`:

```tsx
import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { Activity } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { IpcResponse, UserFacingError } from '@shared/ipc';
import { StatusChip } from '@shared/ui';
import styles from './HealthScreen.module.css';

type HealthState =
  | { readonly status: 'loading' }
  | {
      readonly status: 'ready';
      readonly health: IpcResponse<'health:get'>;
      readonly jobs: IpcResponse<'jobs:listActive'>;
    }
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
    message: 'Не удалось выполнить действие. Попробуйте еще раз.',
  };
}
```

Inside `HealthScreen`, load both calls:

```tsx
const [state, setState] = useState<HealthState>({ status: 'loading' });

useEffect(() => {
  let isMounted = true;

  async function loadHealth(): Promise<void> {
    try {
      const [health, jobs] = await Promise.all([
        window.infinity.health.get(),
        window.infinity.jobs.listActive(),
      ]);

      if (isMounted) {
        setState({ status: 'ready', health, jobs });
      }
    } catch (error) {
      if (isMounted) {
        setState({ status: 'error', error: toUserFacingError(error) });
      }
    }
  }

  void loadHealth();

  return () => {
    isMounted = false;
  };
}, []);
```

Render rules:

- Loading state shows `routes.health.loading`.
- Error state shows `state.error.message` in warning `StatusChip`.
- Ready state shows:
  - database status: success if `health.database.status === 'ok'`, danger otherwise;
  - provider status: success if `health.providers.configured`, warning otherwise;
  - active jobs list from `jobs`;
  - progress as `Math.round(job.progress * 100)%`.
- Keep layout centered and quiet. Do not add dashboard cards or permanent sidebars.

- [ ] **Step 5: Update health CSS**

Modify `src/features/health/HealthScreen.module.css`:

- Keep `.screen` centered.
- Add `.statusList` as a compact vertical list.
- Add `.jobList` and `.jobRow` for active jobs.
- Use existing theme tokens only.

Minimum CSS:

```css
.statusList,
.jobList {
  display: grid;
  width: min(520px, 100%);
  gap: 10px;
}

.jobRow {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 14px;
  border-top: 1px solid var(--color-border);
  padding-top: 10px;
  color: var(--color-text-muted);
  font-size: 13px;
}

.jobRow strong {
  color: var(--color-text);
  font-weight: 600;
}
```

- [ ] **Step 6: Run health UI test**

Run:

```powershell
npm run test -- tests/app/health-screen-backend.test.tsx
```

Expected: PASS.

- [ ] **Step 7: Run related app tests**

Run:

```powershell
npm run test -- tests/app/health-screen-backend.test.tsx tests/app/shell.test.tsx tests/app/routing.test.tsx
```

Expected: PASS.

- [ ] **Step 8: Commit health UI proof**

Run:

```powershell
git add src/features/health src/shared/i18n/resources.ts tests/app/health-screen-backend.test.tsx
git commit -m "feat: show backend health and jobs"
```

Expected: commit succeeds.

## Task 7: Boundary Scans And Rough Plan Link

**Files:**

- Modify: `00plans/v1-rough-implementation-plan.md`
- Verify: `src/main`, `src/preload`, `src/shared`, `src/app`, `src/features`, `tests`

- [ ] **Step 1: Link the detailed Stage 3 plan**

In `00plans/v1-rough-implementation-plan.md`, under `## Stage 3: IPC boundary и backend services`, add:

```markdown
**Детальный implementation plan:** `00plans/v1-stage-3-ipc-boundary-backend-services-plan.md`.
```

Expected: Stage 3 matches Stage 0, Stage 1 and Stage 2 documentation style.

- [ ] **Step 2: Run TypeScript typecheck**

Run:

```powershell
npm run typecheck
```

Expected: PASS.

- [ ] **Step 3: Run ESLint**

Run:

```powershell
npm run lint
```

Expected: PASS with zero warnings.

- [ ] **Step 4: Run all tests**

Run:

```powershell
npm run test
```

Expected: PASS.

- [ ] **Step 5: Run production build**

Run:

```powershell
npm run build
```

Expected: PASS.

- [ ] **Step 6: Scan renderer for forbidden imports**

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

- [ ] **Step 7: Scan preload for raw IPC exposure**

Run:

```powershell
$preload = Get-Content -Raw -Encoding UTF8 src\preload\index.ts
if ($preload -match "ipcRenderer:\s*ipcRenderer|invoke:\s*ipcRenderer\.invoke|on:\s*ipcRenderer\.on") {
  throw 'Preload exposes raw ipcRenderer capabilities.'
}
```

Expected: command exits with code `0`.

- [ ] **Step 8: Scan Zustand boundary**

Run:

```powershell
$stores = Get-ChildItem -Path src\app\state,src\features -Recurse -File -Include *store*.ts,*state*.ts
foreach ($file in $stores) {
  $content = Get-Content -Raw -Encoding UTF8 $file.FullName
  if ($content -match "ProjectDto|SessionDto|MessageDto|FileDto|MemoryItemDto|BackgroundJobDto|providerId|messages:|projects:") {
    $file.FullName
  }
}
```

Expected: no output except false positives that are type-only comments in future docs. If output points to real store state, move canonical data back to backend/IPC.

- [ ] **Step 9: Scan IPC contracts for unvalidated channels**

Run:

```powershell
$contracts = Get-Content -Raw -Encoding UTF8 src\shared\ipc\contracts.ts
$handlers = Get-Content -Raw -Encoding UTF8 src\main\ipc\register-ipc-handlers.ts
foreach ($channel in @(
  'settings:get',
  'settings:set',
  'projects:list',
  'projects:get',
  'projects:create',
  'sessions:list',
  'sessions:get',
  'sessions:create',
  'messages:listRecent',
  'messages:append',
  'providers:list',
  'providers:listModels',
  'health:get',
  'files:listProjectFiles',
  'memory:listActive',
  'memory:createManual',
  'jobs:create',
  'jobs:update',
  'jobs:listActive'
)) {
  if ($contracts -notmatch [regex]::Escape("'$channel'")) { throw "Contract missing $channel" }
  if ($handlers -notmatch [regex]::Escape("'$channel'")) { throw "Handler missing $channel" }
}
```

Expected: command exits with code `0`.

- [ ] **Step 10: Commit rough-plan link and verification fixes**

Run:

```powershell
git status --short
git add 00plans/v1-rough-implementation-plan.md src tests package.json package-lock.json
git commit -m "docs: link stage 3 implementation plan"
```

Expected: commit succeeds if the rough-plan link changed or verification fixes changed files. If there are no changes after previous commits, `git status --short` is clean.

## Acceptance Checklist

- [ ] `zod` is installed and locked.
- [ ] Shared IPC contracts live in `src/shared/ipc`.
- [ ] Each IPC channel has an input schema and output schema.
- [ ] Renderer-facing DTOs are camelCase.
- [ ] Repository rows stay snake_case.
- [ ] Preload exposes fixed domain methods, not raw `ipcRenderer`.
- [ ] Renderer does not import Electron, Node.js, Kysely, SQLite, filesystem, `@main`, or `ipcRenderer`.
- [ ] Main process registers domain handlers only after backend services are initialized.
- [ ] IPC handlers validate payload before service calls.
- [ ] Validation failures return user-facing error envelopes.
- [ ] Preload unwraps error envelopes into `InfinityApiError`.
- [ ] Backend services cover app settings, projects, sessions, messages, providers, health, files, memory and jobs.
- [ ] Background jobs can be created through services.
- [ ] Background jobs can be updated through services.
- [ ] Active background jobs can be listed through IPC.
- [ ] Health screen shows database/provider/job status from backend.
- [ ] Zustand remains UI-only and does not hold canonical domain data.
- [ ] Existing window controls still work.
- [ ] `npm run typecheck` passes.
- [ ] `npm run lint` passes.
- [ ] `npm run test` passes.
- [ ] `npm run build` passes.

## Risks And Mitigations

- Risk: IPC contracts become a generic RPC surface.
  Mitigation: channel names stay domain-specific, payload schemas are small, and no raw SQL/filesystem/provider controls are exposed.

- Risk: renderer starts caching canonical data in Zustand.
  Mitigation: Stage 3 uses direct bridge calls only for health proof and keeps domain rows out of `src/app/state`; later TanStack Query owns async cache.

- Risk: service DTO mapping drifts from repository schema.
  Mitigation: service tests exercise real SQLite migrations and repository rows before mapping to DTOs.

- Risk: error messages leak internal exceptions.
  Mitigation: `toUserFacingError()` returns generic internal copy for unknown errors and detailed field paths only for validation.

- Risk: preload accidentally exposes `ipcRenderer`.
  Mitigation: preload tests and raw IPC exposure scan block `ipcRenderer`, `invoke`, and `on` exposure.

## Self-Review

- Spec coverage: this plan covers typed IPC, safe preload API, Zod validation, user-facing errors, backend services, background jobs and renderer security boundaries.
- Scope check: this plan does not implement setup wizard, create-project wizard, provider adapters, chat runtime, file ingestion, RAG, memory review, message search, TanStack Query, or Playwright.
- Current-state fit: Zustand foundation and SQLite repositories already exist, so the plan extends them instead of recreating them.
- Placeholder scan: the plan names concrete files, channels, methods, tests, commands, expected outputs, commit messages and verification scans.
- Type consistency: channel names, service method names, bridge method names and tests use the same vocabulary across tasks.

## Execution Handoff

Plan complete and saved to `00plans/v1-stage-3-ipc-boundary-backend-services-plan.md`.

Two execution options:

1. Subagent-Driven - dispatch a fresh subagent per task, review between tasks, fast iteration.
2. Inline Execution - execute tasks in this session using batch checkpoints.
