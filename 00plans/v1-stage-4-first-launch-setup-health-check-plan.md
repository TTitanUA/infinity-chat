# Stage 4: First Launch Setup And Health Check Implementation Plan

> **Post-migration status:** HISTORICAL. This plan was written before the Docker/Postgres/Qdrant/file-vault cutover. Do not execute it task-by-task. Use it only as UX/product context together with `00plans/v1-rough-implementation-plan.md` and `00plans/v1-stages-0-8-post-migration-audit-and-rewrite-plan.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** реализовать первый вход пользователя в приложение: определение configured/not configured, спокойный setup wizard, стартовый health check и понятный статус при отсутствии провайдера.

**Architecture:** SQLite остается canonical state для `configured`, locale, provider/model records и health data; renderer получает все через typed preload IPC. Setup wizard держит только локальное состояние шагов и выбора provider mode в React state, без Zustand и без persistence в renderer. Стартовый flow контролируется route-level `StartupGate`: первый запуск ведет в `/setup`, обычный запуск из `/` ведет через `/health` и затем в `/projects`.

**Tech Stack:** Electron, React, TypeScript, TanStack Router, CSS Modules, CSS custom properties, i18next/react-i18next, Zod, SQLite/Kysely, Vitest, React Testing Library, npm.

---

## Sources And Current State

- Stage source: `00plans/v1-rough-implementation-plan.md`, раздел `Stage 4: First launch setup и health check`.
- Development rules: `00docs/development-rules-v1.md`.
- Technical source: `00docs/technical-spec-v1.md`, разделы `Routing`, `State management`, `IPC`, `Background jobs`, `AI providers`.
- Design source: `00docs/design-v1.md`, разделы `Empty Canvas + Windows Title Bar`, `Фидбек и состояния`, `Проектирование будущих экранов`.
- Storage decision from Stage 2/backlog: `00docs/backlog.md`, раздел `Custom data directory`.
- Existing setup placeholder:
  - `src/features/setup/SetupScreen.tsx`;
  - `src/features/setup/SetupScreen.module.css`.
- Existing health proof:
  - `src/features/health/HealthScreen.tsx`;
  - `src/features/health/HealthScreen.module.css`;
  - `tests/app/health-screen-backend.test.tsx`.
- Existing typed IPC/services:
  - `src/shared/ipc/contracts.ts`;
  - `src/shared/lib/electron-api.ts`;
  - `src/preload/index.ts`;
  - `src/main/ipc/register-ipc-handlers.ts`;
  - `src/main/services/*`;
  - `src/main/backend.ts`.
- Context7 TanStack Router docs checked during planning:
  - best match: `/tanstack/router`;
  - `useNavigate()` accepts object navigation like `navigate({ to: '/projects' })`;
  - route tests can use `createMemoryHistory({ initialEntries: [...] })`.

## Stage Decisions

- Stage 4 does not implement custom data directory switching. The wizard shows and confirms the default directory from Stage 2: `app.getPath('userData')/data`. The custom data root remains future backlog until a bootstrap config and file migration decision exist.
- Stage 4 does not implement real external provider credentials or OpenAI-compatible adapters. It offers two first-launch provider choices:
  - `skip`: finish setup without a provider; health shows a calm warning.
  - `mock`: create an enabled `mock` provider with chat, embedding and vision mock models so later stages can test provider capability metadata. Provider embedding models are not the v1 Basic source for memory/RAG embeddings.
- Stage 4 adds a dedicated `setup` IPC domain instead of composing setup from arbitrary renderer calls to `settings` and `providers`. This keeps first-launch writes atomic and keeps provider defaults in main/backend.
- `configured` and `locale` are stored in `app_settings`. `configured === true` is the only signal that setup is complete.
- Setup wizard state stays local to `SetupScreen`. Zustand is not used because the wizard does not need cross-route or cross-overlay state.
- Health data remains backend-derived. Renderer does not cache health, providers, models, jobs or app settings in Zustand.
- `HealthScreen` can call an optional `onReady` callback after it successfully loads backend health. The route wrapper uses this to continue startup to `/projects`; standalone component tests do not need a router.
- Stage 4 does not install TanStack Query or React Hook Form. Direct bridge calls remain acceptable here because the stage has small one-shot loads and the project has not installed those packages yet.

## File Structure

- Modify: `src/shared/ipc/contracts.ts` - add setup schemas/channels and extend health DTO.
- Modify: `src/shared/lib/electron-api.ts` - add `SetupBridge`.
- Modify: `src/preload/index.ts` - expose setup methods.
- Create: `src/main/services/provider-capabilities.ts` - shared provider/model capability summary.
- Create: `src/main/services/setup-service.ts` - get first-launch status and complete setup.
- Modify: `src/main/services/health-service.ts` - include providers, chat models, internal embeddings readiness, vision and jobs.
- Modify: `src/main/services/index.ts` - wire setup service and pass database paths.
- Modify: `src/main/backend.ts` - pass `paths` into service creation.
- Modify: `src/main/ipc/register-ipc-handlers.ts` - register setup channels.
- Create: `src/app/bootstrap/StartupGate.tsx`.
- Create: `src/app/bootstrap/StartupGate.module.css`.
- Modify: `src/app/routing/routes.tsx` - wrap root layout with `StartupGate`, add setup/health route wrappers.
- Modify: `src/features/setup/SetupScreen.tsx` - implement wizard.
- Modify: `src/features/setup/SetupScreen.module.css` - implement quiet centered wizard layout.
- Modify: `src/features/health/HealthScreen.tsx` - render full Stage 4 health details and call `onReady`.
- Modify: `src/features/health/HealthScreen.module.css` - compact status layout.
- Modify: `src/app/shell/TitleBar.tsx` - load quiet health dot tone from backend.
- Modify: `src/shared/i18n/resources.ts` - add setup, startup and health copy.
- Test: `tests/shared/ipc-contracts.test.ts`.
- Test: `tests/main/services/setup-service.test.ts`.
- Modify: `tests/main/services/backend-services.test.ts`.
- Modify: `tests/main/ipc/register-ipc-handlers.test.ts`.
- Modify: `tests/preload/domain-api.test.ts`.
- Create: `tests/app/startup-gate.test.tsx`.
- Create: `tests/app/setup-screen.test.tsx`.
- Modify: `tests/app/health-screen-backend.test.tsx`.
- Modify: `tests/app/routing.test.tsx`.
- Modify: `tests/app/shell.test.tsx`.
- Modify: `00plans/v1-rough-implementation-plan.md` - add Stage 4 detailed plan link.

## IPC Surface

Add this setup API under `window.infinity.setup`:

```ts
export type SetupBridge = {
  readonly getStatus: () => Promise<IpcResponse<'setup:getStatus'>>;
  readonly complete: (
    input: IpcRequest<'setup:complete'>,
  ) => Promise<IpcResponse<'setup:complete'>>;
};
```

Setup status shape:

```ts
export type SetupStatus = {
  readonly configured: boolean;
  readonly locale: 'ru';
  readonly dataDirectory: string;
  readonly databasePath: string;
  readonly providers: {
    readonly configured: boolean;
    readonly count: number;
    readonly enabledCount: number;
  };
  readonly models: {
    readonly chatConfigured: boolean;
    readonly chatCount: number;
  };
  readonly embeddings: {
    readonly configured: boolean;
    readonly count: number;
  };
  readonly vision: {
    readonly available: boolean;
    readonly count: number;
  };
};
```

Setup completion input:

```ts
export type CompleteSetupInput = {
  readonly locale: 'ru';
  readonly dataDirectoryConfirmed: true;
  readonly providerMode: 'skip' | 'mock';
};
```

## Task 1: Preflight And Baseline

**Files:**

- Read: `AGENTS.md`
- Read: `00docs/development-rules-v1.md`
- Read: `00docs/technical-spec-v1.md`
- Read: `00docs/design-v1.md`
- Read: `00docs/backlog.md`
- Read: `00plans/v1-rough-implementation-plan.md`
- Verify: `package.json`
- Verify: `src/features/setup/SetupScreen.tsx`
- Verify: `src/features/health/HealthScreen.tsx`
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
git checkout -b codex/v1-stage-4-first-launch-setup-health-check
```

Expected: branch `codex/v1-stage-4-first-launch-setup-health-check` is created. If it already exists, run:

```powershell
git switch codex/v1-stage-4-first-launch-setup-health-check
```

- [ ] **Step 4: Read required project instructions**

Run each command from `F:\projects\infinity-chat`:

```powershell
Get-Content -Raw -Encoding UTF8 AGENTS.md
Get-Content -Raw -Encoding UTF8 00docs\development-rules-v1.md
Get-Content -Raw -Encoding UTF8 00docs\technical-spec-v1.md
Get-Content -Raw -Encoding UTF8 00docs\design-v1.md
Get-Content -Raw -Encoding UTF8 00docs\backlog.md
Get-Content -Raw -Encoding UTF8 00plans\v1-rough-implementation-plan.md
```

Expected: instructions confirm typed IPC, SQLite canonical state, renderer security boundary, `ru` locale, no permanent sidebars, setup plans in `00plans`, and final verification with `typecheck`, `lint`, `test`, and `build`.

- [ ] **Step 5: Run baseline checks**

Run:

```powershell
npm run typecheck
npm run test
```

Expected: current Stage 0-3 source typechecks and tests pass before Stage 4 edits.

## Task 2: Shared Setup Contracts And Health DTO

**Files:**

- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Test: `tests/shared/ipc-contracts.test.ts`

- [ ] **Step 1: Extend shared IPC contract tests**

Modify `tests/shared/ipc-contracts.test.ts` by adding these cases:

```ts
it('knows the Stage 4 setup channels', () => {
  expect(isIpcChannel('setup:getStatus')).toBe(true);
  expect(isIpcChannel('setup:complete')).toBe(true);
});

it('validates setup completion payloads', () => {
  const payload = {
    dataDirectoryConfirmed: true,
    locale: 'ru',
    providerMode: 'mock',
  } satisfies IpcRequest<'setup:complete'>;

  expect(ipcContracts['setup:complete'].input.parse(payload)).toEqual(payload);
});

it('rejects setup completion when the data directory was not confirmed', () => {
  const result = ipcContracts['setup:complete'].input.safeParse({
    dataDirectoryConfirmed: false,
    locale: 'ru',
    providerMode: 'skip',
  });

  expect(result.success).toBe(false);
});

it('validates extended health capability status', () => {
  expect(
    ipcContracts['health:get'].output.parse({
      overall: 'warning',
      database: {
        path: 'F:\\mock-user-data\\data\\infinity.sqlite',
        status: 'ok',
      },
      providers: {
        configured: false,
        count: 0,
        enabledCount: 0,
      },
      models: {
        chatConfigured: false,
        chatCount: 0,
      },
      embeddings: {
        configured: false,
        count: 0,
      },
      vision: {
        available: false,
        count: 0,
      },
      backgroundJobs: {
        active: 0,
      },
    }),
  ).toMatchObject({
    overall: 'warning',
    providers: { configured: false },
    models: { chatConfigured: false },
  });
});
```

- [ ] **Step 2: Run contract test to verify it fails**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts
```

Expected: FAIL because `setup:getStatus`, `setup:complete`, and extended health fields do not exist yet.

- [ ] **Step 3: Add setup schemas and extend health output**

Modify `src/shared/ipc/contracts.ts`:

```ts
export const setupProviderModeSchema = z.enum(['skip', 'mock']);
export const appSettingKeySchema = z.enum(['configured', 'locale', 'theme']);

export const providerCapabilitySummarySchema = z
  .object({
    providers: z
      .object({
        configured: z.boolean(),
        count: z.number().int().nonnegative(),
        enabledCount: z.number().int().nonnegative(),
      })
      .strict(),
    models: z
      .object({
        chatConfigured: z.boolean(),
        chatCount: z.number().int().nonnegative(),
      })
      .strict(),
    embeddings: z
      .object({
        configured: z.boolean(),
        count: z.number().int().nonnegative(),
      })
      .strict(),
    vision: z
      .object({
        available: z.boolean(),
        count: z.number().int().nonnegative(),
      })
      .strict(),
  })
  .strict();

export const setupStatusDtoSchema = providerCapabilitySummarySchema
  .extend({
    configured: z.boolean(),
    locale: z.literal('ru'),
    dataDirectory: z.string().trim().min(1),
    databasePath: z.string().trim().min(1),
  })
  .strict();

export const completeSetupInputSchema = z
  .object({
    locale: z.literal('ru'),
    dataDirectoryConfirmed: z.literal(true),
    providerMode: setupProviderModeSchema.default('skip'),
  })
  .strict();

export const healthStatusDtoSchema = providerCapabilitySummarySchema
  .extend({
    overall: healthToneSchema,
    database: z
      .object({
        status: healthToneSchema,
        path: z.string(),
      })
      .strict(),
    backgroundJobs: z
      .object({
        active: z.number().int().nonnegative(),
      })
      .strict(),
  })
  .strict();
```

Then add the setup channels to `ipcContracts` before `settings:get`:

```ts
'setup:getStatus': {
  input: emptyPayloadSchema,
  output: setupStatusDtoSchema,
},
'setup:complete': {
  input: completeSetupInputSchema,
  output: setupStatusDtoSchema,
},
```

- [ ] **Step 4: Add setup bridge type**

Modify `src/shared/lib/electron-api.ts`:

```ts
export type SetupBridge = {
  readonly getStatus: () => Promise<IpcResponse<'setup:getStatus'>>;
  readonly complete: (
    input: IpcRequest<'setup:complete'>,
  ) => Promise<IpcResponse<'setup:complete'>>;
};

export type ElectronBridge = {
  readonly ping: () => Promise<'pong'>;
  readonly getAppInfo: () => Promise<AppInfo>;
  readonly windowControls: WindowControlsBridge;
  readonly setup: SetupBridge;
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

- [ ] **Step 5: Run shared tests**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit shared contracts**

Run:

```powershell
git add src/shared/ipc/contracts.ts src/shared/lib/electron-api.ts tests/shared/ipc-contracts.test.ts
git commit -m "feat: add setup ipc contracts"
```

Expected: commit succeeds.

## Task 3: Backend Setup Service And Capability Summary

**Files:**

- Create: `src/main/services/provider-capabilities.ts`
- Create: `src/main/services/setup-service.ts`
- Modify: `src/main/services/health-service.ts`
- Modify: `src/main/services/index.ts`
- Modify: `src/main/backend.ts`
- Test: `tests/main/services/setup-service.test.ts`
- Modify: `tests/main/services/backend-services.test.ts`

- [ ] **Step 1: Write setup service tests**

Create `tests/main/services/setup-service.test.ts`:

```ts
// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMainBackend } from '@main/backend';

async function createBackendFixture() {
  const userDataPath = join(tmpdir(), `infinity-chat-setup-${crypto.randomUUID()}`);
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

describe('setup service', () => {
  it('reports an unconfigured app with default local paths', async () => {
    const fixture = await createBackendFixture();

    try {
      await expect(fixture.backend.services.setup.getStatus()).resolves.toMatchObject({
        configured: false,
        locale: 'ru',
        dataDirectory: expect.stringContaining('data'),
        databasePath: expect.stringContaining('infinity.sqlite'),
        providers: {
          configured: false,
          count: 0,
          enabledCount: 0,
        },
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('completes setup without a provider and leaves health in warning state', async () => {
    const fixture = await createBackendFixture();

    try {
      const status = await fixture.backend.services.setup.complete({
        dataDirectoryConfirmed: true,
        locale: 'ru',
        providerMode: 'skip',
      });
      const health = await fixture.backend.services.health.get();

      expect(status.configured).toBe(true);
      expect(status.providers.configured).toBe(false);
      expect(health.overall).toBe('warning');
      expect(health.providers.configured).toBe(false);
    } finally {
      await fixture.cleanup();
    }
  });

  it('creates an idempotent mock provider with chat, embedding and vision capability metadata', async () => {
    const fixture = await createBackendFixture();

    try {
      await fixture.backend.services.setup.complete({
        dataDirectoryConfirmed: true,
        locale: 'ru',
        providerMode: 'mock',
      });
      const second = await fixture.backend.services.setup.complete({
        dataDirectoryConfirmed: true,
        locale: 'ru',
        providerMode: 'mock',
      });
      const providers = await fixture.backend.services.providers.list();
      const health = await fixture.backend.services.health.get();

      expect(second.configured).toBe(true);
      expect(providers).toHaveLength(1);
      expect(health.providers.configured).toBe(true);
      expect(health.models.chatConfigured).toBe(true);
      expect(health.embeddings.configured).toBe(false);
      expect(health.vision.available).toBe(true);
    } finally {
      await fixture.cleanup();
    }
  });
});
```

- [ ] **Step 2: Update existing health service test expectations**

Modify `tests/main/services/backend-services.test.ts` health mock expectations:

```ts
expect(health.database.status).toBe('ok');
expect(health.backgroundJobs.active).toBe(1);
expect(health.providers.enabledCount).toBe(0);
expect(health.models.chatConfigured).toBe(false);
expect(health.embeddings.configured).toBe(false);
expect(health.vision.available).toBe(false);
expect(health.overall).toBe('warning');
```

- [ ] **Step 3: Run service tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/services/setup-service.test.ts tests/main/services/backend-services.test.ts
```

Expected: FAIL because setup service and extended health fields do not exist.

- [ ] **Step 4: Add provider capability summary helper**

Create `src/main/services/provider-capabilities.ts`:

```ts
import type { Repositories } from '@main/db/repositories';
import type { IpcResponse } from '@shared/ipc';

export type ProviderCapabilitySummary = Pick<
  IpcResponse<'health:get'>,
  'providers' | 'models' | 'embeddings' | 'vision'
>;

export async function getProviderCapabilitySummary(
  repositories: Repositories,
): Promise<ProviderCapabilitySummary> {
  const providers = await repositories.providers.listProviders();
  const enabledProviders = providers.filter((provider) => provider.enabled === 1);
  const models = (
    await Promise.all(
      enabledProviders.map((provider) => repositories.providers.listModels(provider.id)),
    )
  ).flat();
  const chatCount = models.filter((model) => model.model_type === 'chat').length;
  const visionCount = models.filter(
    (model) => model.model_type === 'vision' || model.supports_vision === 1,
  ).length;

  return {
    providers: {
      configured: enabledProviders.length > 0,
      count: providers.length,
      enabledCount: enabledProviders.length,
    },
    models: {
      chatConfigured: chatCount > 0,
      chatCount,
    },
    embeddings: {
      configured: false,
      count: 0,
    },
    vision: {
      available: visionCount > 0,
      count: visionCount,
    },
  };
}
```

- [ ] **Step 5: Add setup service**

Create `src/main/services/setup-service.ts`:

```ts
import type { DatabasePaths } from '@main/db/paths';
import type { Repositories } from '@main/db/repositories';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { getProviderCapabilitySummary } from './provider-capabilities';

export type SetupService = {
  getStatus(): Promise<IpcResponse<'setup:getStatus'>>;
  complete(input: IpcRequest<'setup:complete'>): Promise<IpcResponse<'setup:complete'>>;
};

const mockProviderName = 'Mock Provider';
const mockModels = [
  {
    name: 'mock-chat',
    modelType: 'chat',
    contextWindow: 8192,
    supportsStreaming: true,
    supportsVision: false,
    supportsEmbeddings: false,
  },
  {
    name: 'mock-embeddings',
    modelType: 'embedding',
    contextWindow: null,
    supportsStreaming: false,
    supportsVision: false,
    supportsEmbeddings: true,
  },
  {
    name: 'mock-vision',
    modelType: 'vision',
    contextWindow: 8192,
    supportsStreaming: false,
    supportsVision: true,
    supportsEmbeddings: false,
  },
] as const;

export function createSetupService(paths: DatabasePaths, repositories: Repositories): SetupService {
  async function getConfigured(): Promise<boolean> {
    return (await repositories.appSettings.get<boolean>('configured')) === true;
  }

  async function getLocale(): Promise<'ru'> {
    const storedLocale = await repositories.appSettings.get<string>('locale');

    return storedLocale === 'ru' ? 'ru' : 'ru';
  }

  async function buildStatus(): Promise<IpcResponse<'setup:getStatus'>> {
    return {
      configured: await getConfigured(),
      locale: await getLocale(),
      dataDirectory: paths.dataDir,
      databasePath: paths.dbPath,
      ...(await getProviderCapabilitySummary(repositories)),
    };
  }

  async function ensureMockProvider(): Promise<void> {
    const providers = await repositories.providers.listProviders();
    const existing = providers.find(
      (provider) =>
        provider.enabled === 1 && provider.kind === 'mock' && provider.name === mockProviderName,
    );
    const provider =
      existing ??
      (await repositories.providers.createProvider({
        enabled: 1,
        kind: 'mock',
        name: mockProviderName,
        settings: { source: 'setup' },
      }));
    const existingModels = await repositories.providers.listModels(provider.id);
    const existingModelNames = new Set(existingModels.map((model) => model.name));

    for (const model of mockModels) {
      if (existingModelNames.has(model.name)) {
        continue;
      }

      await repositories.providers.createModel({
        providerId: provider.id,
        ...model,
      });
    }
  }

  return {
    getStatus: buildStatus,

    async complete(input) {
      const parsed = ipcContracts['setup:complete'].input.parse(input);

      if (parsed.providerMode === 'mock') {
        await ensureMockProvider();
      }

      await repositories.appSettings.set('locale', parsed.locale);
      await repositories.appSettings.set('configured', true);

      return buildStatus();
    },
  };
}
```

- [ ] **Step 6: Extend health service**

Modify `src/main/services/health-service.ts`:

```ts
import type { Repositories } from '@main/db/repositories';
import type { SqliteConnection } from '@main/db/sqlite';
import type { IpcResponse } from '@shared/ipc';
import { getProviderCapabilitySummary } from './provider-capabilities';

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
        (connection.native.prepare('SELECT 1 AS ok').get() as { ok?: number } | undefined)?.ok ===
        1;
      const activeJobs = await repositories.jobs.listActiveJobs();
      const capabilities = await getProviderCapabilitySummary(repositories);

      return {
        overall:
          databaseOk &&
          capabilities.providers.configured &&
          capabilities.models.chatConfigured &&
          activeJobs.length === 0
            ? 'ok'
            : 'warning',
        database: {
          status: databaseOk ? 'ok' : 'error',
          path: connection.databasePath,
        },
        ...capabilities,
        backgroundJobs: {
          active: activeJobs.length,
        },
      };
    },
  };
}
```

- [ ] **Step 7: Wire setup service into backend services**

Modify `src/main/services/index.ts`:

```ts
import type { DatabasePaths } from '@main/db/paths';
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
import { createSetupService } from './setup-service';

export function createBackendServices(
  connection: SqliteConnection,
  repositories: Repositories,
  paths: DatabasePaths,
) {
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
    setup: createSetupService(paths, repositories),
  };
}

export type BackendServices = ReturnType<typeof createBackendServices>;
```

Modify `src/main/backend.ts`:

```ts
const services = createBackendServices(connection, repositories, paths);
```

- [ ] **Step 8: Run backend service tests**

Run:

```powershell
npm run test -- tests/main/services/setup-service.test.ts tests/main/services/backend-services.test.ts
```

Expected: PASS.

- [ ] **Step 9: Commit backend setup service**

Run:

```powershell
git add src/main/services src/main/backend.ts tests/main/services
git commit -m "feat: add first launch setup service"
```

Expected: commit succeeds.

## Task 4: IPC Registration And Preload Setup API

**Files:**

- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Modify: `src/preload/index.ts`
- Modify: `tests/main/ipc/register-ipc-handlers.test.ts`
- Modify: `tests/preload/domain-api.test.ts`

- [ ] **Step 1: Update IPC handler tests**

Modify `tests/main/ipc/register-ipc-handlers.test.ts`:

```ts
expect(mock.ipcMain.handle).toHaveBeenCalledWith('setup:getStatus', expect.any(Function));
expect(mock.ipcMain.handle).toHaveBeenCalledWith('setup:complete', expect.any(Function));
```

Add this test:

```ts
it('validates setup completion before calling the setup service', async () => {
  const mock = createIpcMainMock();
  const services = createServicesMock();
  registerIpcHandlers(mock.ipcMain, services);

  const handler = mock.handlers.get('setup:complete');
  const envelope = await handler?.(
    {},
    {
      dataDirectoryConfirmed: false,
      locale: 'ru',
      providerMode: 'skip',
    },
  );

  expect(envelope).toEqual({
    ok: false,
    error: expect.objectContaining({
      code: 'validation',
      fieldErrors: expect.arrayContaining([
        expect.objectContaining({ path: 'dataDirectoryConfirmed' }),
      ]),
    }),
  });
  expect(services.setup.complete).not.toHaveBeenCalled();
});
```

Extend `createServicesMock()`:

```ts
setup: {
  complete: vi.fn(),
  getStatus: vi.fn().mockResolvedValue({
    configured: false,
    locale: 'ru',
    dataDirectory: 'F:\\mock\\data',
    databasePath: 'F:\\mock\\data\\infinity.sqlite',
    providers: { configured: false, count: 0, enabledCount: 0 },
    models: { chatConfigured: false, chatCount: 0 },
    embeddings: { configured: false, count: 0 },
    vision: { available: false, count: 0 },
  }),
},
```

Also extend the mocked `health.get()` data with `enabledCount`, `models`, `embeddings` and `vision`.

- [ ] **Step 2: Update preload domain API test**

Modify `tests/preload/domain-api.test.ts`:

```ts
await bridge.setup.getStatus();
await bridge.setup.complete({
  dataDirectoryConfirmed: true,
  locale: 'ru',
  providerMode: 'skip',
});

expect(electronMock.invoke).toHaveBeenNthCalledWith(1, 'setup:getStatus', undefined);
expect(electronMock.invoke).toHaveBeenNthCalledWith(2, 'setup:complete', {
  dataDirectoryConfirmed: true,
  locale: 'ru',
  providerMode: 'skip',
});
```

- [ ] **Step 3: Run IPC/preload tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/ipc/register-ipc-handlers.test.ts tests/preload/domain-api.test.ts
```

Expected: FAIL because setup handlers and preload methods do not exist.

- [ ] **Step 4: Register setup IPC handlers**

Modify `src/main/ipc/register-ipc-handlers.ts` inside `createHandlers()`:

```ts
'setup:getStatus': async (payload) => {
  ipcContracts['setup:getStatus'].input.parse(payload);
  return ok(await services.setup.getStatus());
},
'setup:complete': async (payload) =>
  ok(await services.setup.complete(ipcContracts['setup:complete'].input.parse(payload))),
```

- [ ] **Step 5: Expose setup bridge from preload**

Modify `src/preload/index.ts`:

```ts
setup: {
  getStatus: () => invokeDomain('setup:getStatus'),
  complete: (input) => invokeDomain('setup:complete', input),
},
```

Place it next to `windowControls` and before `appSettings` in the bridge object.

- [ ] **Step 6: Run IPC/preload tests**

Run:

```powershell
npm run test -- tests/main/ipc/register-ipc-handlers.test.ts tests/preload/domain-api.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit IPC setup bridge**

Run:

```powershell
git add src/main/ipc/register-ipc-handlers.ts src/preload/index.ts tests/main/ipc/register-ipc-handlers.test.ts tests/preload/domain-api.test.ts
git commit -m "feat: expose setup ipc bridge"
```

Expected: commit succeeds.

## Task 5: Startup Gate And Route Flow

**Files:**

- Create: `src/app/bootstrap/StartupGate.tsx`
- Create: `src/app/bootstrap/StartupGate.module.css`
- Modify: `src/app/routing/routes.tsx`
- Test: `tests/app/startup-gate.test.tsx`
- Modify: `tests/app/routing.test.tsx`

- [ ] **Step 1: Write startup gate tests**

Create `tests/app/startup-gate.test.tsx`:

```tsx
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createAppRouter } from '@app/routing/router';
import type { ElectronBridge } from '@shared/lib/electron-api';

beforeAll(() => {
  Object.defineProperty(window, 'scrollTo', {
    configurable: true,
    value: vi.fn(),
  });
});

function mockBridge(configured: boolean): void {
  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      setup: {
        getStatus: vi.fn().mockResolvedValue({
          configured,
          locale: 'ru',
          dataDirectory: 'F:\\mock-user-data\\data',
          databasePath: 'F:\\mock-user-data\\data\\infinity.sqlite',
          providers: { configured: false, count: 0, enabledCount: 0 },
          models: { chatConfigured: false, chatCount: 0 },
          embeddings: { configured: false, count: 0 },
          vision: { available: false, count: 0 },
        }),
        complete: vi.fn(),
      },
      health: {
        get: vi.fn().mockResolvedValue({
          overall: 'warning',
          database: { status: 'ok', path: 'F:\\mock-user-data\\data\\infinity.sqlite' },
          providers: { configured: false, count: 0, enabledCount: 0 },
          models: { chatConfigured: false, chatCount: 0 },
          embeddings: { configured: false, count: 0 },
          vision: { available: false, count: 0 },
          backgroundJobs: { active: 0 },
        }),
      },
      jobs: {
        listActive: vi.fn().mockResolvedValue([]),
      },
      windowControls: {
        close: vi.fn(),
        getState: vi.fn().mockResolvedValue({ isMaximized: false }),
        minimize: vi.fn(),
        toggleMaximize: vi.fn(),
      },
    } satisfies Partial<ElectronBridge>,
  });
}

function renderRoute(path: string) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));

  render(<RouterProvider router={router} />);

  return router;
}

describe('StartupGate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('redirects the first app launch to setup', async () => {
    mockBridge(false);
    const router = renderRoute('/');

    expect(await screen.findByRole('heading', { name: 'Первичная настройка' })).toBeInTheDocument();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/setup');
    });
  });

  it('sends a configured root launch through health', async () => {
    mockBridge(true);
    const router = renderRoute('/');

    expect(
      await screen.findByRole('heading', { name: 'Состояние приложения' }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/health');
    });
  });

  it('allows configured users to open projects directly', async () => {
    mockBridge(true);
    const router = renderRoute('/projects');

    expect(await screen.findByRole('heading', { name: 'Проекты' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/projects');
  });
});
```

- [ ] **Step 2: Update routing tests with a bridge mock**

Modify `tests/app/routing.test.tsx` `beforeAll`/`beforeEach` to define `window.infinity.setup.getStatus`, `health.get`, `jobs.listActive`, and `windowControls.getState`. Use configured `true` so existing route tests can open normal routes.

Minimum mock:

```ts
Object.defineProperty(window, 'infinity', {
  configurable: true,
  value: {
    setup: {
      getStatus: vi.fn().mockResolvedValue({
        configured: true,
        locale: 'ru',
        dataDirectory: 'F:\\mock-user-data\\data',
        databasePath: 'F:\\mock-user-data\\data\\infinity.sqlite',
        providers: { configured: false, count: 0, enabledCount: 0 },
        models: { chatConfigured: false, chatCount: 0 },
        embeddings: { configured: false, count: 0 },
        vision: { available: false, count: 0 },
      }),
      complete: vi.fn(),
    },
    health: {
      get: vi.fn().mockResolvedValue({
        overall: 'warning',
        database: { status: 'ok', path: 'F:\\mock-user-data\\data\\infinity.sqlite' },
        providers: { configured: false, count: 0, enabledCount: 0 },
        models: { chatConfigured: false, chatCount: 0 },
        embeddings: { configured: false, count: 0 },
        vision: { available: false, count: 0 },
        backgroundJobs: { active: 0 },
      }),
    },
    jobs: {
      listActive: vi.fn().mockResolvedValue([]),
    },
    windowControls: {
      close: vi.fn(),
      getState: vi.fn().mockResolvedValue({ isMaximized: false }),
      minimize: vi.fn(),
      toggleMaximize: vi.fn().mockResolvedValue({ isMaximized: false }),
    },
  },
});
```

- [ ] **Step 3: Run startup/routing tests to verify they fail**

Run:

```powershell
npm run test -- tests/app/startup-gate.test.tsx tests/app/routing.test.tsx
```

Expected: FAIL because `StartupGate` does not exist.

- [ ] **Step 4: Implement StartupGate**

Create `src/app/bootstrap/StartupGate.tsx`:

```tsx
import type { JSX, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { routePaths } from '@app/routing/routePaths';
import { StatusChip } from '@shared/ui';
import styles from './StartupGate.module.css';

type StartupGateState =
  | { readonly status: 'checking' }
  | { readonly status: 'ready' }
  | { readonly status: 'error'; readonly message: string };

export type StartupGateProps = {
  readonly children: ReactNode;
};

export function StartupGate({ children }: StartupGateProps): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [state, setState] = useState<StartupGateState>({ status: 'checking' });

  useEffect(() => {
    let isMounted = true;

    async function checkStartup(): Promise<void> {
      try {
        const setupStatus = await window.infinity.setup.getStatus();

        if (!isMounted) {
          return;
        }

        if (!setupStatus.configured && pathname !== routePaths.setup) {
          await navigate({ to: routePaths.setup });
        } else if (
          setupStatus.configured &&
          (pathname === routePaths.home || pathname === routePaths.setup)
        ) {
          await navigate({ to: routePaths.health });
        }

        if (isMounted) {
          setState({ status: 'ready' });
        }
      } catch {
        if (isMounted) {
          setState({
            status: 'error',
            message: t('startup.error'),
          });
        }
      }
    }

    setState({ status: 'checking' });
    void checkStartup();

    return () => {
      isMounted = false;
    };
  }, [navigate, pathname, t]);

  if (state.status === 'checking') {
    return (
      <div className={styles.state}>
        <StatusChip dotLabel={t('startup.checking')} tone="info">
          {t('startup.checking')}
        </StatusChip>
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className={styles.state}>
        <StatusChip dotLabel={state.message} tone="warning">
          {state.message}
        </StatusChip>
      </div>
    );
  }

  return <>{children}</>;
}
```

Create `src/app/bootstrap/StartupGate.module.css`:

```css
.state {
  display: grid;
  min-height: 100%;
  place-items: center;
  padding: 32px;
}
```

- [ ] **Step 5: Wire StartupGate and route wrappers**

Modify `src/app/routing/routes.tsx`:

```tsx
import { useCallback } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { StartupGate } from '@app/bootstrap/StartupGate';
import { routePaths } from './routePaths';
```

Change route components:

```tsx
const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/setup',
  component: SetupRouteScreen,
});

const healthRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/health',
  component: HealthRouteScreen,
});
```

Change `RootLayout()`:

```tsx
function RootLayout(): JSX.Element {
  return (
    <StartupGate>
      <AppShell>
        <Outlet />
      </AppShell>
    </StartupGate>
  );
}
```

Add setup and health route wrappers:

```tsx
function SetupRouteScreen(): JSX.Element {
  const navigate = useNavigate();
  const handleCompleted = useCallback(() => {
    void navigate({ to: routePaths.projects });
  }, [navigate]);

  return <SetupScreen onCompleted={handleCompleted} />;
}

function HealthRouteScreen(): JSX.Element {
  const navigate = useNavigate();
  const handleReady = useCallback(() => {
    const timeoutId = window.setTimeout(() => {
      void navigate({ to: routePaths.projects });
    }, 900);

    return () => window.clearTimeout(timeoutId);
  }, [navigate]);

  return <HealthScreen onReady={handleReady} />;
}
```

- [ ] **Step 6: Run startup/routing tests**

Run:

```powershell
npm run test -- tests/app/startup-gate.test.tsx tests/app/routing.test.tsx
```

Expected: PASS.

- [ ] **Step 7: Commit startup flow**

Run:

```powershell
git add src/app/bootstrap src/app/routing/routes.tsx tests/app/startup-gate.test.tsx tests/app/routing.test.tsx
git commit -m "feat: route first launch startup flow"
```

Expected: commit succeeds.

## Task 6: Setup Wizard UI

**Files:**

- Modify: `src/features/setup/SetupScreen.tsx`
- Modify: `src/features/setup/SetupScreen.module.css`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/setup-screen.test.tsx`

- [ ] **Step 1: Write setup wizard tests**

Create `tests/app/setup-screen.test.tsx`:

```tsx
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import type { ElectronBridge } from '@shared/lib/electron-api';
import { SetupScreen } from '@features/setup/SetupScreen';

const status = {
  configured: false,
  locale: 'ru',
  dataDirectory: 'F:\\mock-user-data\\data',
  databasePath: 'F:\\mock-user-data\\data\\infinity.sqlite',
  providers: { configured: false, count: 0, enabledCount: 0 },
  models: { chatConfigured: false, chatCount: 0 },
  embeddings: { configured: false, count: 0 },
  vision: { available: false, count: 0 },
} as const;

describe('SetupScreen', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        setup: {
          getStatus: vi.fn().mockResolvedValue(status),
          complete: vi.fn().mockResolvedValue({
            ...status,
            configured: true,
          }),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  it('walks through first launch setup and completes without a provider', async () => {
    const onCompleted = vi.fn();
    render(<SetupScreen onCompleted={onCompleted} />);

    expect(await screen.findByRole('heading', { name: 'Первичная настройка' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Начать настройку' }));
    expect(screen.getByText('Русский')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    expect(screen.getByText('F:\\mock-user-data\\data')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить директорию' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Настроить позже' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Завершить' }));

    await waitFor(() => {
      expect(window.infinity.setup.complete).toHaveBeenCalledWith({
        dataDirectoryConfirmed: true,
        locale: 'ru',
        providerMode: 'skip',
      });
      expect(onCompleted).toHaveBeenCalledTimes(1);
    });
  });

  it('can choose the mock provider setup path', async () => {
    render(<SetupScreen />);

    fireEvent.click(await screen.findByRole('button', { name: 'Начать настройку' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить директорию' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Mock-провайдер' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Завершить' }));

    await waitFor(() => {
      expect(window.infinity.setup.complete).toHaveBeenCalledWith({
        dataDirectoryConfirmed: true,
        locale: 'ru',
        providerMode: 'mock',
      });
    });
  });
});
```

- [ ] **Step 2: Run setup screen test to verify it fails**

Run:

```powershell
npm run test -- tests/app/setup-screen.test.tsx
```

Expected: FAIL because the setup screen is still a placeholder.

- [ ] **Step 3: Add setup and startup i18n copy**

Modify `src/shared/i18n/resources.ts`:

```ts
startup: {
  checking: 'Проверяем первый запуск...',
  error: 'Не удалось проверить состояние приложения.',
},
```

Replace `routes.setup` with:

```ts
setup: {
  title: 'Первичная настройка',
  description: 'Короткий мастер подготовит локальные данные, язык и базовый режим провайдера.',
  primaryAction: 'Начать настройку',
  back: 'Назад',
  next: 'Продолжить',
  finish: 'Завершить',
  loading: 'Загружаем локальное состояние...',
  loadError: 'Не удалось загрузить состояние настройки.',
  completeError: 'Не удалось завершить настройку.',
  steps: {
    welcome: 'Старт',
    locale: 'Язык',
    data: 'Данные',
    provider: 'Провайдер',
    confirm: 'Готово',
  },
  welcomeTitle: 'Infinity Chat готовится к первому запуску',
  welcomeDescription: 'Настройка займет меньше минуты и не отправит данные наружу.',
  localeTitle: 'Язык интерфейса',
  localeDescription: 'В v1 поставляется русская локаль. Архитектура уже готова к новым локалям позже.',
  localeValue: 'Русский',
  dataTitle: 'Локальная директория данных',
  dataDescription: 'На этом этапе используется безопасная директория приложения. Выбор другой директории появится после bootstrap storage решения.',
  confirmDataDirectory: 'Подтвердить директорию',
  customDataLater: 'Другую директорию можно будет выбрать позже',
  providerTitle: 'Базовый провайдер',
  providerDescription: 'Можно начать без провайдера и настроить его позже. Mock-провайдер нужен для локальной разработки и будущих smoke-сценариев.',
  providerSkip: 'Настроить позже',
  providerMock: 'Mock-провайдер',
  confirmTitle: 'Проверим выбранное',
  confirmDescription: 'После завершения откроется экран проектов. Health check покажет, если провайдер еще не настроен.',
  summaryLocale: 'Язык: Русский',
  summaryProviderSkip: 'Провайдер: настроить позже',
  summaryProviderMock: 'Провайдер: Mock Provider',
},
```

- [ ] **Step 4: Implement setup wizard component**

Modify `src/features/setup/SetupScreen.tsx`:

```tsx
import type { JSX } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Check, Database, Languages, PlugZap, Rocket } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { IpcResponse, UserFacingError } from '@shared/ipc';
import { Button, SegmentedControl, StatusChip } from '@shared/ui';
import styles from './SetupScreen.module.css';

type SetupStep = 'welcome' | 'locale' | 'data' | 'provider' | 'confirm';
type ProviderMode = 'skip' | 'mock';

const steps: readonly SetupStep[] = ['welcome', 'locale', 'data', 'provider', 'confirm'];

type SetupScreenState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly setup: IpcResponse<'setup:getStatus'> }
  | { readonly status: 'error'; readonly message: string };

export type SetupScreenProps = {
  readonly onCompleted?: () => void;
};

export function SetupScreen({ onCompleted }: SetupScreenProps): JSX.Element {
  const { t } = useTranslation();
  const [state, setState] = useState<SetupScreenState>({ status: 'loading' });
  const [stepIndex, setStepIndex] = useState(0);
  const [providerMode, setProviderMode] = useState<ProviderMode>('skip');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const step = steps[stepIndex] ?? 'welcome';

  useEffect(() => {
    let isMounted = true;

    async function loadSetup(): Promise<void> {
      try {
        const setup = await window.infinity.setup.getStatus();

        if (isMounted) {
          setState({ status: 'ready', setup });
        }
      } catch {
        if (isMounted) {
          setState({ status: 'error', message: t('routes.setup.loadError') });
        }
      }
    }

    void loadSetup();

    return () => {
      isMounted = false;
    };
  }, [t]);

  const providerSegments = useMemo(
    () => [
      { id: 'skip', label: t('routes.setup.providerSkip') },
      { id: 'mock', label: t('routes.setup.providerMock') },
    ],
    [t],
  );

  function goNext(): void {
    setSubmitError(null);
    setStepIndex((current) => Math.min(current + 1, steps.length - 1));
  }

  function goBack(): void {
    setSubmitError(null);
    setStepIndex((current) => Math.max(current - 1, 0));
  }

  async function handleComplete(): Promise<void> {
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      await window.infinity.setup.complete({
        dataDirectoryConfirmed: true,
        locale: 'ru',
        providerMode,
      });
      onCompleted?.();
    } catch (error) {
      setSubmitError(toUserFacingMessage(error, t('routes.setup.completeError')));
    } finally {
      setIsSubmitting(false);
    }
  }

  if (state.status === 'loading') {
    return <SetupState label={t('routes.setup.loading')} tone="info" />;
  }

  if (state.status === 'error') {
    return <SetupState label={state.message} tone="warning" />;
  }

  return (
    <div className={styles.screen}>
      <section className={styles.content} aria-labelledby="setup-title">
        <StepIcon step={step} />
        <div className={styles.stepper} aria-label={t('routes.setup.title')}>
          {steps.map((item, index) => (
            <span className={index === stepIndex ? styles.activeStep : undefined} key={item}>
              {t(`routes.setup.steps.${item}`)}
            </span>
          ))}
        </div>
        <SetupStepContent
          dataDirectory={state.setup.dataDirectory}
          providerMode={providerMode}
          providerSegments={providerSegments}
          step={step}
          onProviderModeChange={(id) => setProviderMode(id as ProviderMode)}
        />
        {submitError ? (
          <StatusChip dotLabel={submitError} tone="warning">
            {submitError}
          </StatusChip>
        ) : null}
        <div className={styles.actions}>
          {stepIndex > 0 ? (
            <Button onClick={goBack} variant="ghost">
              {t('routes.setup.back')}
            </Button>
          ) : null}
          {step === 'welcome' ? (
            <Button onClick={goNext} variant="primary">
              {t('routes.setup.primaryAction')}
            </Button>
          ) : null}
          {step === 'locale' ? (
            <Button onClick={goNext} variant="primary">
              {t('routes.setup.next')}
            </Button>
          ) : null}
          {step === 'data' ? (
            <Button onClick={goNext} variant="primary">
              {t('routes.setup.confirmDataDirectory')}
            </Button>
          ) : null}
          {step === 'provider' ? (
            <Button onClick={goNext} variant="primary">
              {t('routes.setup.next')}
            </Button>
          ) : null}
          {step === 'confirm' ? (
            <Button disabled={isSubmitting} onClick={() => void handleComplete()} variant="primary">
              {t('routes.setup.finish')}
            </Button>
          ) : null}
        </div>
      </section>
    </div>
  );
}
```

Add helper components in the same file:

```tsx
type SetupStateProps = {
  readonly label: string;
  readonly tone: 'info' | 'warning';
};

function SetupState({ label, tone }: SetupStateProps): JSX.Element {
  return (
    <div className={styles.screen}>
      <StatusChip dotLabel={label} tone={tone}>
        {label}
      </StatusChip>
    </div>
  );
}

type SetupStepContentProps = {
  readonly dataDirectory: string;
  readonly providerMode: ProviderMode;
  readonly providerSegments: readonly { readonly id: string; readonly label: string }[];
  readonly step: SetupStep;
  readonly onProviderModeChange: (id: string) => void;
};

function SetupStepContent({
  dataDirectory,
  providerMode,
  providerSegments,
  step,
  onProviderModeChange,
}: SetupStepContentProps): JSX.Element {
  const { t } = useTranslation();

  if (step === 'locale') {
    return (
      <>
        <h1 id="setup-title">{t('routes.setup.localeTitle')}</h1>
        <p>{t('routes.setup.localeDescription')}</p>
        <StatusChip dotLabel={t('routes.setup.localeValue')} tone="success">
          {t('routes.setup.localeValue')}
        </StatusChip>
      </>
    );
  }

  if (step === 'data') {
    return (
      <>
        <h1 id="setup-title">{t('routes.setup.dataTitle')}</h1>
        <p>{t('routes.setup.dataDescription')}</p>
        <code className={styles.path}>{dataDirectory}</code>
        <span className={styles.muted}>{t('routes.setup.customDataLater')}</span>
      </>
    );
  }

  if (step === 'provider') {
    return (
      <>
        <h1 id="setup-title">{t('routes.setup.providerTitle')}</h1>
        <p>{t('routes.setup.providerDescription')}</p>
        <SegmentedControl
          ariaLabel={t('routes.setup.providerTitle')}
          onSelect={onProviderModeChange}
          selectedId={providerMode}
          segments={providerSegments}
        />
      </>
    );
  }

  if (step === 'confirm') {
    return (
      <>
        <h1 id="setup-title">{t('routes.setup.confirmTitle')}</h1>
        <p>{t('routes.setup.confirmDescription')}</p>
        <div className={styles.summary}>
          <span>{t('routes.setup.summaryLocale')}</span>
          <span>
            {providerMode === 'mock'
              ? t('routes.setup.summaryProviderMock')
              : t('routes.setup.summaryProviderSkip')}
          </span>
        </div>
      </>
    );
  }

  return (
    <>
      <h1 id="setup-title">{t('routes.setup.title')}</h1>
      <p>{t('routes.setup.description')}</p>
    </>
  );
}

function StepIcon({ step }: { readonly step: SetupStep }): JSX.Element {
  const props = { 'aria-hidden': true, size: 30 };

  if (step === 'locale') {
    return <Languages {...props} />;
  }

  if (step === 'data') {
    return <Database {...props} />;
  }

  if (step === 'provider') {
    return <PlugZap {...props} />;
  }

  if (step === 'confirm') {
    return <Check {...props} />;
  }

  return <Rocket {...props} />;
}

function toUserFacingMessage(error: unknown, fallback: string): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'userFacing' in error &&
    typeof error.userFacing === 'object' &&
    error.userFacing !== null &&
    'message' in error.userFacing &&
    typeof error.userFacing.message === 'string'
  ) {
    return error.userFacing.message;
  }

  return fallback;
}
```

- [ ] **Step 5: Update setup CSS**

Modify `src/features/setup/SetupScreen.module.css`:

```css
.screen {
  display: grid;
  min-height: 100%;
  place-items: center;
  padding: 32px;
}

.content {
  display: grid;
  justify-items: center;
  width: min(620px, 100%);
  gap: 18px;
  text-align: center;
}

.content svg {
  color: var(--color-accent);
}

.content h1 {
  margin: 0;
  font-size: 30px;
  font-weight: 600;
  letter-spacing: 0;
}

.content p {
  margin: 0;
  color: var(--color-text-muted);
  line-height: 1.65;
}

.stepper {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  color: var(--color-text-muted);
  font-size: 12px;
}

.stepper span {
  border: 1px solid var(--color-border);
  border-radius: 999px;
  padding: 4px 9px;
}

.activeStep {
  border-color: var(--color-accent) !important;
  color: var(--color-text);
}

.path {
  max-width: 100%;
  overflow-wrap: anywhere;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 10px 12px;
  background: var(--color-surface);
  color: var(--color-text);
}

.muted {
  color: var(--color-text-muted);
  font-size: 13px;
}

.summary {
  display: grid;
  width: min(420px, 100%);
  gap: 8px;
  color: var(--color-text-muted);
  text-align: left;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}
```

- [ ] **Step 6: Run setup screen tests**

Run:

```powershell
npm run test -- tests/app/setup-screen.test.tsx
```

Expected: PASS.

- [ ] **Step 7: Commit setup wizard UI**

Run:

```powershell
git add src/features/setup src/shared/i18n/resources.ts tests/app/setup-screen.test.tsx
git commit -m "feat: add first launch setup wizard"
```

Expected: commit succeeds.

## Task 7: Full Health Screen And Quiet Top-Bar Status

**Files:**

- Modify: `src/features/health/HealthScreen.tsx`
- Modify: `src/features/health/HealthScreen.module.css`
- Modify: `src/app/shell/TitleBar.tsx`
- Modify: `src/shared/i18n/resources.ts`
- Modify: `tests/app/health-screen-backend.test.tsx`
- Modify: `tests/app/shell.test.tsx`

- [ ] **Step 1: Update health screen tests**

Modify `tests/app/health-screen-backend.test.tsx` health mock:

```ts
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
      enabledCount: 0,
    },
    models: {
      chatConfigured: false,
      chatCount: 0,
    },
    embeddings: {
      configured: false,
      count: 0,
    },
    vision: {
      available: false,
      count: 0,
    },
    backgroundJobs: {
      active: 1,
    },
  }),
},
```

Add assertions:

```ts
expect(screen.getByText('Модель чата не выбрана')).toBeInTheDocument();
expect(screen.getByText('Embeddings runtime не настроен')).toBeInTheDocument();
expect(screen.getByText('Vision недоступен')).toBeInTheDocument();
```

Add callback test:

```ts
it('calls onReady after backend health loads', async () => {
  const onReady = vi.fn();

  render(<HealthScreen onReady={onReady} />);

  await waitFor(() => {
    expect(onReady).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Update shell test bridge mock**

Modify `tests/app/shell.test.tsx` window bridge mock to include:

```ts
setup: {
  getStatus: vi.fn().mockResolvedValue({
    configured: true,
    locale: 'ru',
    dataDirectory: 'F:\\mock-user-data\\data',
    databasePath: 'F:\\mock-user-data\\data\\infinity.sqlite',
    providers: { configured: false, count: 0, enabledCount: 0 },
    models: { chatConfigured: false, chatCount: 0 },
    embeddings: { configured: false, count: 0 },
    vision: { available: false, count: 0 },
  }),
  complete: vi.fn(),
},
health: {
  get: vi.fn().mockResolvedValue({
    overall: 'warning',
    database: { status: 'ok', path: 'F:\\mock-user-data\\data\\infinity.sqlite' },
    providers: { configured: false, count: 0, enabledCount: 0 },
    models: { chatConfigured: false, chatCount: 0 },
    embeddings: { configured: false, count: 0 },
    vision: { available: false, count: 0 },
    backgroundJobs: { active: 0 },
  }),
},
jobs: {
  listActive: vi.fn().mockResolvedValue([]),
},
```

Add assertion:

```ts
expect(await screen.findByLabelText('Требуется настройка провайдера')).toBeInTheDocument();
```

- [ ] **Step 3: Run health and shell tests to verify they fail**

Run:

```powershell
npm run test -- tests/app/health-screen-backend.test.tsx tests/app/shell.test.tsx
```

Expected: FAIL because health UI and title bar do not know extended health fields.

- [ ] **Step 4: Extend health i18n copy**

Modify `src/shared/i18n/resources.ts` under `routes.health`:

```ts
modelReady: 'Модель чата выбрана',
modelMissing: 'Модель чата не выбрана',
embeddingsReady: 'Embeddings runtime настроен',
embeddingsMissing: 'Embeddings runtime не настроен',
visionReady: 'Vision доступен',
visionMissing: 'Vision недоступен',
continueSoon: 'Открываем проекты...',
```

Modify `titleBar`:

```ts
healthy: 'Система активна',
needsProvider: 'Требуется настройка провайдера',
healthWarning: 'Есть замечания по состоянию',
healthError: 'Health check недоступен',
```

- [ ] **Step 5: Render extended health details and onReady callback**

Modify `src/features/health/HealthScreen.tsx` props and ready callback:

```tsx
export type HealthScreenProps = {
  readonly onReady?: () => void | (() => void);
};

export function HealthScreen({ onReady }: HealthScreenProps): JSX.Element {
  // existing state/effect

  useEffect(() => {
    if (state.status !== 'ready' || !onReady) {
      return undefined;
    }

    return onReady();
  }, [onReady, state]);

  // existing render
}
```

Extend `HealthDetails`:

```tsx
const chatReady = health.models.chatConfigured;
const embeddingsReady = health.embeddings.configured;
const visionReady = health.vision.available;
```

Add chips after provider status:

```tsx
<StatusChip
  dotLabel={chatReady ? t('routes.health.modelReady') : t('routes.health.modelMissing')}
  tone={chatReady ? 'success' : 'warning'}
>
  {chatReady ? t('routes.health.modelReady') : t('routes.health.modelMissing')}
</StatusChip>
<StatusChip
  dotLabel={
    embeddingsReady ? t('routes.health.embeddingsReady') : t('routes.health.embeddingsMissing')
  }
  tone={embeddingsReady ? 'success' : 'warning'}
>
  {embeddingsReady ? t('routes.health.embeddingsReady') : t('routes.health.embeddingsMissing')}
</StatusChip>
<StatusChip
  dotLabel={visionReady ? t('routes.health.visionReady') : t('routes.health.visionMissing')}
  tone={visionReady ? 'success' : 'warning'}
>
  {visionReady ? t('routes.health.visionReady') : t('routes.health.visionMissing')}
</StatusChip>
```

- [ ] **Step 6: Update top-bar health dot**

Modify `src/app/shell/TitleBar.tsx`:

```tsx
type TopBarHealthState =
  | {
      readonly status: 'ready';
      readonly tone: 'success' | 'warning' | 'danger';
      readonly label: string;
    }
  | { readonly status: 'loading'; readonly tone: 'info'; readonly label: string };
```

Inside `TitleBar`:

```tsx
const [healthState, setHealthState] = useState<TopBarHealthState>({
  label: t('titleBar.healthy'),
  status: 'loading',
  tone: 'info',
});

useEffect(() => {
  let isMounted = true;

  window.infinity?.health
    .get()
    .then((health) => {
      if (!isMounted) {
        return;
      }

      if (health.database.status === 'error') {
        setHealthState({
          label: t('titleBar.healthError'),
          status: 'ready',
          tone: 'danger',
        });
      } else if (!health.providers.configured) {
        setHealthState({
          label: t('titleBar.needsProvider'),
          status: 'ready',
          tone: 'warning',
        });
      } else if (health.overall === 'warning') {
        setHealthState({
          label: t('titleBar.healthWarning'),
          status: 'ready',
          tone: 'warning',
        });
      } else {
        setHealthState({
          label: t('titleBar.healthy'),
          status: 'ready',
          tone: 'success',
        });
      }
    })
    .catch(() => {
      if (isMounted) {
        setHealthState({
          label: t('titleBar.healthError'),
          status: 'ready',
          tone: 'danger',
        });
      }
    });

  return () => {
    isMounted = false;
  };
}, [t]);
```

Replace the static status dot:

```tsx
<StatusDot label={healthState.label} tone={healthState.tone} />
```

- [ ] **Step 7: Run health and shell tests**

Run:

```powershell
npm run test -- tests/app/health-screen-backend.test.tsx tests/app/shell.test.tsx
```

Expected: PASS.

- [ ] **Step 8: Commit health UI**

Run:

```powershell
git add src/features/health src/app/shell/TitleBar.tsx src/shared/i18n/resources.ts tests/app/health-screen-backend.test.tsx tests/app/shell.test.tsx
git commit -m "feat: show first launch health status"
```

Expected: commit succeeds.

## Task 8: Verification, Boundary Scans And Plan Link

**Files:**

- Modify: `00plans/v1-rough-implementation-plan.md`
- Verify: `src/main`
- Verify: `src/preload`
- Verify: `src/shared`
- Verify: `src/app`
- Verify: `src/features`
- Verify: `tests`

- [ ] **Step 1: Link the detailed Stage 4 plan**

In `00plans/v1-rough-implementation-plan.md`, under `## Stage 4: First launch setup и health check`, add:

```markdown
**Детальный implementation plan:** `00plans/v1-stage-4-first-launch-setup-health-check-plan.md`.
```

Expected: Stage 4 matches Stage 0-3 documentation style.

- [ ] **Step 2: Run targeted Stage 4 tests**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/main/services/setup-service.test.ts tests/main/services/backend-services.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/preload/domain-api.test.ts tests/app/startup-gate.test.tsx tests/app/setup-screen.test.tsx tests/app/health-screen-backend.test.tsx tests/app/routing.test.tsx tests/app/shell.test.tsx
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
  if ($content -match "configured|SetupStatus|HealthStatus|ProviderDto|providerId|BackgroundJobDto|projects:|providers:|health:") {
    $file.FullName
  }
}
```

Expected: no output except reviewed false positives in tests or type-only docs. Setup wizard state must remain local React state, not Zustand.

- [ ] **Step 9: Scan setup channels across contracts, main and preload**

Run:

```powershell
$contracts = Get-Content -Raw -Encoding UTF8 src\shared\ipc\contracts.ts
$handlers = Get-Content -Raw -Encoding UTF8 src\main\ipc\register-ipc-handlers.ts
$preload = Get-Content -Raw -Encoding UTF8 src\preload\index.ts
foreach ($channel in @('setup:getStatus', 'setup:complete')) {
  if ($contracts -notmatch [regex]::Escape("'$channel'")) { throw "Contract missing $channel" }
  if ($handlers -notmatch [regex]::Escape("'$channel'")) { throw "Handler missing $channel" }
  if ($preload -notmatch [regex]::Escape("'$channel'")) { throw "Preload missing $channel" }
}
```

Expected: command exits with code `0`.

- [ ] **Step 10: Scan custom data directory boundary**

Run:

```powershell
$setupFiles = Get-ChildItem -Path src\features\setup,src\main\services -Recurse -File -Include *.ts,*.tsx
foreach ($file in $setupFiles) {
  $content = Get-Content -Raw -Encoding UTF8 $file.FullName
  if ($content -match "showOpenDialog|select-folder|customDataRoot|custom data root") {
    $file.FullName
  }
}
```

Expected: no output. Stage 4 confirms the default data directory only.

- [ ] **Step 11: Commit plan link and verification fixes**

Run:

```powershell
git status --short
git add 00plans/v1-rough-implementation-plan.md src tests
git commit -m "docs: link stage 4 implementation plan"
```

Expected: commit succeeds if the rough-plan link or verification fixes changed files. If there are no changes after previous commits, `git status --short` is clean.

## Acceptance Checklist

- [ ] `setup:getStatus` returns configured state, locale, data directory, database path and provider/model capability summary.
- [ ] `setup:complete` validates `locale: 'ru'`, `dataDirectoryConfirmed: true` and `providerMode`.
- [ ] Completing setup with `providerMode: 'skip'` sets `configured=true` and keeps provider health warning.
- [ ] Completing setup with `providerMode: 'mock'` creates one enabled mock provider and chat/embedding/vision mock models idempotently.
- [ ] First launch from `/` redirects to `/setup`.
- [ ] After setup completion, renderer opens `/projects`.
- [ ] Configured launch from `/` opens `/health`.
- [ ] Health route loads backend health and continues to `/projects`.
- [ ] Direct configured `/projects`, `/settings`, project and session routes are not blocked by setup.
- [ ] Setup wizard shows welcome, locale, default data directory confirmation, provider mode and final confirmation.
- [ ] Setup wizard does not expose custom data directory selection yet.
- [ ] Health screen shows database, providers, chat models, embeddings, vision and background jobs.
- [ ] If provider is not configured, UI shows calm warning copy.
- [ ] Title bar health dot is no longer always green; it reflects backend health/provider state.
- [ ] No canonical domain state is stored in Zustand.
- [ ] Renderer does not import Electron, Node.js, Kysely, SQLite, filesystem, `@main`, or `ipcRenderer`.
- [ ] `npm run typecheck` passes.
- [ ] `npm run lint` passes.
- [ ] `npm run test` passes.
- [ ] `npm run build` passes.

## Risks And Mitigations

- Risk: setup becomes an advanced provider configurator too early.
  Mitigation: only `skip` and `mock` modes exist in Stage 4; external providers stay for Stage 6/settings.

- Risk: rough Stage 4 mentions data directory choice, but Stage 2 fixed storage to Electron `userData`.
  Mitigation: wizard confirms the default path and explains custom directory later; no OS folder picker is added.

- Risk: startup routing fights deep links.
  Mitigation: `StartupGate` redirects only unconfigured users away from non-setup routes, and redirects configured users only from `/` or `/setup`.

- Risk: health DTO drifts from provider rows.
  Mitigation: `provider-capabilities.ts` centralizes provider/model summary and is reused by setup and health services.

- Risk: title bar health call causes noisy failures in tests or early boot.
  Mitigation: catch failures and show a quiet danger dot label instead of throwing.

- Risk: setup completion creates duplicate mock providers.
  Mitigation: setup service reuses an enabled `mock` provider named `Mock Provider` and creates only missing mock models.

## Self-Review

- Spec coverage: this plan covers configured/not configured detection, setup wizard, locale confirmation, default data directory confirmation, basic provider setup, health screen categories, quiet status presentation and startup route flow.
- Current-state fit: Stage 4 extends existing Stage 3 IPC/services and current setup/health placeholders instead of replacing architecture.
- Scope check: this plan does not implement real provider adapters, external API keys, custom data root, TanStack Query, React Hook Form, project creation, chat runtime, file ingestion, RAG, memory review or Playwright.
- Placeholder scan: the plan names concrete files, channels, schemas, tests, commands, expected outputs, copy and verification scans.
- Type consistency: setup channel names, bridge methods, service methods and tests use `setup:getStatus`, `setup:complete`, `providerMode`, `dataDirectoryConfirmed`, and the same health capability fields throughout.

## Execution Handoff

Plan complete and saved to `00plans/v1-stage-4-first-launch-setup-health-check-plan.md`.

Two execution options:

1. Subagent-Driven - dispatch a fresh subagent per task, review between tasks, fast iteration.
2. Inline Execution - execute tasks in this session using batch checkpoints.
