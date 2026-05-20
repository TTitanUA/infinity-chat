# Observability Journal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a serious observability journal with durable Postgres storage, JSONL mirror logs, LLM payload tracing, a title-bar journal overlay, and a developer CLI for cheap diagnostics.

**Architecture:** Postgres is the canonical journal store; JSONL is an append-only diagnostic mirror for early failures and dev workflows. Main process services write structured entries through a redacting journal service, renderer reads only safe typed IPC DTOs, and CLI commands query Postgres directly with compact output for developer/Codex use.

**Tech Stack:** Electron main/preload IPC, React, TanStack Query, Zustand overlay state, CSS Modules, lucide-react, i18next, Zod, Postgres, Kysely, JSONL files, Node scripts, Vitest, React Testing Library, npm.

---

## Scope And Decisions

- Store journal entries in Postgres table `app_journal_entries`.
- Mirror entries to JSONL:
  - dev: `logs/journal/infinity-chat-YYYY-MM-DD.jsonl` under the current project working directory;
  - prod: `data/logs/journal/infinity-chat-YYYY-MM-DD.jsonl` under Electron `userData/data`, unless disabled by env.
- Use default level:
  - dev: `debug`;
  - prod: `info`;
  - override with `INFINITY_JOURNAL_LEVEL=trace|debug|info|warn|error|off`.
- Store LLM payloads because they are required for local model debugging:
  - provider request messages;
  - assembled chat context;
  - final streamed assistant response;
  - provider HTTP error status/body when available;
  - stream parse errors.
- Redact secrets always:
  - API keys, bearer tokens, file-vault token, passwords, `Authorization` headers;
  - postgres/file-vault/qdrant URLs that contain credentials;
  - absolute local file paths in renderer-visible DTOs and UI;
  - common OpenAI-style keys such as `sk-...`.
- Do not redact message text by default. Payload tracing is the point of this stage.
- UI is a journal, not a dev console:
  - title-bar icon near health indicator;
  - modal overlay with recent entries;
  - filters by level, area, date range and text query;
  - clear action with confirmation.
- CLI is first-class:
  - `npm run journal:tail -- --limit 50`;
  - `npm run journal:query -- --run run-123 --include-payload`;
  - `npm run journal:dump -- --format compact --since 1h`;
  - `npm run journal:clear -- --older-than 7d`.
- No MCP in this stage. CLI is cheaper, simpler and enough for Codex diagnostics.

## File Structure

- Create: `migrations/postgres/0006_observability_journal.sql` - Postgres journal table, indexes and level checks.
- Modify: `src/main/db/schema.ts` - add `AppJournalEntriesTable` and row types.
- Modify: `src/main/db/postgres-migrations.ts` - register migration `0006_observability_journal`.
- Create: `src/main/db/repositories/journal.ts` - insert/list/clear repository.
- Modify: `src/main/db/repositories/index.ts` - export journal repository.
- Create: `src/main/observability/journal-types.ts` - main-process log types, level helpers.
- Create: `src/main/observability/redact.ts` - recursive redaction and payload safety helpers.
- Create: `src/main/observability/jsonl-journal-sink.ts` - queued JSONL appender with date path rotation.
- Create: `src/main/observability/journal-service.ts` - level-gated recorder, sink fan-out, list/clear facade.
- Modify: `src/main/db/paths.ts` - add `logsDir`.
- Modify: `src/main/services/index.ts` - construct `journal` service and pass it to services that need logging.
- Modify: `src/main/services/chat-runtime-service.ts` - log chat run lifecycle and LLM payloads.
- Modify: `src/main/providers/openai-compatible-adapter.ts` - enrich provider errors with redacted response payload details.
- Modify: `src/main/files/file-ingestion-runner.ts` or `src/main/services/index.ts` - record runner failures via journal instead of console-only.
- Modify: `src/main/ipc/register-ipc-handlers.ts` - record IPC failures and duration, add journal channels.
- Modify: `src/main/backend.ts` - record startup/shutdown/migration lifecycle entries and dispose JSONL sink.
- Modify: `src/shared/ipc/contracts.ts` - add journal DTO/filter/clear schemas and IPC channels.
- Modify: `src/shared/lib/electron-api.ts` - add `journal` bridge types.
- Modify: `src/preload/index.ts` - expose `journal.list` and `journal.clear`.
- Create: `src/features/journal/journal-query-keys.ts` - query keys.
- Create: `src/features/journal/journal-filter-model.ts` - pure filter/date helpers.
- Create: `src/features/journal/JournalOverlay.tsx` - modal journal UI.
- Create: `src/features/journal/JournalOverlay.module.css` - styles.
- Create: `src/features/journal/index.ts` - exports.
- Modify: `src/app/state/ui-store.ts` - add `journal` overlay key.
- Modify: `src/app/shell/TitleBar.tsx` - add icon button near health indicator.
- Modify: `src/app/shell/TitleBar.module.css` - title-bar journal button styling.
- Modify: `src/app/shell/AppShell.tsx` - render journal overlay globally.
- Modify: `src/shared/i18n/resources.ts` - Russian journal copy.
- Create: `scripts/journal.mjs` - developer CLI.
- Modify: `package.json` - add journal scripts.
- Test: `tests/main/db/journal-repository.test.ts`.
- Test: `tests/main/observability/redact.test.ts`.
- Test: `tests/main/observability/journal-service.test.ts`.
- Test: `tests/main/observability/jsonl-journal-sink.test.ts`.
- Test: `tests/shared/ipc-contracts.test.ts`.
- Test: `tests/preload/domain-api.test.ts`.
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`.
- Test: `tests/main/services/chat-runtime-service.test.ts`.
- Test: `tests/app/journal-filter-model.test.ts`.
- Test: `tests/app/journal-overlay.test.tsx`.
- Test: `tests/app/shell.test.tsx`.
- Test: `tests/scripts/journal-cli.test.mjs` or `tests/main/observability/journal-cli.test.ts` if Vitest ESM import is easier.

## Data Model

Postgres table:

```sql
CREATE TABLE app_journal_entries (
  id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  level text NOT NULL CHECK (level IN ('trace', 'debug', 'info', 'warn', 'error')),
  source text NOT NULL CHECK (source IN ('main', 'preload', 'renderer', 'ipc', 'job', 'provider', 'file-vault', 'qdrant', 'db')),
  area text NOT NULL,
  event text NOT NULL,
  message text NOT NULL,
  project_id text NULL REFERENCES projects(id) ON DELETE SET NULL,
  session_id text NULL REFERENCES sessions(id) ON DELETE SET NULL,
  file_id text NULL REFERENCES files(id) ON DELETE SET NULL,
  job_id text NULL REFERENCES background_jobs(id) ON DELETE SET NULL,
  provider_id text NULL REFERENCES providers(id) ON DELETE SET NULL,
  run_id text NULL,
  correlation_id text NULL,
  duration_ms integer NULL CHECK (duration_ms IS NULL OR duration_ms >= 0),
  details_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  payload_json jsonb NULL,
  error_json jsonb NULL
);

CREATE INDEX app_journal_entries_created_at_idx ON app_journal_entries (created_at DESC);
CREATE INDEX app_journal_entries_level_created_at_idx ON app_journal_entries (level, created_at DESC);
CREATE INDEX app_journal_entries_area_created_at_idx ON app_journal_entries (area, created_at DESC);
CREATE INDEX app_journal_entries_project_created_at_idx ON app_journal_entries (project_id, created_at DESC);
CREATE INDEX app_journal_entries_session_created_at_idx ON app_journal_entries (session_id, created_at DESC);
CREATE INDEX app_journal_entries_run_created_at_idx ON app_journal_entries (run_id, created_at ASC);
```

Public DTO:

```ts
type JournalEntryDto = {
  id: string;
  createdAt: string;
  level: 'trace' | 'debug' | 'info' | 'warn' | 'error';
  source: 'main' | 'preload' | 'renderer' | 'ipc' | 'job' | 'provider' | 'file-vault' | 'qdrant' | 'db';
  area: string;
  event: string;
  message: string;
  projectId: string | null;
  sessionId: string | null;
  fileId: string | null;
  jobId: string | null;
  providerId: string | null;
  runId: string | null;
  correlationId: string | null;
  durationMs: number | null;
  details: JsonValue;
  payload: JsonValue | null;
  error: JsonValue | null;
};
```

## Task 1: Journal Schema And Repository

**Files:**

- Create: `migrations/postgres/0006_observability_journal.sql`
- Modify: `src/main/db/schema.ts`
- Modify: `src/main/db/postgres-migrations.ts`
- Create: `src/main/db/repositories/journal.ts`
- Modify: `src/main/db/repositories/index.ts`
- Test: `tests/main/db/journal-repository.test.ts`

- [ ] **Step 1: Write failing repository tests**

Create `tests/main/db/journal-repository.test.ts`:

```ts
// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMainBackend } from '@main/backend';
import { createPostgresTestDb } from '../db/postgres-test-db';

describe('journal repository', () => {
  let cleanup: (() => Promise<void>) | undefined;

  beforeEach(() => {
    cleanup = undefined;
  });

  afterEach(async () => {
    await cleanup?.();
  });

  async function createFixture() {
    const userDataPath = join(tmpdir(), `infinity-journal-${crypto.randomUUID()}`);
    await mkdir(userDataPath, { recursive: true });
    const postgres = await createPostgresTestDb();
    const backend = await createMainBackend({ postgresPool: postgres.pool, userDataPath });
    cleanup = async () => {
      await backend.dispose();
      await postgres.cleanup();
      await rm(userDataPath, { force: true, recursive: true });
    };
    return backend;
  }

  it('inserts, lists and clears journal entries with filters', async () => {
    const backend = await createFixture();
    await backend.repositories.journal.insert({
      level: 'debug',
      source: 'provider',
      area: 'chat',
      event: 'provider.chat.request',
      message: 'Sending chat completion request.',
      projectId: 'project-1',
      sessionId: 'session-1',
      providerId: 'provider-1',
      runId: 'run-1',
      correlationId: 'corr-1',
      durationMs: 12,
      details: { model: 'local-model' },
      payload: { messages: [{ role: 'user', content: 'hello' }] },
    });
    await backend.repositories.journal.insert({
      level: 'error',
      source: 'file-vault',
      area: 'files',
      event: 'file.upload.failed',
      message: 'File upload failed.',
      error: { message: 'network down' },
    });

    await expect(
      backend.repositories.journal.list({ levels: ['debug'], limit: 20 }),
    ).resolves.toEqual([
      expect.objectContaining({
        level: 'debug',
        event: 'provider.chat.request',
        run_id: 'run-1',
        payload_json: { messages: [{ role: 'user', content: 'hello' }] },
      }),
    ]);

    await backend.repositories.journal.clear({ levels: ['debug'] });
    await expect(backend.repositories.journal.list({ limit: 20 })).resolves.toEqual([
      expect.objectContaining({ level: 'error' }),
    ]);
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run:

```powershell
npm run test -- tests/main/db/journal-repository.test.ts
```

Expected: FAIL because `repositories.journal` and table `app_journal_entries` do not exist.

- [ ] **Step 3: Add SQL migration**

Create `migrations/postgres/0006_observability_journal.sql` using the SQL from the `Data Model` section.

- [ ] **Step 4: Register migration**

Modify `src/main/db/postgres-migrations.ts`:

```ts
import observabilityJournalSql from '../../../migrations/postgres/0006_observability_journal.sql?raw';

// add after 0005
{
  id: '0006_observability_journal',
  name: 'observability journal',
  sql: observabilityJournalSql,
}
```

- [ ] **Step 5: Add schema types**

Modify `src/main/db/schema.ts`:

```ts
export interface InfinityDatabase {
  // existing tables...
  app_journal_entries: AppJournalEntriesTable;
}

export interface AppJournalEntriesTable {
  id: string;
  created_at: TimestampColumn;
  level: 'trace' | 'debug' | 'info' | 'warn' | 'error';
  source: 'main' | 'preload' | 'renderer' | 'ipc' | 'job' | 'provider' | 'file-vault' | 'qdrant' | 'db';
  area: string;
  event: string;
  message: string;
  project_id: string | null;
  session_id: string | null;
  file_id: string | null;
  job_id: string | null;
  provider_id: string | null;
  run_id: string | null;
  correlation_id: string | null;
  duration_ms: number | null;
  details_json: JsonColumn;
  payload_json: NullableJsonColumn;
  error_json: NullableJsonColumn;
}

export type AppJournalEntryRow = Selectable<AppJournalEntriesTable>;
export type NewAppJournalEntryRow = Insertable<AppJournalEntriesTable>;
```

- [ ] **Step 6: Add repository**

Create `src/main/db/repositories/journal.ts`:

```ts
import { sql, type Kysely } from 'kysely';
import { createId, nowIso } from '@main/db/ids';
import { jsonb } from '@main/db/json';
import type { AppJournalEntryRow, InfinityDatabase } from '@main/db/schema';

export type JournalLevel = AppJournalEntryRow['level'];
export type JournalSource = AppJournalEntryRow['source'];

export type InsertJournalEntryInput = {
  readonly level: JournalLevel;
  readonly source: JournalSource;
  readonly area: string;
  readonly event: string;
  readonly message: string;
  readonly projectId?: string | null;
  readonly sessionId?: string | null;
  readonly fileId?: string | null;
  readonly jobId?: string | null;
  readonly providerId?: string | null;
  readonly runId?: string | null;
  readonly correlationId?: string | null;
  readonly durationMs?: number | null;
  readonly details?: unknown;
  readonly payload?: unknown | null;
  readonly error?: unknown | null;
};

export type ListJournalEntriesInput = {
  readonly levels?: readonly JournalLevel[];
  readonly areas?: readonly string[];
  readonly sources?: readonly JournalSource[];
  readonly runId?: string;
  readonly projectId?: string;
  readonly sessionId?: string;
  readonly query?: string;
  readonly since?: string;
  readonly until?: string;
  readonly limit?: number;
};

export type ClearJournalEntriesInput = {
  readonly levels?: readonly JournalLevel[];
  readonly olderThan?: string;
};

export type JournalRepository = {
  readonly insert: (input: InsertJournalEntryInput) => Promise<AppJournalEntryRow>;
  readonly list: (input: ListJournalEntriesInput) => Promise<readonly AppJournalEntryRow[]>;
  readonly clear: (input: ClearJournalEntriesInput) => Promise<number>;
};

function clampLimit(limit: number | undefined): number {
  return Math.min(Math.max(limit ?? 100, 1), 500);
}

export function createJournalRepository(db: Kysely<InfinityDatabase>): JournalRepository {
  return {
    insert(input) {
      return db
        .insertInto('app_journal_entries')
        .values({
          id: createId(),
          created_at: nowIso(),
          level: input.level,
          source: input.source,
          area: input.area,
          event: input.event,
          message: input.message,
          project_id: input.projectId ?? null,
          session_id: input.sessionId ?? null,
          file_id: input.fileId ?? null,
          job_id: input.jobId ?? null,
          provider_id: input.providerId ?? null,
          run_id: input.runId ?? null,
          correlation_id: input.correlationId ?? null,
          duration_ms: input.durationMs ?? null,
          details_json: jsonb(input.details ?? {}),
          payload_json: input.payload === undefined ? null : jsonb(input.payload),
          error_json: input.error === undefined ? null : jsonb(input.error),
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    list(input) {
      let query = db.selectFrom('app_journal_entries').selectAll();

      if (input.levels && input.levels.length > 0) {
        query = query.where('level', 'in', [...input.levels]);
      }
      if (input.areas && input.areas.length > 0) {
        query = query.where('area', 'in', [...input.areas]);
      }
      if (input.sources && input.sources.length > 0) {
        query = query.where('source', 'in', [...input.sources]);
      }
      if (input.runId) {
        query = query.where('run_id', '=', input.runId);
      }
      if (input.projectId) {
        query = query.where('project_id', '=', input.projectId);
      }
      if (input.sessionId) {
        query = query.where('session_id', '=', input.sessionId);
      }
      if (input.since) {
        query = query.where('created_at', '>=', input.since);
      }
      if (input.until) {
        query = query.where('created_at', '<=', input.until);
      }
      if (input.query?.trim()) {
        const pattern = `%${input.query.trim()}%`;
        query = query.where((eb) =>
          eb.or([
            eb('message', 'ilike', pattern),
            eb('event', 'ilike', pattern),
            eb(sql<string>`details_json::text`, 'ilike', pattern),
            eb(sql<string>`payload_json::text`, 'ilike', pattern),
            eb(sql<string>`error_json::text`, 'ilike', pattern),
          ]),
        );
      }

      return query.orderBy('created_at', 'desc').limit(clampLimit(input.limit)).execute();
    },

    async clear(input) {
      let query = db.deleteFrom('app_journal_entries');

      if (input.levels && input.levels.length > 0) {
        query = query.where('level', 'in', [...input.levels]);
      }
      if (input.olderThan) {
        query = query.where('created_at', '<', input.olderThan);
      }

      const result = await query.executeTakeFirst();
      return Number(result.numDeletedRows ?? 0);
    },
  };
}
```

- [ ] **Step 7: Export repository**

Modify `src/main/db/repositories/index.ts`:

```ts
import { createJournalRepository } from './journal';

export function createRepositories(db: Kysely<InfinityDatabase>) {
  return {
    // existing repos...
    journal: createJournalRepository(db),
  };
}

export type {
  ClearJournalEntriesInput,
  InsertJournalEntryInput,
  JournalRepository,
  ListJournalEntriesInput,
} from './journal';
```

- [ ] **Step 8: Run repository test**

Run:

```powershell
npm run test -- tests/main/db/journal-repository.test.ts
```

Expected: PASS.

- [ ] **Step 9: Commit schema/repository**

Run:

```powershell
git add migrations/postgres/0006_observability_journal.sql src/main/db/schema.ts src/main/db/postgres-migrations.ts src/main/db/repositories/index.ts src/main/db/repositories/journal.ts tests/main/db/journal-repository.test.ts
git commit -m "feat: add observability journal storage"
```

## Task 2: Redaction, Journal Service And JSONL Mirror

**Files:**

- Modify: `src/main/db/paths.ts`
- Create: `src/main/observability/journal-types.ts`
- Create: `src/main/observability/redact.ts`
- Create: `src/main/observability/jsonl-journal-sink.ts`
- Create: `src/main/observability/journal-service.ts`
- Modify: `src/main/services/index.ts`
- Test: `tests/main/observability/redact.test.ts`
- Test: `tests/main/observability/jsonl-journal-sink.test.ts`
- Test: `tests/main/observability/journal-service.test.ts`

- [ ] **Step 1: Write redaction tests**

Create `tests/main/observability/redact.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { redactJournalValue } from '@main/observability/redact';

describe('journal redaction', () => {
  it('keeps LLM message content while redacting secrets and local paths', () => {
    expect(
      redactJournalValue({
        apiKey: 'sk-secret-123',
        headers: { Authorization: 'Bearer token-value' },
        messages: [{ role: 'user', content: 'Почему модель молчит?' }],
        filePath: 'F:\\projects\\infinity-chat\\private.md',
        postgresUrl: 'postgres://user:pass@127.0.0.1:17001/infinity_chat',
      }),
    ).toEqual({
      apiKey: '[redacted]',
      headers: { Authorization: '[redacted]' },
      messages: [{ role: 'user', content: 'Почему модель молчит?' }],
      filePath: '[redacted-path]',
      postgresUrl: '[redacted-url]',
    });
  });
});
```

- [ ] **Step 2: Write JSONL sink tests**

Create `tests/main/observability/jsonl-journal-sink.test.ts`:

```ts
// @vitest-environment node

import { mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createJsonlJournalSink } from '@main/observability/jsonl-journal-sink';

describe('jsonl journal sink', () => {
  it('appends entries to a date-based jsonl file', async () => {
    const dir = join(tmpdir(), `infinity-jsonl-${crypto.randomUUID()}`);
    await mkdir(dir, { recursive: true });
    const sink = createJsonlJournalSink({ directory: dir });

    try {
      await sink.write({
        id: 'entry-1',
        createdAt: '2026-05-20T10:00:00.000Z',
        level: 'info',
        source: 'main',
        area: 'startup',
        event: 'app.ready',
        message: 'Ready.',
        details: {},
        payload: null,
        error: null,
      });
      await sink.flush();

      const text = await readFile(join(dir, 'infinity-chat-2026-05-20.jsonl'), 'utf8');
      expect(text.trim()).toBe(
        JSON.stringify({
          id: 'entry-1',
          createdAt: '2026-05-20T10:00:00.000Z',
          level: 'info',
          source: 'main',
          area: 'startup',
          event: 'app.ready',
          message: 'Ready.',
          details: {},
          payload: null,
          error: null,
        }),
      );
    } finally {
      await sink.dispose();
      await rm(dir, { force: true, recursive: true });
    }
  });
});
```

- [ ] **Step 3: Write journal service tests**

Create `tests/main/observability/journal-service.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createJournalService } from '@main/observability/journal-service';

describe('journal service', () => {
  it('gates by level, redacts payloads and fans out to sinks', async () => {
    const repository = { insert: vi.fn(async (input) => ({ id: 'entry-1', ...input })) };
    const sink = { write: vi.fn(), flush: vi.fn(), dispose: vi.fn() };
    const journal = createJournalService({
      level: 'info',
      repository: repository as never,
      sinks: [sink],
    });

    await journal.record({
      level: 'debug',
      source: 'provider',
      area: 'chat',
      event: 'ignored.debug',
      message: 'Ignored.',
    });
    await journal.record({
      level: 'error',
      source: 'provider',
      area: 'chat',
      event: 'provider.chat.failed',
      message: 'Provider failed.',
      payload: { apiKey: 'sk-secret', messages: [{ role: 'user', content: 'hello' }] },
    });

    expect(repository.insert).toHaveBeenCalledTimes(1);
    expect(repository.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'error',
        payload: { apiKey: '[redacted]', messages: [{ role: 'user', content: 'hello' }] },
      }),
    );
    expect(sink.write).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'error',
        payload: { apiKey: '[redacted]', messages: [{ role: 'user', content: 'hello' }] },
      }),
    );
  });
});
```

- [ ] **Step 4: Run tests to verify failure**

Run:

```powershell
npm run test -- tests/main/observability/redact.test.ts tests/main/observability/jsonl-journal-sink.test.ts tests/main/observability/journal-service.test.ts
```

Expected: FAIL because observability modules do not exist.

- [ ] **Step 5: Add paths**

Modify `src/main/db/paths.ts`:

```ts
const logsDirectoryName = 'logs';

export type LocalDataPaths = {
  readonly dataDir: string;
  readonly logsDir: string;
};

export function resolveLocalDataPaths(userDataPath: string): LocalDataPaths {
  const dataDir = join(userDataPath, dataDirectoryName);
  return {
    dataDir,
    logsDir: join(dataDir, logsDirectoryName),
  };
}

export async function ensureLocalDataPaths(userDataPath: string): Promise<LocalDataPaths> {
  const paths = resolveLocalDataPaths(userDataPath);
  await mkdir(paths.dataDir, { recursive: true });
  await mkdir(paths.logsDir, { recursive: true });
  return paths;
}
```

- [ ] **Step 6: Add journal types**

Create `src/main/observability/journal-types.ts`:

```ts
export const journalLevels = ['trace', 'debug', 'info', 'warn', 'error'] as const;
export const journalSources = [
  'main',
  'preload',
  'renderer',
  'ipc',
  'job',
  'provider',
  'file-vault',
  'qdrant',
  'db',
] as const;

export type JournalLevel = (typeof journalLevels)[number];
export type JournalSource = (typeof journalSources)[number];

export type JournalRecordInput = {
  readonly level: JournalLevel;
  readonly source: JournalSource;
  readonly area: string;
  readonly event: string;
  readonly message: string;
  readonly projectId?: string | null;
  readonly sessionId?: string | null;
  readonly fileId?: string | null;
  readonly jobId?: string | null;
  readonly providerId?: string | null;
  readonly runId?: string | null;
  readonly correlationId?: string | null;
  readonly durationMs?: number | null;
  readonly details?: unknown;
  readonly payload?: unknown | null;
  readonly error?: unknown | null;
};

export type JournalSinkEntry = Required<
  Pick<JournalRecordInput, 'level' | 'source' | 'area' | 'event' | 'message'>
> & {
  readonly id: string;
  readonly createdAt: string;
  readonly projectId?: string | null;
  readonly sessionId?: string | null;
  readonly fileId?: string | null;
  readonly jobId?: string | null;
  readonly providerId?: string | null;
  readonly runId?: string | null;
  readonly correlationId?: string | null;
  readonly durationMs?: number | null;
  readonly details: unknown;
  readonly payload: unknown | null;
  readonly error: unknown | null;
};

const levelPriority: Record<JournalLevel, number> = {
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
};

export function shouldRecordLevel(current: JournalLevel | 'off', incoming: JournalLevel): boolean {
  return current !== 'off' && levelPriority[incoming] >= levelPriority[current];
}
```

- [ ] **Step 7: Add redaction**

Create `src/main/observability/redact.ts`:

```ts
const secretKeyPattern = /api[_-]?key|authorization|bearer|token|password|secret/i;
const openAiKeyPattern = /sk-[A-Za-z0-9_-]{8,}/g;
const windowsPathPattern = /^[A-Za-z]:\\/.+/;
const postgresCredentialUrlPattern = /^postgres:\/\/[^:/?#]+:[^@]+@/i;

export function redactJournalValue(value: unknown): unknown {
  if (typeof value === 'string') {
    if (windowsPathPattern.test(value)) {
      return '[redacted-path]';
    }
    if (postgresCredentialUrlPattern.test(value)) {
      return '[redacted-url]';
    }
    return value.replace(openAiKeyPattern, '[redacted]');
  }

  if (Array.isArray(value)) {
    return value.map(redactJournalValue);
  }

  if (value !== null && typeof value === 'object') {
    const output: Record<string, unknown> = {};

    for (const [key, childValue] of Object.entries(value)) {
      output[key] = secretKeyPattern.test(key) ? '[redacted]' : redactJournalValue(childValue);
    }

    return output;
  }

  return value;
}
```

- [ ] **Step 8: Add JSONL sink**

Create `src/main/observability/jsonl-journal-sink.ts`:

```ts
import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { JournalSinkEntry } from './journal-types';

export type JsonlJournalSink = {
  readonly write: (entry: JournalSinkEntry) => Promise<void>;
  readonly flush: () => Promise<void>;
  readonly dispose: () => Promise<void>;
};

function fileNameFor(timestamp: string): string {
  return `infinity-chat-${timestamp.slice(0, 10)}.jsonl`;
}

export function createJsonlJournalSink(input: {
  readonly directory: string;
}): JsonlJournalSink {
  let chain = Promise.resolve();

  function enqueue(work: () => Promise<void>): Promise<void> {
    chain = chain.then(work, work);
    return chain;
  }

  return {
    write(entry) {
      return enqueue(async () => {
        await mkdir(input.directory, { recursive: true });
        await appendFile(
          join(input.directory, fileNameFor(entry.createdAt)),
          `${JSON.stringify(entry)}\n`,
          'utf8',
        );
      });
    },
    flush() {
      return chain;
    },
    async dispose() {
      await chain;
    },
  };
}
```

- [ ] **Step 9: Add journal service**

Create `src/main/observability/journal-service.ts`:

```ts
import { createId, nowIso } from '@main/db/ids';
import type { JournalRepository } from '@main/db/repositories';
import { redactJournalValue } from './redact';
import { shouldRecordLevel, type JournalLevel, type JournalRecordInput, type JournalSinkEntry } from './journal-types';

export type JournalSink = {
  readonly write: (entry: JournalSinkEntry) => Promise<void>;
  readonly flush?: () => Promise<void>;
  readonly dispose?: () => Promise<void>;
};

export type JournalService = {
  readonly record: (input: JournalRecordInput) => Promise<void>;
  readonly flush: () => Promise<void>;
  readonly dispose: () => Promise<void>;
};

export function createJournalService(input: {
  readonly level: JournalLevel | 'off';
  readonly repository: Pick<JournalRepository, 'insert'>;
  readonly sinks?: readonly JournalSink[];
}): JournalService {
  const sinks = input.sinks ?? [];

  return {
    async record(entryInput) {
      if (!shouldRecordLevel(input.level, entryInput.level)) {
        return;
      }

      const details = redactJournalValue(entryInput.details ?? {});
      const payload =
        entryInput.payload === undefined ? null : redactJournalValue(entryInput.payload);
      const error = entryInput.error === undefined ? null : redactJournalValue(entryInput.error);
      const row = await input.repository.insert({
        ...entryInput,
        details,
        payload,
        error,
      });
      const entry: JournalSinkEntry = {
        id: row.id ?? createId(),
        createdAt: String(row.created_at ?? nowIso()),
        level: entryInput.level,
        source: entryInput.source,
        area: entryInput.area,
        event: entryInput.event,
        message: entryInput.message,
        projectId: entryInput.projectId ?? null,
        sessionId: entryInput.sessionId ?? null,
        fileId: entryInput.fileId ?? null,
        jobId: entryInput.jobId ?? null,
        providerId: entryInput.providerId ?? null,
        runId: entryInput.runId ?? null,
        correlationId: entryInput.correlationId ?? null,
        durationMs: entryInput.durationMs ?? null,
        details,
        payload,
        error,
      };

      await Promise.all(sinks.map((sink) => sink.write(entry)));
    },
    async flush() {
      await Promise.all(sinks.map((sink) => sink.flush?.()));
    },
    async dispose() {
      await Promise.all(sinks.map((sink) => sink.dispose?.()));
    },
  };
}
```

- [ ] **Step 10: Construct service in backend services**

Modify `src/main/services/index.ts`:

```ts
import { createJsonlJournalSink } from '@main/observability/jsonl-journal-sink';
import { createJournalService, type JournalService } from '@main/observability/journal-service';
import type { JournalLevel } from '@main/observability/journal-types';

function resolveJournalLevel(): JournalLevel | 'off' {
  const value = process.env.INFINITY_JOURNAL_LEVEL;
  if (value === 'trace' || value === 'debug' || value === 'info' || value === 'warn' || value === 'error' || value === 'off') {
    return value;
  }
  return process.env.NODE_ENV === 'production' ? 'info' : 'debug';
}

// inside createBackendServices
const journal = createJournalService({
  level: resolveJournalLevel(),
  repository: repositories.journal,
  sinks: [
    createJsonlJournalSink({
      directory:
        process.env.NODE_ENV === 'production'
          ? paths.logsDir
          : join(process.cwd(), 'logs', 'journal'),
    }),
  ],
});

return {
  // existing services...
  journal,
};
```

Also add `journal: JournalService` to `BackendServices`.

- [ ] **Step 11: Run observability tests**

Run:

```powershell
npm run test -- tests/main/observability/redact.test.ts tests/main/observability/jsonl-journal-sink.test.ts tests/main/observability/journal-service.test.ts
npm run typecheck
```

Expected: PASS.

- [ ] **Step 12: Commit core observability service**

Run:

```powershell
git add src/main/db/paths.ts src/main/observability src/main/services/index.ts tests/main/observability
git commit -m "feat: add journal service and jsonl mirror"
```

## Task 3: Shared IPC Contracts, Preload Bridge And Journal Service Methods

**Files:**

- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/observability/journal-service.ts`
- Modify: `src/main/services/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Test: `tests/shared/ipc-contracts.test.ts`
- Test: `tests/preload/domain-api.test.ts`
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`

- [ ] **Step 1: Write IPC contract tests**

Add to `tests/shared/ipc-contracts.test.ts`:

```ts
it('validates journal list and clear contracts with payload support', () => {
  expect(isIpcChannel('journal:list')).toBe(true);
  expect(isIpcChannel('journal:clear')).toBe(true);

  const output = ipcContracts['journal:list'].output.parse({
    entries: [
      {
        id: 'entry-1',
        createdAt: '2026-05-20T10:00:00.000Z',
        level: 'debug',
        source: 'provider',
        area: 'chat',
        event: 'provider.chat.request',
        message: 'Sending request.',
        projectId: 'project-1',
        sessionId: 'session-1',
        fileId: null,
        jobId: null,
        providerId: 'provider-1',
        runId: 'run-1',
        correlationId: 'corr-1',
        durationMs: 12,
        details: { model: 'local-model' },
        payload: { messages: [{ role: 'user', content: 'hello' }] },
        error: null,
      },
    ],
    nextCursor: null,
  });

  expect(output.entries[0]?.payload).toEqual({
    messages: [{ role: 'user', content: 'hello' }],
  });
  expect(JSON.stringify(output)).not.toContain('Authorization');
});
```

- [ ] **Step 2: Write preload mapping test**

Add to `tests/preload/domain-api.test.ts`:

```ts
await bridge.journal.list({ levels: ['error'], limit: 50 });
await bridge.journal.clear({ olderThan: '2026-05-20T00:00:00.000Z' });

expect(electronMock.invoke).toHaveBeenCalledWith('journal:list', {
  levels: ['error'],
  limit: 50,
});
expect(electronMock.invoke).toHaveBeenCalledWith('journal:clear', {
  olderThan: '2026-05-20T00:00:00.000Z',
});
```

- [ ] **Step 3: Write IPC handler tests**

Add to `tests/main/ipc/register-ipc-handlers.test.ts`:

```ts
it('routes journal list and clear requests through the journal service', async () => {
  const mock = createIpcMainMock();
  const services = createServicesMock();
  registerIpcHandlers(mock.ipcMain, services);

  await mock.handlers.get('journal:list')?.({}, { levels: ['error'], limit: 20 });
  await mock.handlers.get('journal:clear')?.({}, { olderThan: '2026-05-20T00:00:00.000Z' });

  expect(services.journal.list).toHaveBeenCalledWith({ levels: ['error'], limit: 20 });
  expect(services.journal.clear).toHaveBeenCalledWith({
    olderThan: '2026-05-20T00:00:00.000Z',
  });
});
```

Update `createServicesMock()`:

```ts
journal: {
  record: vi.fn(),
  list: vi.fn().mockResolvedValue({ entries: [], nextCursor: null }),
  clear: vi.fn().mockResolvedValue({ deletedCount: 0 }),
  flush: vi.fn(),
  dispose: vi.fn(),
},
```

- [ ] **Step 4: Run tests to verify failure**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: FAIL because journal contracts and bridge are missing.

- [ ] **Step 5: Add shared schemas and channels**

Modify `src/shared/ipc/contracts.ts`:

```ts
export const journalLevelSchema = z.enum(['trace', 'debug', 'info', 'warn', 'error']);
export const journalSourceSchema = z.enum([
  'main',
  'preload',
  'renderer',
  'ipc',
  'job',
  'provider',
  'file-vault',
  'qdrant',
  'db',
]);

export const journalEntryDtoSchema = z
  .object({
    id: entityIdSchema,
    createdAt: isoTimestampSchema,
    level: journalLevelSchema,
    source: journalSourceSchema,
    area: nonEmptyTextSchema,
    event: nonEmptyTextSchema,
    message: nonEmptyTextSchema,
    projectId: entityIdSchema.nullable(),
    sessionId: entityIdSchema.nullable(),
    fileId: entityIdSchema.nullable(),
    jobId: entityIdSchema.nullable(),
    providerId: entityIdSchema.nullable(),
    runId: entityIdSchema.nullable(),
    correlationId: entityIdSchema.nullable(),
    durationMs: z.number().int().nonnegative().nullable(),
    details: jsonValueSchema,
    payload: jsonValueSchema.nullable(),
    error: jsonValueSchema.nullable(),
  })
  .strict();

export const listJournalEntriesInputSchema = z
  .object({
    levels: z.array(journalLevelSchema).optional(),
    areas: z.array(nonEmptyTextSchema).optional(),
    sources: z.array(journalSourceSchema).optional(),
    runId: entityIdSchema.optional(),
    projectId: entityIdSchema.optional(),
    sessionId: entityIdSchema.optional(),
    query: z.string().trim().min(1).max(200).optional(),
    since: isoTimestampSchema.optional(),
    until: isoTimestampSchema.optional(),
    limit: z.number().int().min(1).max(500).default(100),
  })
  .strict();

export const listJournalEntriesResultSchema = z
  .object({
    entries: z.array(journalEntryDtoSchema),
    nextCursor: isoTimestampSchema.nullable(),
  })
  .strict();

export const clearJournalEntriesInputSchema = z
  .object({
    levels: z.array(journalLevelSchema).optional(),
    olderThan: isoTimestampSchema.optional(),
  })
  .strict();

export const clearJournalEntriesResultSchema = z
  .object({
    deletedCount: z.number().int().nonnegative(),
  })
  .strict();
```

Add channels:

```ts
'journal:list': {
  input: listJournalEntriesInputSchema,
  output: listJournalEntriesResultSchema,
},
'journal:clear': {
  input: clearJournalEntriesInputSchema,
  output: clearJournalEntriesResultSchema,
},
```

- [ ] **Step 6: Add service list/clear methods**

Extend `JournalService` in `src/main/observability/journal-service.ts`:

```ts
readonly list: (input: ListJournalEntriesInput) => Promise<{
  readonly entries: readonly JournalEntryDto[];
  readonly nextCursor: string | null;
}>;
readonly clear: (input: ClearJournalEntriesInput) => Promise<{ readonly deletedCount: number }>;
```

Map rows to DTO with `createdAt: String(row.created_at)`, `details: row.details_json`, `payload: row.payload_json`, `error: row.error_json`.

- [ ] **Step 7: Add bridge types and preload**

Modify `src/shared/lib/electron-api.ts`:

```ts
export type JournalBridge = {
  readonly list: (input: IpcRequest<'journal:list'>) => Promise<IpcResponse<'journal:list'>>;
  readonly clear: (input: IpcRequest<'journal:clear'>) => Promise<IpcResponse<'journal:clear'>>;
};

export type ElectronBridge = {
  // existing bridges...
  readonly journal: JournalBridge;
};
```

Modify `src/preload/index.ts`:

```ts
journal: {
  list: (input) => invokeDomain('journal:list', input),
  clear: (input) => invokeDomain('journal:clear', input),
},
```

- [ ] **Step 8: Add IPC handlers**

Modify `src/main/ipc/register-ipc-handlers.ts`:

```ts
'journal:list': async (payload) =>
  ok(await services.journal.list(ipcContracts['journal:list'].input.parse(payload))),
'journal:clear': async (payload) =>
  ok(await services.journal.clear(ipcContracts['journal:clear'].input.parse(payload))),
```

- [ ] **Step 9: Run boundary tests**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
npm run typecheck
```

Expected: PASS.

- [ ] **Step 10: Commit IPC journal API**

Run:

```powershell
git add src/shared/ipc/contracts.ts src/shared/lib/electron-api.ts src/preload/index.ts src/main/observability/journal-service.ts src/main/services/index.ts src/main/ipc/register-ipc-handlers.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
git commit -m "feat: expose observability journal ipc"
```

## Task 4: Instrument IPC, Backend Lifecycle, Files/RAG And Chat Payloads

**Files:**

- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Modify: `src/main/backend.ts`
- Modify: `src/main/services/chat-runtime-service.ts`
- Modify: `src/main/providers/provider-errors.ts`
- Modify: `src/main/providers/openai-compatible-adapter.ts`
- Modify: `src/main/services/index.ts`
- Modify: `src/main/files/file-ingestion-pipeline.ts`
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`
- Test: `tests/main/services/chat-runtime-service.test.ts`
- Test: `tests/main/providers/openai-compatible-adapter.test.ts`
- Test: `tests/main/files/file-ingestion-pipeline.test.ts`

- [ ] **Step 1: Write IPC instrumentation test**

Add to `tests/main/ipc/register-ipc-handlers.test.ts`:

```ts
it('records IPC failures without logging journal channel recursion', async () => {
  const mock = createIpcMainMock();
  const services = createServicesMock();
  services.projects.list.mockRejectedValueOnce(new Error('db down'));
  registerIpcHandlers(mock.ipcMain, services);

  await mock.handlers.get('projects:list')?.({}, undefined);
  await mock.handlers.get('journal:list')?.({}, { limit: 10 });

  expect(services.journal.record).toHaveBeenCalledWith(
    expect.objectContaining({
      level: 'error',
      source: 'ipc',
      area: 'ipc',
      event: 'ipc.projects:list.failed',
      message: 'IPC handler failed.',
      error: expect.objectContaining({ message: 'db down' }),
    }),
  );
  expect(services.journal.record).not.toHaveBeenCalledWith(
    expect.objectContaining({ event: 'ipc.journal:list.failed' }),
  );
});
```

- [ ] **Step 2: Write chat payload tracing test**

Add to `tests/main/services/chat-runtime-service.test.ts`:

```ts
it('records provider request and response payloads for local model debugging', async () => {
  const journal = {
    record: vi.fn(),
  };
  const service = createChatRuntimeService(repositories, adapterRegistry, { journal: journal as never });

  await service.sendMessage(
    { projectId: 'project-1', sessionId: 'session-1', content: 'Почему нет ответа?' },
    vi.fn(),
  );

  expect(journal.record).toHaveBeenCalledWith(
    expect.objectContaining({
      level: 'debug',
      source: 'provider',
      area: 'chat',
      event: 'provider.chat.request',
      payload: expect.objectContaining({
        messages: expect.arrayContaining([
          expect.objectContaining({ role: 'user', content: 'Почему нет ответа?' }),
        ]),
      }),
    }),
  );
  expect(journal.record).toHaveBeenCalledWith(
    expect.objectContaining({
      level: 'debug',
      source: 'provider',
      area: 'chat',
      event: 'provider.chat.response',
      payload: expect.objectContaining({
        content: expect.any(String),
      }),
    }),
  );
});
```

Use the existing fixture style in the file. If its helper constructs `createChatRuntimeService` directly, add optional third argument:

```ts
type ChatRuntimeServiceOptions = {
  readonly journal?: Pick<JournalService, 'record'>;
};
```

- [ ] **Step 3: Write provider error details test**

Add to `tests/main/providers/openai-compatible-adapter.test.ts`:

```ts
it('attaches redacted provider response details to errors', async () => {
  const adapter = createOpenAiCompatibleAdapter({
    fetch: vi.fn(async () =>
      Response.json(
        { error: { message: 'bad key sk-secret-123', detail: { raw: 'failed' } } },
        { status: 401 },
      ),
    ),
  });

  await expect(
    Array.fromAsync(
      adapter.streamChat({
        providerId: 'provider-1',
        model: 'local-model',
        messages: [{ role: 'user', content: 'hello' }],
        settings: {
          baseUrl: 'http://127.0.0.1:1234/v1',
          apiKey: 'sk-secret-123',
          timeoutMs: 1000,
        },
        signal: new AbortController().signal,
      }),
    ),
  ).rejects.toMatchObject({
    code: 'provider_auth',
    details: expect.objectContaining({
      status: 401,
      body: expect.objectContaining({
        error: expect.objectContaining({ message: 'bad key [redacted]' }),
      }),
    }),
  });
});
```

- [ ] **Step 4: Run tests to verify failure**

Run:

```powershell
npm run test -- tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/providers/openai-compatible-adapter.test.ts
```

Expected: FAIL because instrumentation is not wired.

- [ ] **Step 5: Instrument IPC handler wrapper**

Modify `src/main/ipc/register-ipc-handlers.ts`:

```ts
function shouldLogIpcChannel(channel: IpcChannel): boolean {
  return !channel.startsWith('journal:');
}

// inside ipcMain.handle wrapper:
const startedAt = performance.now();
try {
  const envelope = await handlers[channel](payload, event as IpcEventLike);
  if (shouldLogIpcChannel(channel)) {
    await services.journal.record({
      level: 'trace',
      source: 'ipc',
      area: 'ipc',
      event: `ipc.${channel}.succeeded`,
      message: 'IPC handler succeeded.',
      correlationId,
      durationMs: Math.round(performance.now() - startedAt),
      details: { channel },
    });
  }
  // existing output validation
} catch (error) {
  if (shouldLogIpcChannel(channel)) {
    await services.journal.record({
      level: 'error',
      source: 'ipc',
      area: 'ipc',
      event: `ipc.${channel}.failed`,
      message: 'IPC handler failed.',
      correlationId,
      durationMs: Math.round(performance.now() - startedAt),
      details: { channel },
      error: serializeUnknownError(error),
    });
  }
  // existing error envelope
}
```

Add helper:

```ts
function serializeUnknownError(error: unknown): unknown {
  if (error instanceof Error) {
    return { name: error.name, message: error.message, stack: error.stack };
  }
  return { message: String(error) };
}
```

- [ ] **Step 6: Instrument chat runtime**

Modify `src/main/services/chat-runtime-service.ts`:

```ts
export type ChatRuntimeServiceOptions = {
  readonly journal?: Pick<JournalService, 'record'>;
};

export function createChatRuntimeService(
  repositories: Repositories,
  adapterRegistry: ProviderAdapterRegistry,
  options: ChatRuntimeServiceOptions = {},
): ChatRuntimeService {
  // ...
}
```

After assembling `messages`, before `adapter.streamChat`:

```ts
await options.journal?.record({
  level: 'debug',
  source: 'provider',
  area: 'chat',
  event: 'provider.chat.request',
  message: 'Sending chat completion request.',
  projectId: project.id,
  sessionId: session.id,
  providerId: provider.id,
  runId,
  details: {
    providerKind: provider.kind,
    modelId: chatModel.id,
    modelName: chatModel.name,
    messageCount: messages.length,
  },
  payload: {
    model: chatModel.name,
    messages,
    settings: decodeJson<JsonValue>(provider.settings_json),
  },
});
```

After successful response:

```ts
await options.journal?.record({
  level: 'debug',
  source: 'provider',
  area: 'chat',
  event: 'provider.chat.response',
  message: 'Received chat completion response.',
  projectId: project.id,
  sessionId: session.id,
  providerId: provider.id,
  runId,
  details: { contentLength: content.length },
  payload: { content },
});
```

In catch:

```ts
await options.journal?.record({
  level: 'error',
  source: 'provider',
  area: 'chat',
  event: 'provider.chat.failed',
  message: 'Provider chat request failed.',
  projectId: project.id,
  sessionId: session.id,
  providerId: provider.id,
  runId,
  details: { contentLength: content.length },
  payload: { partialContent: content },
  error: error instanceof Error ? { name: error.name, message: error.message, stack: error.stack } : { message: String(error) },
});
```

- [ ] **Step 7: Pass journal into chat runtime**

Modify `src/main/services/index.ts`:

```ts
chatRuntime: createChatRuntimeService(repositories, providerAdapters, { journal }),
```

- [ ] **Step 8: Enrich provider errors**

Modify `src/main/providers/provider-errors.ts`:

```ts
export class ProviderError extends Error {
  readonly details: unknown;
  constructor(input: {
    readonly code: ProviderErrorCode;
    readonly message: string;
    readonly retryable?: boolean;
    readonly status?: number;
    readonly details?: unknown;
  }) {
    super(input.message);
    this.details = input.details ?? null;
    // existing fields
  }
}
```

Modify `throwForProviderResponse` in `src/main/providers/openai-compatible-adapter.ts` to capture redacted body:

```ts
let body: unknown = null;
try {
  body = await response.json();
  const payload = body as { error?: { message?: string } };
  message = payload.error?.message ? sanitizeProviderMessage(payload.error.message) : message;
  body = redactJournalValue(body);
} catch {
  message = `Provider returned HTTP ${response.status}.`;
}

throw new ProviderError({
  code: 'provider_auth',
  message,
  status: response.status,
  details: { status: response.status, body },
});
```

- [ ] **Step 9: Instrument backend lifecycle and runner**

Modify `src/main/backend.ts` after migrations:

```ts
await services.journal.record({
  level: 'info',
  source: 'main',
  area: 'startup',
  event: 'backend.ready',
  message: 'Backend initialized.',
});
```

In `dispose`:

```ts
await services.journal.record({
  level: 'info',
  source: 'main',
  area: 'shutdown',
  event: 'backend.dispose',
  message: 'Backend dispose started.',
});
services.fileIngestionRunner?.stop();
await services.journal.flush();
await services.journal.dispose();
await db.destroy();
```

Modify file ingestion runner `onError` in `src/main/services/index.ts`:

```ts
onError: (error) => {
  void journal.record({
    level: 'error',
    source: 'job',
    area: 'rag',
    event: 'file.ingestion.runner.failed',
    message: 'File ingestion runner failed.',
    error: serializeUnknownError(error),
  });
},
```

- [ ] **Step 10: Run instrumentation tests**

Run:

```powershell
npm run test -- tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/providers/openai-compatible-adapter.test.ts tests/main/files/file-ingestion-pipeline.test.ts
npm run typecheck
```

Expected: PASS.

- [ ] **Step 11: Commit instrumentation**

Run:

```powershell
git add src/main/ipc/register-ipc-handlers.ts src/main/backend.ts src/main/services/chat-runtime-service.ts src/main/providers/provider-errors.ts src/main/providers/openai-compatible-adapter.ts src/main/services/index.ts src/main/files/file-ingestion-pipeline.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/providers/openai-compatible-adapter.test.ts tests/main/files/file-ingestion-pipeline.test.ts
git commit -m "feat: record runtime journal events"
```

## Task 5: Journal Overlay UI

**Files:**

- Create: `src/features/journal/journal-query-keys.ts`
- Create: `src/features/journal/journal-filter-model.ts`
- Create: `src/features/journal/JournalOverlay.tsx`
- Create: `src/features/journal/JournalOverlay.module.css`
- Create: `src/features/journal/index.ts`
- Modify: `src/app/state/ui-store.ts`
- Modify: `src/app/shell/TitleBar.tsx`
- Modify: `src/app/shell/TitleBar.module.css`
- Modify: `src/app/shell/AppShell.tsx`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/journal-filter-model.test.ts`
- Test: `tests/app/journal-overlay.test.tsx`
- Test: `tests/app/shell.test.tsx`

- [ ] **Step 1: Write filter model tests**

Create `tests/app/journal-filter-model.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { buildJournalListInput, formatJournalTimestamp } from '@features/journal';

describe('journal filter model', () => {
  it('builds compact IPC filters', () => {
    expect(
      buildJournalListInput({
        level: 'error',
        area: 'chat',
        query: 'provider',
        since: '2026-05-20T10:00',
        until: '',
      }),
    ).toEqual({
      levels: ['error'],
      areas: ['chat'],
      query: 'provider',
      since: '2026-05-20T10:00:00.000Z',
      limit: 100,
    });
  });

  it('formats timestamps for journal rows', () => {
    expect(formatJournalTimestamp('2026-05-20T10:30:00.000Z')).toContain('20.05');
  });
});
```

- [ ] **Step 2: Write overlay test**

Create `tests/app/journal-overlay.test.tsx`:

```tsx
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { JournalOverlay } from '@features/journal';

function renderOverlay() {
  return render(
    <QueryClientProvider client={createInfinityQueryClient()}>
      <JournalOverlay onClose={vi.fn()} />
    </QueryClientProvider>,
  );
}

describe('JournalOverlay', () => {
  it('lists entries, filters and clears the journal', async () => {
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        journal: {
          list: vi.fn(async () => ({
            entries: [
              {
                id: 'entry-1',
                createdAt: '2026-05-20T10:00:00.000Z',
                level: 'error',
                source: 'provider',
                area: 'chat',
                event: 'provider.chat.failed',
                message: 'Provider failed.',
                projectId: null,
                sessionId: null,
                fileId: null,
                jobId: null,
                providerId: 'provider-1',
                runId: 'run-1',
                correlationId: null,
                durationMs: 55,
                details: { model: 'local-model' },
                payload: { messages: [{ role: 'user', content: 'hello' }] },
                error: { message: 'bad response' },
              },
            ],
            nextCursor: null,
          })),
          clear: vi.fn(async () => ({ deletedCount: 1 })),
        },
      },
    });

    renderOverlay();

    expect(await screen.findByText('provider.chat.failed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Payload' }));
    expect(screen.getByText(/hello/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Уровень'), { target: { value: 'error' } });
    await waitFor(() => {
      expect(window.infinity.journal.list).toHaveBeenCalledWith(
        expect.objectContaining({ levels: ['error'] }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Очистить журнал' }));
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить очистку' }));

    await waitFor(() => {
      expect(window.infinity.journal.clear).toHaveBeenCalledWith({});
    });
  });
});
```

- [ ] **Step 3: Write shell test**

Modify `tests/app/shell.test.tsx`:

```ts
expect(screen.getByRole('button', { name: 'Открыть журнал' })).toBeInTheDocument();
fireEvent.click(screen.getByRole('button', { name: 'Открыть журнал' }));
expect(await screen.findByRole('dialog', { name: 'Журнал' })).toBeInTheDocument();
```

- [ ] **Step 4: Run UI tests to verify failure**

Run:

```powershell
npm run test -- tests/app/journal-filter-model.test.ts tests/app/journal-overlay.test.tsx tests/app/shell.test.tsx
```

Expected: FAIL because journal UI does not exist.

- [ ] **Step 5: Add app overlay key**

Modify `src/app/state/ui-store.ts`:

```ts
export type UiOverlay =
  | 'backgroundJobs'
  | 'commandPalette'
  | 'files'
  | 'health'
  | 'journal'
  | 'memory'
  | 'search'
  | 'settings';
```

- [ ] **Step 6: Add journal query keys and filter model**

Create `src/features/journal/journal-query-keys.ts`:

```ts
import type { IpcRequest } from '@shared/ipc';

export const journalQueryKeys = {
  entries: (input: IpcRequest<'journal:list'>) => ['journal', 'entries', input] as const,
};
```

Create `src/features/journal/journal-filter-model.ts` with `buildJournalListInput()` and `formatJournalTimestamp()`.

- [ ] **Step 7: Add overlay component**

Create `src/features/journal/JournalOverlay.tsx`:

- Use `useQuery` for `window.infinity.journal.list(input)`.
- Use `useMutation` for `window.infinity.journal.clear(input)`.
- Render `ModalSurface` with:
  - title `Журнал`;
  - close icon;
  - filters for level, area, date since/until, text query;
  - clear button and confirmation state;
  - list rows with `createdAt`, `level`, `area`, `event`, `message`, ids;
  - details and payload toggle buttons.
- Payload is shown in `<pre>` and only after user click.
- Do not show secrets after redaction.

- [ ] **Step 8: Add overlay styles**

Create `src/features/journal/JournalOverlay.module.css` using the existing modal patterns from search/files overlay. Keep it dense and operational: no cards inside cards, no hero.

- [ ] **Step 9: Export feature**

Create `src/features/journal/index.ts`:

```ts
export { JournalOverlay } from './JournalOverlay';
export { buildJournalListInput, formatJournalTimestamp } from './journal-filter-model';
export { journalQueryKeys } from './journal-query-keys';
```

- [ ] **Step 10: Wire title bar and shell**

Modify `src/app/shell/TitleBar.tsx`:

```ts
import { BookOpenText } from 'lucide-react';
import { useUiStore } from '@app/state';

const openOverlay = useUiStore((state) => state.openOverlay);

<IconButton
  className={styles.journalButton}
  label={t('titleBar.openJournal')}
  onClick={() => openOverlay('journal')}
>
  <BookOpenText size={17} aria-hidden="true" />
</IconButton>
```

Place it next to the current health link in `leftCluster`.

Modify `src/app/shell/AppShell.tsx`:

```tsx
const activeOverlay = useUiStore(selectActiveOverlay);
const closeOverlay = useUiStore((state) => state.closeOverlay);

{activeOverlay === 'journal' ? <JournalOverlay onClose={closeOverlay} /> : null}
```

- [ ] **Step 11: Add i18n copy**

Modify `src/shared/i18n/resources.ts`:

```ts
titleBar: {
  openJournal: 'Открыть журнал',
}
journal: {
  title: 'Журнал',
  close: 'Закрыть журнал',
  level: 'Уровень',
  area: 'Область',
  query: 'Поиск',
  since: 'С даты',
  until: 'До даты',
  all: 'Все',
  loading: 'Загружаем журнал...',
  empty: 'Записей пока нет',
  loadError: 'Не удалось загрузить журнал.',
  clear: 'Очистить журнал',
  confirmClear: 'Подтвердить очистку',
  details: 'Details',
  payload: 'Payload',
  error: 'Error',
}
```

- [ ] **Step 12: Run UI tests**

Run:

```powershell
npm run test -- tests/app/journal-filter-model.test.ts tests/app/journal-overlay.test.tsx tests/app/shell.test.tsx
npm run typecheck
```

Expected: PASS.

- [ ] **Step 13: Commit journal UI**

Run:

```powershell
git add src/features/journal src/app/state/ui-store.ts src/app/shell/TitleBar.tsx src/app/shell/TitleBar.module.css src/app/shell/AppShell.tsx src/shared/i18n/resources.ts tests/app/journal-filter-model.test.ts tests/app/journal-overlay.test.tsx tests/app/shell.test.tsx
git commit -m "feat: add observability journal overlay"
```

## Task 6: Developer Journal CLI

**Files:**

- Create: `scripts/journal.mjs`
- Modify: `package.json`
- Test: `tests/main/observability/journal-cli.test.ts`

- [ ] **Step 1: Write CLI formatter tests**

Create `tests/main/observability/journal-cli.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { formatCompactEntry, parseDuration } from '../../../scripts/journal.mjs';

describe('journal cli helpers', () => {
  it('formats compact entries without payload by default', () => {
    expect(
      formatCompactEntry({
        created_at: '2026-05-20T10:00:00.000Z',
        level: 'error',
        area: 'chat',
        event: 'provider.chat.failed',
        message: 'Provider failed.',
        run_id: 'run-1',
        payload_json: { messages: [{ role: 'user', content: 'hello' }] },
      }),
    ).toBe('2026-05-20T10:00:00.000Z error chat provider.chat.failed run=run-1 Provider failed.');
  });

  it('parses relative durations', () => {
    expect(parseDuration('1h')).toBe(60 * 60 * 1000);
    expect(parseDuration('7d')).toBe(7 * 24 * 60 * 60 * 1000);
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run:

```powershell
npm run test -- tests/main/observability/journal-cli.test.ts
```

Expected: FAIL because `scripts/journal.mjs` does not exist.

- [ ] **Step 3: Add CLI script**

Create `scripts/journal.mjs`:

```js
import pg from 'pg';

export function parseDuration(value) {
  const match = /^(\d+)(m|h|d)$/.exec(value);
  if (!match) throw new Error(`Invalid duration: ${value}`);
  const amount = Number(match[1]);
  const unit = match[2];
  return amount * (unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : 86_400_000);
}

export function formatCompactEntry(entry) {
  const run = entry.run_id ? ` run=${entry.run_id}` : '';
  return `${new Date(entry.created_at).toISOString()} ${entry.level} ${entry.area} ${entry.event}${run} ${entry.message}`;
}

function getConfig() {
  return {
    host: process.env.INFINITY_POSTGRES_HOST ?? '127.0.0.1',
    port: Number.parseInt(process.env.INFINITY_POSTGRES_PORT ?? '17001', 10),
    database: process.env.INFINITY_POSTGRES_DB ?? 'infinity_chat',
    user: process.env.INFINITY_POSTGRES_USER ?? 'infinity',
    password: process.env.INFINITY_POSTGRES_PASSWORD ?? 'infinity_dev',
  };
}

function parseArgs(argv) {
  const [command = 'tail', ...rest] = argv;
  const options = { command, limit: 50, includePayload: false, format: 'compact' };
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index];
    if (arg === '--include-payload') options.includePayload = true;
    else if (arg === '--limit') options.limit = Number(rest[++index]);
    else if (arg === '--level') options.level = rest[++index];
    else if (arg === '--area') options.area = rest[++index];
    else if (arg === '--run') options.runId = rest[++index];
    else if (arg === '--since') options.since = rest[++index];
    else if (arg === '--older-than') options.olderThan = rest[++index];
    else if (arg === '--format') options.format = rest[++index];
  }
  return options;
}

async function query(options) {
  const pool = new pg.Pool(getConfig());
  try {
    const where = [];
    const values = [];
    function add(sql, value) {
      values.push(value);
      where.push(sql.replace('?', `$${values.length}`));
    }
    if (options.level) add('level = ?', options.level);
    if (options.area) add('area = ?', options.area);
    if (options.runId) add('run_id = ?', options.runId);
    if (options.since) {
      const since =
        /^\d+[mhd]$/.test(options.since)
          ? new Date(Date.now() - parseDuration(options.since)).toISOString()
          : options.since;
      add('created_at >= ?', since);
    }
    values.push(options.limit);
    const result = await pool.query(
      `SELECT * FROM app_journal_entries ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT $${values.length}`,
      values,
    );
    return result.rows;
  } finally {
    await pool.end();
  }
}

async function clear(options) {
  const pool = new pg.Pool(getConfig());
  try {
    if (!options.olderThan) throw new Error('clear requires --older-than');
    const olderThan = new Date(Date.now() - parseDuration(options.olderThan)).toISOString();
    const result = await pool.query('DELETE FROM app_journal_entries WHERE created_at < $1', [
      olderThan,
    ]);
    console.log(`Deleted ${result.rowCount} journal entries.`);
  } finally {
    await pool.end();
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.command === 'clear') {
    await clear(options);
    return;
  }
  const rows = await query(options);
  for (const row of rows) {
    if (options.format === 'jsonl') {
      console.log(JSON.stringify(row));
      continue;
    }
    console.log(formatCompactEntry(row));
    if (options.includePayload && row.payload_json !== null) {
      console.log(JSON.stringify(row.payload_json, null, 2));
    }
  }
}

if (import.meta.url === `file://${process.argv[1]?.replaceAll('\\', '/')}`) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
```

- [ ] **Step 4: Add package scripts**

Modify `package.json`:

```json
"journal": "node scripts/journal.mjs",
"journal:tail": "node scripts/journal.mjs tail",
"journal:query": "node scripts/journal.mjs query",
"journal:dump": "node scripts/journal.mjs dump",
"journal:clear": "node scripts/journal.mjs clear"
```

- [ ] **Step 5: Run CLI tests**

Run:

```powershell
npm run test -- tests/main/observability/journal-cli.test.ts
npm run journal:tail -- --limit 5
```

Expected: tests PASS; tail command prints compact rows or nothing if table is empty.

- [ ] **Step 6: Commit CLI**

Run:

```powershell
git add scripts/journal.mjs package.json tests/main/observability/journal-cli.test.ts
git commit -m "feat: add journal diagnostic cli"
```

## Task 7: Verification, Scans And Documentation Notes

**Files:**

- Verify: `src/main/observability`
- Verify: `src/main/services`
- Verify: `src/main/providers`
- Verify: `src/shared/ipc`
- Verify: `src/features/journal`
- Verify: `scripts/journal.mjs`

- [ ] **Step 1: Run targeted journal suite**

Run:

```powershell
npm run test -- tests/main/db/journal-repository.test.ts tests/main/observability/redact.test.ts tests/main/observability/jsonl-journal-sink.test.ts tests/main/observability/journal-service.test.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/providers/openai-compatible-adapter.test.ts tests/app/journal-filter-model.test.ts tests/app/journal-overlay.test.tsx tests/app/shell.test.tsx tests/main/observability/journal-cli.test.ts
```

Expected: PASS.

- [ ] **Step 2: Run full quality gates**

Run:

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
```

Expected: all PASS.

- [ ] **Step 3: Scan renderer for forbidden imports**

Run:

```powershell
$pattern = "from ['""](electron|node:|@main/)|ipcRenderer|from ['""].*(kysely|pg|qdrant)"
$files = Get-ChildItem -Path src\app,src\features,src\shared -Recurse -File -Include *.ts,*.tsx
foreach ($file in $files) {
  $content = Get-Content -Raw -Encoding UTF8 $file.FullName
  if ($content -cmatch $pattern) {
    $file.FullName
  }
}
```

Expected: no output.

- [ ] **Step 4: Scan public journal DTOs for secrets**

Run:

```powershell
$pattern = "Authorization|Bearer |INFINITY_FILE_VAULT_TOKEN|postgres://.*:.*@|sk-[A-Za-z0-9_-]{8,}"
$files = Get-ChildItem -Path src\shared,src\preload,src\features -Recurse -File -Include *.ts,*.tsx
foreach ($file in $files) {
  $content = Get-Content -Raw -Encoding UTF8 $file.FullName
  if ($content -cmatch $pattern) {
    $file.FullName
  }
}
```

Expected: no production renderer/preload/shared code embeds secrets or secret-like examples. Tests may contain fake secret fixtures outside this scan.

- [ ] **Step 5: Manual dev verification**

Run:

```powershell
npm run docker:dev:up
npm run dev
```

Manual checks:

- Open the app and click the journal icon near the health indicator.
- Confirm modal title is `Журнал`.
- Send a chat message to a local OpenAI-compatible provider.
- Open journal and find `provider.chat.request` and `provider.chat.response`.
- Expand `Payload`; verify messages and assistant content are present.
- Verify API key and Authorization headers are redacted.
- Trigger a provider failure by selecting a bad local model or stopping local provider.
- Verify journal shows `provider.chat.failed`.
- Run:

```powershell
npm run journal:query -- --run <runId> --include-payload
```

- Verify CLI prints compact rows and payload only when `--include-payload` is provided.
- Check `logs\journal\infinity-chat-YYYY-MM-DD.jsonl` exists in dev.
- Use UI clear action and verify entries disappear from the overlay.

- [ ] **Step 6: Commit verification fixes**

If verification required fixes, run:

```powershell
git status --short
git add src tests scripts package.json migrations 00plans
git commit -m "test: verify observability journal"
```

If there are no changes, leave the worktree clean.

## Acceptance Checklist

- [ ] Postgres journal table stores structured entries with indexes for time, level, area, project/session and run id.
- [ ] JSONL mirror writes valid newline-delimited JSON.
- [ ] Dev JSONL path is under project `logs/journal`.
- [ ] Prod JSONL path is under local app data logs directory.
- [ ] Journal level defaults to `debug` in dev and `info` in prod.
- [ ] `INFINITY_JOURNAL_LEVEL` can set `trace`, `debug`, `info`, `warn`, `error` or `off`.
- [ ] LLM request messages are captured in payload traces.
- [ ] Final assistant response content is captured in payload traces.
- [ ] Provider errors include status/body details when available.
- [ ] API keys, tokens, Authorization headers and credential URLs are redacted.
- [ ] Renderer reads journal entries only through typed IPC.
- [ ] Renderer does not import Electron, Node, Kysely, Postgres, Qdrant or file-vault clients.
- [ ] Journal UI opens from title bar near health indicator.
- [ ] Journal UI supports level, area, date and text filters.
- [ ] Journal UI can clear entries with confirmation.
- [ ] Payload/details/error content is collapsed until explicitly opened.
- [ ] CLI can query compact logs by level, area, run id and relative time.
- [ ] CLI shows payload only when `--include-payload` is passed.
- [ ] `npm run typecheck` passes.
- [ ] `npm run lint` passes.
- [ ] `npm run test` passes.
- [ ] `npm run build` passes.

## Risks And Mitigations

- Risk: LLM payloads contain sensitive user content.
  Mitigation: this is explicitly required for local model debugging; keep payloads local-only, never expose outside typed local IPC, and provide clear action plus future retention controls.

- Risk: payload traces grow too large.
  Mitigation: first version supports clear and CLI cleanup; later add retention job by size/days if needed.

- Risk: logging failure breaks app behavior.
  Mitigation: journal writes should be best-effort in instrumentation paths. IPC and chat runtime should not fail solely because journal insert or JSONL append failed; log service should swallow sink errors after one console warning in dev.

- Risk: recursive logging through journal IPC.
  Mitigation: skip success/failure instrumentation for `journal:*` channels.

- Risk: secrets leak through payload traces.
  Mitigation: all entries pass through `redactJournalValue()` before DB and JSONL writes; tests cover keys, bearer headers, OpenAI keys, credential URLs and local paths.

## Self-Review

- Spec coverage: the plan covers Postgres storage, JSONL mirror, dev/prod levels, title-bar journal UI, filters, clear action, LLM payload tracing, provider failure details, CLI diagnostics and verification scans.
- Scope check: this is one coherent observability subsystem. Retention jobs, export-to-file UI and MCP are intentionally deferred.
- Placeholder scan: no `TBD`, `TODO` or undefined future work is required for the first implementation.
- Type consistency: journal levels, sources, DTO fields, IPC channel names and repository input names are consistent across tasks.

## Execution Handoff

Plan complete and saved to `00plans/v1-observability-journal-plan.md`.

Two execution options:

1. **Subagent-Driven (recommended)** - dispatch a fresh subagent per task, review between tasks, fast iteration.
2. **Inline Execution** - execute tasks in this session using executing-plans, batch execution with checkpoints.

Which approach?
