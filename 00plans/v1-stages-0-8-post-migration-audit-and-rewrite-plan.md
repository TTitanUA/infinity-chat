# Stages 0-8 Post-Migration Audit And Rewrite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** зафиксировать, что из этапов 0-8 успешно пережило Docker/Postgres/Qdrant/file-vault migration, и спланировать точечное переписывание устаревших SQLite-era документов, тестовых фикстур и оставшихся кодовых хвостов.

**Architecture:** текущий backend baseline - Electron main process как orchestration layer, Postgres как canonical database, Qdrant как rebuildable semantic index, custom file-vault для bytes и Postgres-backed durable jobs. Этот план не повторяет `00plans/v1-docker-postgres-qdrant-migration-plan.md`; он делает stage 0-8 снова достоверными как рабочий roadmap и закрывает найденные post-migration gaps.

**Tech Stack:** Electron, React, TypeScript, Vite/electron-vite, TanStack Router, TanStack Query, Zustand, Zod, i18next/react-i18next, Postgres, Kysely, Qdrant, file-vault, Docker Compose, Vitest, React Testing Library, npm.

---

## Audit Evidence

Audit date: 2026-05-19.

Commands run:

```powershell
npm run docker:dev:up
npm run docker:dev:ps
Invoke-RestMethod -Uri 'http://127.0.0.1:17003/health'
Invoke-RestMethod -Uri 'http://127.0.0.1:17002/healthz'
docker compose -f docker-compose.dev.yml exec -T postgres pg_isready -U infinity -d infinity_chat
$env:INFINITY_POSTGRES_PASSWORD='prod-postgres-secret'
$env:INFINITY_QDRANT_API_KEY='prod-qdrant-secret'
$env:INFINITY_FILE_VAULT_TOKEN='prod-file-vault-secret'
npm run docker:prod:config
npm run typecheck
npm run lint
npm run test
npm run build
```

Observed results:

- Docker dev stack starts; Postgres is healthy, Qdrant responds to `/healthz`, file-vault responds to `/health`.
- Docker prod compose validates when required secrets are present in the shell.
- `npm run typecheck` passes.
- `npm run lint` passes.
- `npm run test` passes: 58 test files, 319 tests.
- `npm run build` passes.
- Test run prints Node's experimental `node:sqlite` warning only because legacy SQLite import tests use `node:sqlite`; no `better-sqlite3` runtime dependency is present.

Worktree note:

- `00plans/v1-stage-9-files-rag-ingestion-pipeline-plan.md` was already deleted before this audit plan was written. This plan does not restore it.

## Stage Audit Matrix

| Stage   | Current status           | What migrated and works                                                                                                                             | What needs rewrite or cleanup                                                                                                    |
| ------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Stage 0 | Works                    | Electron/Vite/React foundation, scripts, typecheck, lint, test and build are green.                                                                 | `src/main/db/paths.ts` still models a SQLite database file path; this is now a legacy naming leak rather than the real DB path.  |
| Stage 1 | Works with doc drift     | Shell, title bar, routing, i18n, theme tokens and shared primitives are covered by app/shared/preload tests.                                        | Stage 1 detailed plan still contains a static `SQLite` health row in historical test text.                                       |
| Stage 2 | Migrated                 | Docker stack, Postgres migrations, Kysely Postgres connection, repositories, search indexes, job queue and legacy import path exist and pass tests. | `00plans/v1-stage-2-sqlite-kysely-migrations-plan.md` is historical and should be labelled as superseded at the top.             |
| Stage 3 | Migrated                 | Typed IPC contracts, preload bridge, IPC handlers, services, jobs/files/memory channels and Zod validation exist.                                   | Stage 3 detailed plan is SQLite-specific. Add explicit preload coverage for files and memory bridge calls.                       |
| Stage 4 | Migrated with health gap | Setup, startup gate, health UI, provider capability summary and local service config exist and pass tests.                                          | Health service currently validates Qdrant/file-vault config rather than probing live endpoints. Stage 4 plan is SQLite-specific. |
| Stage 5 | Migrated                 | Projects screen, filters, create Chat wizard, default session creation and Postgres project services are covered by tests.                          | Stage 5 plan and renderer fixture strings still mention SQLite database paths.                                                   |
| Stage 6 | Migrated                 | Mock provider, OpenAI-compatible adapter, streaming, model sync, redaction and external-provider acknowledgement are covered by tests.              | Stage 6 and 6.1 plans still describe SQLite persistence.                                                                         |
| Stage 7 | Migrated                 | Chat screen, composer, streaming UI, TanStack Query, Zustand UI-only draft store, recent window and context assembler pass tests.                   | Stage 7 plan still describes SQLite persistence; manual Electron smoke is not recorded after the backend cutover.                |
| Stage 8 | Migrated                 | Pagination, around-message loading, virtualized list, Postgres full-text search and search overlay pass tests.                                      | Stage 8 plan is built around SQLite FTS5 and should be rewritten or marked historical.                                           |

## File Structure

### Audit And Plan Files

- Modify: `00plans/v1-stage-1-ui-shell-theme-routing-plan.md` - add post-migration historical note and remove active SQLite health wording from current guidance.
- Modify: `00plans/v1-stage-2-sqlite-kysely-migrations-plan.md` - add superseded banner.
- Modify: `00plans/v1-stage-3-ipc-boundary-backend-services-plan.md` - add superseded banner and replacement scope.
- Modify: `00plans/v1-stage-4-first-launch-setup-health-check-plan.md` - add superseded banner and replacement scope.
- Modify: `00plans/v1-stage-5-projects-screen-create-project-wizard-plan.md` - add superseded banner and replacement scope.
- Modify: `00plans/v1-stage-6-provider-adapters-mocked-chat-runtime-plan.md` - add superseded banner and replacement scope.
- Modify: `00plans/v1-stage-6-1-openai-compatible-first-run-setup-plan.md` - add superseded banner and replacement scope.
- Modify: `00plans/v1-stage-7-chat-screen-composer-messages-plan.md` - add superseded banner and replacement scope.
- Modify: `00plans/v1-stage-8-big-histories-text-search-plan.md` - add superseded banner and replacement scope.
- Create: `00plans/v1-stage-3-8-postgres-rewrite-summary.md` - compact replacement summary for stages 3-8 after backend migration.

### Code And Test Files

- Modify: `src/main/db/paths.ts` - rename the active concept from SQLite database path to local app data paths while preserving a clearly named legacy import path helper.
- Modify: `tests/main/db/paths.test.ts` - update expectations from active `infinity.sqlite` path to local data directory behavior plus explicit legacy path helper tests.
- Modify: `src/main/backend.ts` - stop exposing active `paths.dbPath` as the mental model for runtime DB.
- Modify: `src/main/services/setup-service.ts` - make setup status receive the sanitized Postgres database label from backend options in all production paths.
- Modify: app tests that hardcode `infinity.sqlite` in setup status fixtures:
  - `tests/app/new-project-screen.test.tsx`;
  - `tests/app/projects-screen.test.tsx`;
  - `tests/app/routing.test.tsx`;
  - `tests/app/setup-screen.test.tsx`;
  - `tests/app/shell.test.tsx`;
  - `tests/app/startup-gate.test.tsx`.
- Modify: `tests/main/ipc/register-ipc-handlers.test.ts` - update mock setup status database path.
- Create: `src/main/config/local-service-health.ts` - live health probes for Qdrant and file-vault with short timeout and no secret exposure.
- Modify: `src/main/services/health-service.ts` - use live local service probes for public health.
- Test: `tests/main/config/local-service-health.test.ts`.
- Modify: `tests/main/services/backend-services.test.ts`.
- Modify: `tests/main/services/setup-service.test.ts`.
- Modify: `tests/preload/domain-api.test.ts` - cover files and memory bridge calls.

## Task 1: Mark Old Detailed Plans As Historical

**Files:**

- Modify: `00plans/v1-stage-1-ui-shell-theme-routing-plan.md`
- Modify: `00plans/v1-stage-2-sqlite-kysely-migrations-plan.md`
- Modify: `00plans/v1-stage-3-ipc-boundary-backend-services-plan.md`
- Modify: `00plans/v1-stage-4-first-launch-setup-health-check-plan.md`
- Modify: `00plans/v1-stage-5-projects-screen-create-project-wizard-plan.md`
- Modify: `00plans/v1-stage-6-provider-adapters-mocked-chat-runtime-plan.md`
- Modify: `00plans/v1-stage-6-1-openai-compatible-first-run-setup-plan.md`
- Modify: `00plans/v1-stage-7-chat-screen-composer-messages-plan.md`
- Modify: `00plans/v1-stage-8-big-histories-text-search-plan.md`

- [ ] **Step 1: Add historical banner to Stage 2-8 detailed plans**

Add this banner immediately after the title in every superseded plan from Stage 2 through Stage 8:

```markdown
> **Post-migration status:** HISTORICAL. This plan was written before the Docker/Postgres/Qdrant/file-vault cutover. Do not execute it task-by-task. Use it only as UX/product context together with `00plans/v1-rough-implementation-plan.md` and `00plans/v1-stages-0-8-post-migration-audit-and-rewrite-plan.md`.
```

For `00plans/v1-stage-6-1-openai-compatible-first-run-setup-plan.md`, use the same banner because it still says provider settings are persisted in SQLite.

- [ ] **Step 2: Add drift note to Stage 1 detailed plan**

Add this banner after the title in `00plans/v1-stage-1-ui-shell-theme-routing-plan.md`:

```markdown
> **Post-migration note:** Stage 1 remains executable for shell/routing/UI concepts, but any health copy or fixture mentioning SQLite is historical. Current health UI must show Postgres, Qdrant, file-vault, providers, models and background jobs.
```

- [ ] **Step 3: Verify plan drift markers**

Run:

```powershell
rg -n "Post-migration status|Post-migration note" 00plans\v1-stage-1-ui-shell-theme-routing-plan.md 00plans\v1-stage-2-sqlite-kysely-migrations-plan.md 00plans\v1-stage-3-ipc-boundary-backend-services-plan.md 00plans\v1-stage-4-first-launch-setup-health-check-plan.md 00plans\v1-stage-5-projects-screen-create-project-wizard-plan.md 00plans\v1-stage-6-provider-adapters-mocked-chat-runtime-plan.md 00plans\v1-stage-6-1-openai-compatible-first-run-setup-plan.md 00plans\v1-stage-7-chat-screen-composer-messages-plan.md 00plans\v1-stage-8-big-histories-text-search-plan.md
```

Expected: each listed plan has one post-migration marker.

- [ ] **Step 4: Commit historical labels**

Run:

```powershell
git add 00plans/v1-stage-1-ui-shell-theme-routing-plan.md 00plans/v1-stage-2-sqlite-kysely-migrations-plan.md 00plans/v1-stage-3-ipc-boundary-backend-services-plan.md 00plans/v1-stage-4-first-launch-setup-health-check-plan.md 00plans/v1-stage-5-projects-screen-create-project-wizard-plan.md 00plans/v1-stage-6-provider-adapters-mocked-chat-runtime-plan.md 00plans/v1-stage-6-1-openai-compatible-first-run-setup-plan.md 00plans/v1-stage-7-chat-screen-composer-messages-plan.md 00plans/v1-stage-8-big-histories-text-search-plan.md
git commit -m "docs: mark pre-migration stage plans historical"
```

Expected: commit succeeds.

## Task 2: Remove Active SQLite Path Leaks

**Files:**

- Modify: `src/main/db/paths.ts`
- Modify: `src/main/backend.ts`
- Modify: `src/main/services/setup-service.ts`
- Modify: `tests/main/db/paths.test.ts`
- Modify: `tests/main/ipc/register-ipc-handlers.test.ts`
- Modify: `tests/app/new-project-screen.test.tsx`
- Modify: `tests/app/projects-screen.test.tsx`
- Modify: `tests/app/routing.test.tsx`
- Modify: `tests/app/setup-screen.test.tsx`
- Modify: `tests/app/shell.test.tsx`
- Modify: `tests/app/startup-gate.test.tsx`

- [ ] **Step 1: Write failing path tests**

Update `tests/main/db/paths.test.ts` so active local paths are data-directory oriented and the SQLite filename appears only in the legacy import helper:

```ts
import { join } from 'node:path';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import {
  ensureLocalDataPaths,
  resolveLegacySqliteImportPath,
  resolveLocalDataPaths,
} from '@main/db/paths';

describe('local data paths', () => {
  it('resolves app data paths without naming SQLite as the runtime database', () => {
    const paths = resolveLocalDataPaths('C:\\Users\\tester\\AppData\\Roaming\\Infinity Chat');

    expect(paths.dataDir).toBe('C:\\Users\\tester\\AppData\\Roaming\\Infinity Chat\\data');
    expect(Object.keys(paths)).toEqual(['dataDir']);
  });

  it('keeps the legacy SQLite import path explicit', () => {
    expect(resolveLegacySqliteImportPath('C:\\profile')).toBe('C:\\profile\\data\\infinity.sqlite');
  });

  it('creates the app data directory only', async () => {
    const root = await mkdtemp(join(tmpdir(), 'infinity-paths-'));

    try {
      const paths = await ensureLocalDataPaths(root);

      await expect(stat(paths.dataDir)).resolves.toMatchObject({
        isDirectory: expect.any(Function),
      });
      await expect(stat(resolveLegacySqliteImportPath(root))).rejects.toMatchObject({
        code: 'ENOENT',
      });
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });
});
```

- [ ] **Step 2: Run path tests to verify failure**

Run:

```powershell
npm run test -- tests/main/db/paths.test.ts
```

Expected: FAIL because `resolveLocalDataPaths`, `ensureLocalDataPaths` and `resolveLegacySqliteImportPath` do not exist yet.

- [ ] **Step 3: Rename active path helpers**

Change `src/main/db/paths.ts` to:

```ts
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const dataDirectoryName = 'data';
const legacySqliteDatabaseFileName = 'infinity.sqlite';

export type LocalDataPaths = {
  readonly dataDir: string;
};

export function resolveLocalDataPaths(userDataPath: string): LocalDataPaths {
  return {
    dataDir: join(userDataPath, dataDirectoryName),
  };
}

export function resolveLegacySqliteImportPath(userDataPath: string): string {
  return join(resolveLocalDataPaths(userDataPath).dataDir, legacySqliteDatabaseFileName);
}

export async function ensureLocalDataPaths(userDataPath: string): Promise<LocalDataPaths> {
  const paths = resolveLocalDataPaths(userDataPath);
  await mkdir(paths.dataDir, { recursive: true });

  return paths;
}
```

- [ ] **Step 4: Update backend imports and types**

In `src/main/backend.ts`, replace `ensureDatabasePaths` and `DatabasePaths` with `ensureLocalDataPaths` and `LocalDataPaths`.

Expected runtime behavior:

- backend still ensures the local data directory exists;
- setup and health still receive sanitized `postgres://127.0.0.1:17001/infinity_chat` from `formatPostgresDatabasePath()`;
- no active runtime code treats `infinity.sqlite` as current DB.

- [ ] **Step 5: Update setup status fixtures**

Replace active test fixture database paths such as:

```ts
databasePath: 'F:\\mock-user-data\\data\\infinity.sqlite',
```

with:

```ts
databasePath: 'postgres://127.0.0.1:17001/infinity_chat',
```

Apply this to all files listed in this task.

- [ ] **Step 6: Run targeted tests**

Run:

```powershell
npm run test -- tests/main/db/paths.test.ts tests/main/backend.test.ts tests/main/services/setup-service.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/app/setup-screen.test.tsx tests/app/startup-gate.test.tsx tests/app/shell.test.tsx tests/app/routing.test.tsx tests/app/projects-screen.test.tsx tests/app/new-project-screen.test.tsx
```

Expected: PASS.

- [ ] **Step 7: Verify remaining SQLite mentions are legacy or historical**

Run:

```powershell
rg -n "infinity\.sqlite|better-sqlite3|SQLite FTS5|SQLite remains canonical|SQLite остается canonical" src tests 00plans 00docs
```

Expected:

- `src/main/migration/sqlite-to-postgres.ts` and `tests/main/migration/sqlite-to-postgres.test.ts` may mention legacy SQLite;
- historical stage plans may mention SQLite after their post-migration banner;
- active runtime files and app fixtures must not describe SQLite as the current runtime database.

- [ ] **Step 8: Commit path cleanup**

Run:

```powershell
git add src/main/db/paths.ts src/main/backend.ts src/main/services/setup-service.ts tests/main/db/paths.test.ts tests/main/backend.test.ts tests/main/services/setup-service.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/app/new-project-screen.test.tsx tests/app/projects-screen.test.tsx tests/app/routing.test.tsx tests/app/setup-screen.test.tsx tests/app/shell.test.tsx tests/app/startup-gate.test.tsx
git commit -m "chore: remove active sqlite path naming"
```

Expected: commit succeeds.

## Task 3: Probe Real Local Service Health

**Files:**

- Create: `src/main/config/local-service-health.ts`
- Test: `tests/main/config/local-service-health.test.ts`
- Modify: `src/main/services/health-service.ts`
- Modify: `tests/main/services/backend-services.test.ts`
- Modify: `tests/main/services/setup-service.test.ts`
- Modify: `tests/app/health-screen-backend.test.tsx`

- [ ] **Step 1: Write local service health tests**

Create `tests/main/config/local-service-health.test.ts`:

```ts
// @vitest-environment node

import { afterEach, describe, expect, it, vi } from 'vitest';
import { probeLocalServicesHealth } from '@main/config/local-service-health';

describe('probeLocalServicesHealth', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
  });

  it('checks Qdrant and file-vault without sending secrets', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const value = String(url);

      if (value === 'http://127.0.0.1:17002/healthz') {
        return new Response('healthz check passed', { status: 200 });
      }

      if (value === 'http://127.0.0.1:17003/health') {
        return Response.json({ ok: true });
      }

      return new Response('not found', { status: 404 });
    });
    globalThis.fetch = fetchMock as typeof fetch;

    const result = await probeLocalServicesHealth({
      qdrant: { url: 'http://127.0.0.1:17002', apiKey: 'secret-qdrant' },
      fileVault: { url: 'http://127.0.0.1:17003', token: 'secret-file-vault' },
    });

    expect(result).toEqual({
      qdrant: { status: 'ok' },
      fileVault: { status: 'ok' },
    });
    expect(fetchMock.mock.calls).toEqual([
      [
        'http://127.0.0.1:17002/healthz',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      ],
      [
        'http://127.0.0.1:17003/health',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      ],
    ]);
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain('secret');
  });

  it('reports errors when service endpoints fail', async () => {
    globalThis.fetch = vi.fn(async () => new Response('down', { status: 503 })) as typeof fetch;

    await expect(
      probeLocalServicesHealth({
        qdrant: { url: 'http://127.0.0.1:17002' },
        fileVault: { url: 'http://127.0.0.1:17003', token: 'token' },
      }),
    ).resolves.toEqual({
      qdrant: { status: 'error' },
      fileVault: { status: 'error' },
    });
  });
});
```

- [ ] **Step 2: Run the new test to verify failure**

Run:

```powershell
npm run test -- tests/main/config/local-service-health.test.ts
```

Expected: FAIL because `@main/config/local-service-health` does not exist.

- [ ] **Step 3: Implement live probes**

Create `src/main/config/local-service-health.ts`:

```ts
import type { LocalServicesConfig } from './local-services';

type ProbeStatus = 'ok' | 'error';

export type LocalServiceProbeResult = {
  readonly qdrant: { readonly status: ProbeStatus };
  readonly fileVault: { readonly status: ProbeStatus };
};

type ProbeInput = Pick<LocalServicesConfig, 'qdrant' | 'fileVault'>;

async function fetchOk(url: string, timeoutMs = 1500): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { signal: controller.signal });

    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

function joinUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}${path}`;
}

export async function probeLocalServicesHealth(
  input: ProbeInput,
): Promise<LocalServiceProbeResult> {
  const [qdrantOk, fileVaultOk] = await Promise.all([
    fetchOk(joinUrl(input.qdrant.url, '/healthz')),
    fetchOk(joinUrl(input.fileVault.url, '/health')),
  ]);

  return {
    qdrant: { status: qdrantOk ? 'ok' : 'error' },
    fileVault: { status: fileVaultOk ? 'ok' : 'error' },
  };
}
```

- [ ] **Step 4: Wire probes into health service**

In `src/main/services/health-service.ts`:

- keep Postgres `SELECT 1 AS ok` as the database check;
- keep config validation for host, ports, user, database and token;
- call `probeLocalServicesHealth(config)` after config validation;
- report Qdrant/file-vault as `error` if either config validation or live probe fails;
- do not put URLs, tokens, passwords or API keys into public health DTO.

Expected public DTO:

```ts
{
  database: { status: 'ok' },
  qdrant: { status: 'ok' },
  fileVault: { status: 'ok' },
  backgroundJobs: { active: 0 }
}
```

- [ ] **Step 5: Update service tests**

In `tests/main/services/backend-services.test.ts`, set `globalThis.fetch` to return healthy responses in tests that expect local backend ok. Add a test where Qdrant returns 503 and assert:

```ts
expect(health.qdrant.status).toBe('error');
expect(health.overall).toBe('warning');
```

In `tests/main/services/setup-service.test.ts`, mock healthy local services for setup tests that inspect health.

- [ ] **Step 6: Run health tests**

Run:

```powershell
npm run test -- tests/main/config/local-service-health.test.ts tests/main/services/backend-services.test.ts tests/main/services/setup-service.test.ts tests/app/health-screen-backend.test.tsx
```

Expected: PASS.

- [ ] **Step 7: Commit live health probes**

Run:

```powershell
git add src/main/config/local-service-health.ts src/main/services/health-service.ts tests/main/config/local-service-health.test.ts tests/main/services/backend-services.test.ts tests/main/services/setup-service.test.ts tests/app/health-screen-backend.test.tsx
git commit -m "feat: probe local backend service health"
```

Expected: commit succeeds.

## Task 4: Add Compact Replacement Summary For Stages 3-8

**Files:**

- Create: `00plans/v1-stage-3-8-postgres-rewrite-summary.md`
- Modify: `00plans/v1-rough-implementation-plan.md`

- [ ] **Step 1: Create replacement summary**

Create `00plans/v1-stage-3-8-postgres-rewrite-summary.md` with this content:

```markdown
# Stage 3-8 Postgres Rewrite Summary

This file is the compact current replacement for the pre-migration detailed plans for stages 3-8.

## Current Backend Baseline

- Canonical state: Postgres through Electron main/backend services.
- Semantic index: Qdrant, rebuildable from Postgres IDs.
- File bytes: custom file-vault behind token-authenticated localhost HTTP.
- Jobs: durable Postgres rows and `FOR UPDATE SKIP LOCKED` claiming.
- Renderer access: typed preload API only.

## Stage 3 Current Scope

- Typed IPC contracts in `src/shared/ipc/contracts.ts`.
- Safe preload bridge in `src/preload/index.ts`.
- IPC handlers in `src/main/ipc/register-ipc-handlers.ts`.
- Services in `src/main/services`.
- Missing follow-up: explicit preload tests for files and memory bridge methods.

## Stage 4 Current Scope

- Setup status and completion in `src/main/services/setup-service.ts`.
- Startup gate in `src/app/bootstrap/StartupGate.tsx`.
- Health screen in `src/features/health/HealthScreen.tsx`.
- Missing follow-up: live Qdrant/file-vault health probes.

## Stage 5 Current Scope

- Projects screen in `src/features/projects/ProjectsScreen.tsx`.
- Create Chat wizard in `src/features/projects/NewProjectScreen.tsx`.
- Backend orchestration in `src/main/services/projects-service.ts`.
- Persistence through Postgres repositories.

## Stage 6 Current Scope

- Provider adapters in `src/main/providers`.
- Provider settings in `src/main/services/providers-service.ts`.
- OpenAI-compatible first-run setup in `src/main/services/setup-service.ts`.
- Secrets are redacted from renderer DTOs.

## Stage 7 Current Scope

- Chat screen and composer in `src/features/chat`.
- Streaming runtime in `src/main/services/chat-runtime-service.ts`.
- Recent window and context assembler in `src/main/chat`.
- UI-only chat draft state in `src/features/chat/state/chat-ui-store.ts`.

## Stage 8 Current Scope

- Message pagination in `src/main/db/repositories/messages.ts`.
- Postgres search in `src/main/db/postgres-search.ts` and `src/main/search/message-search.ts`.
- Search overlay in `src/features/chat/ChatSearchOverlay.tsx`.
- Virtualized history in `src/features/chat/VirtualizedMessageList.tsx`.
```

- [ ] **Step 2: Link replacement summary from rough plan**

In `00plans/v1-rough-implementation-plan.md`, add this line below the completed backend migration link:

```markdown
**Post-migration stages 3-8 summary:** `00plans/v1-stage-3-8-postgres-rewrite-summary.md`.
```

- [ ] **Step 3: Verify docs**

Run:

```powershell
Get-Content -Raw -Encoding UTF8 00plans\v1-stage-3-8-postgres-rewrite-summary.md
rg -n "Post-migration stages 3-8 summary" 00plans\v1-rough-implementation-plan.md
```

Expected: summary exists and rough plan links it.

- [ ] **Step 4: Commit summary**

Run:

```powershell
git add 00plans/v1-stage-3-8-postgres-rewrite-summary.md 00plans/v1-rough-implementation-plan.md
git commit -m "docs: add post-migration stage rewrite summary"
```

Expected: commit succeeds.

## Task 5: Expand Bridge Coverage For Files And Memory

**Files:**

- Modify: `tests/preload/domain-api.test.ts`
- Modify: `tests/main/ipc/register-ipc-handlers.test.ts`

- [ ] **Step 1: Add preload bridge assertions**

In `tests/preload/domain-api.test.ts`, extend the domain method mapping test with:

```ts
await bridge.files.listProjectFiles({ projectId: 'project-1' });
await bridge.memory.listActive({ scopeType: 'project', projectId: 'project-1' });
await bridge.memory.createManual({
  scopeType: 'project',
  projectId: 'project-1',
  type: 'note',
  content: 'Remember this.',
});

expect(electronMock.invoke).toHaveBeenCalledWith('files:listProjectFiles', {
  projectId: 'project-1',
});
expect(electronMock.invoke).toHaveBeenCalledWith('memory:listActive', {
  scopeType: 'project',
  projectId: 'project-1',
});
expect(electronMock.invoke).toHaveBeenCalledWith('memory:createManual', {
  scopeType: 'project',
  projectId: 'project-1',
  type: 'note',
  content: 'Remember this.',
});
```

- [ ] **Step 2: Add IPC handler routing assertions**

In `tests/main/ipc/register-ipc-handlers.test.ts`, add assertions that handlers route:

```ts
await mock.handlers.get('files:listProjectFiles')?.({}, { projectId: 'project-1' });
await mock.handlers.get('memory:listActive')?.(
  {},
  { scopeType: 'project', projectId: 'project-1' },
);
await mock.handlers.get('memory:createManual')?.(
  {},
  {
    scopeType: 'project',
    projectId: 'project-1',
    type: 'note',
    content: 'Remember this.',
  },
);
```

Expected service calls:

```ts
expect(services.files.listProjectFiles).toHaveBeenCalledWith({ projectId: 'project-1' });
expect(services.memory.listActive).toHaveBeenCalledWith({
  scopeType: 'project',
  projectId: 'project-1',
});
expect(services.memory.createManual).toHaveBeenCalledWith({
  scopeType: 'project',
  projectId: 'project-1',
  type: 'note',
  content: 'Remember this.',
});
```

- [ ] **Step 3: Run bridge tests**

Run:

```powershell
npm run test -- tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: PASS.

- [ ] **Step 4: Commit bridge coverage**

Run:

```powershell
git add tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
git commit -m "test: cover files and memory ipc bridges"
```

Expected: commit succeeds.

## Task 6: Final Post-Migration Regression

**Files:**

- Verify: `src`
- Verify: `tests`
- Verify: `00plans`
- Verify: `docker-compose.dev.yml`
- Verify: `docker-compose.prod.yml`

- [ ] **Step 1: Start local backend**

Run:

```powershell
npm run docker:dev:up
npm run docker:dev:ps
Invoke-RestMethod -Uri 'http://127.0.0.1:17003/health'
Invoke-RestMethod -Uri 'http://127.0.0.1:17002/healthz'
docker compose -f docker-compose.dev.yml exec -T postgres pg_isready -U infinity -d infinity_chat
```

Expected: services are running and healthy.

- [ ] **Step 2: Validate prod compose**

Run:

```powershell
$env:INFINITY_POSTGRES_PASSWORD='prod-postgres-secret'
$env:INFINITY_QDRANT_API_KEY='prod-qdrant-secret'
$env:INFINITY_FILE_VAULT_TOKEN='prod-file-vault-secret'
npm run docker:prod:config
```

Expected: compose config prints without missing-variable errors.

- [ ] **Step 3: Run code verification**

Run:

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
```

Expected: PASS. The `node:sqlite` experimental warning is acceptable only while `tests/main/migration/sqlite-to-postgres.test.ts` covers legacy import.

- [ ] **Step 4: Run optional manual smoke**

Run:

```powershell
npm run dev
```

Manual checks:

- first launch reaches setup when unconfigured;
- configured launch goes through health then projects;
- health shows Postgres, Qdrant, file-vault, providers, models and jobs;
- create Chat project opens its default session;
- mock provider can stream a message;
- search overlay finds the message;
- no renderer screen labels the runtime DB as SQLite.

- [ ] **Step 5: Commit final regression notes if docs changed**

Run:

```powershell
git status --short
```

If verification changes docs, run:

```powershell
git add 00plans src tests
git commit -m "docs: record stage post-migration verification"
```

Expected: commit succeeds only when files changed.

## Acceptance Checklist

- [ ] Current rough plan points to the completed backend migration and post-migration stages 3-8 summary.
- [ ] Stage 2-8 old detailed plans are clearly marked historical.
- [ ] Stage 1 plan warns that SQLite health wording is historical.
- [ ] Active runtime code does not expose `infinity.sqlite` as the current DB path.
- [ ] Legacy SQLite references remain only in import tooling, import tests, historical docs or deep research docs.
- [ ] Health service probes live Qdrant and file-vault endpoints.
- [ ] Public health DTO does not expose service URLs, tokens, passwords, API keys or connection strings.
- [ ] Files and memory preload bridge methods have explicit tests.
- [ ] `npm run typecheck` passes.
- [ ] `npm run lint` passes.
- [ ] `npm run test` passes.
- [ ] `npm run build` passes.

## Risks And Mitigations

- Risk: rewriting every old detailed plan in full would create a large documentation churn with little runtime value.
  Mitigation: mark old plans historical and create one compact current replacement summary for stages 3-8.

- Risk: live health probes can slow startup health when services are down.
  Mitigation: use a short per-service timeout and return `warning`/`error` without throwing into the renderer.

- Risk: removing SQLite path names can accidentally break the legacy import utility.
  Mitigation: keep `resolveLegacySqliteImportPath()` explicit and covered by tests.

- Risk: app tests can stay green while fixture text still teaches the wrong architecture.
  Mitigation: scan fixtures for `infinity.sqlite`, `SQLite FTS5`, and `SQLite remains canonical` after code cleanup.

## Self-Review

- Spec coverage: the plan covers audit evidence, stages 0-8 status, historical plan marking, active SQLite naming cleanup, live health probes, bridge test coverage and full verification.
- Placeholder scan: no step uses open-ended placeholders; every task lists exact files, commands and expected outcomes.
- Type consistency: path helpers use `LocalDataPaths`, legacy SQLite import path is explicit, health probes return the same `ok`/`error` statuses used by current health DTOs.

## Execution Handoff

Plan complete and saved to `00plans/v1-stages-0-8-post-migration-audit-and-rewrite-plan.md`.

Two execution options:

1. **Subagent-Driven (recommended)** - dispatch a fresh subagent per task, review between tasks, fast iteration.
2. **Inline Execution** - execute tasks in this session using `superpowers:executing-plans`, batch execution with checkpoints.
