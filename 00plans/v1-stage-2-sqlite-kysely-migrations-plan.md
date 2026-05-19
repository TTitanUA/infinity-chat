# Stage 2: SQLite, Kysely И SQL Migrations Implementation Plan

> **Post-migration status:** HISTORICAL. This plan was written before the Docker/Postgres/Qdrant/file-vault cutover. Do not execute it task-by-task. Use it only as UX/product context together with `00plans/v1-rough-implementation-plan.md` and `00plans/v1-stages-0-8-post-migration-audit-and-rewrite-plan.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Создать локальный persistence layer для Infinity Chat v1: SQLite-файл в Electron `userData`, SQL-first migrations, typed Kysely query layer, базовые repository APIs и тесты миграций/репозиториев.

**Architecture:** SQLite является canonical database и открывается только в Electron main/backend слое. SQL-файлы живут в `migrations`, импортируются как raw assets в main bundle через manifest, применяются собственным idempotent migration runner через `better-sqlite3`, а runtime-запросы выполняются через Kysely. Renderer не получает доступа к SQLite, Node.js, filesystem или Kysely; IPC для этих данных появится только в Stage 3.

**Tech Stack:** Electron, TypeScript, SQLite, better-sqlite3, Kysely `0.29.2`, SQL-first migrations, Vitest node-environment tests, npm.

---

## Sources And Decisions

- Stage source: `00plans/v1-rough-implementation-plan.md`, раздел `Stage 2: SQLite, Kysely и SQL migrations`.
- Development rules: `00docs/development-rules-v1.md`.
- Technical source: `00docs/technical-spec-v1.md`, разделы `База данных`, `Миграции`, `Поиск`, `Память`, `Background jobs`.
- Backlog note: `00docs/backlog.md`, идея `Custom data directory` перенесена в future backlog.
- Context7 Kysely docs checked: `/kysely-org/kysely/v0.28.3`; installed dependency is `kysely@0.29.2`, so verify any API differences if they appear during implementation.
  - Use typed `Database` table interfaces with `Generated`, `ColumnType`, `Selectable`, `Insertable`, `Updateable`.
  - Use `SqliteDialect` for SQLite.
  - Use Kysely `sql` only as an escape hatch for runtime raw SQL; migrations remain SQL files.
  - Use `db.destroy()` during disposal.
- Electron docs checked earlier: `app.getPath('userData')` is suitable for per-user app config/data. Do not use a `databases` folder under Electron `userData`.
- Native compatibility decision for Stage 2: pin Electron to `41.3.0` because `better-sqlite3@12.10.0` fails to rebuild against Electron `42.1.0` headers on the Windows toolchain with V8 API/header errors. Revisit after upstream `better-sqlite3` support for Electron 42.
- Storage decision for Stage 2: no custom path selection. The database path is always:

```text
app.getPath('userData')/data/infinity.sqlite
```

## File Structure

Create or modify these files:

- Modify: `package.json` - add SQLite/Kysely dependencies and native rebuild script.
- Modify: `package-lock.json` - lock dependency versions.
- Modify: `vitest.config.ts` - add `@main` and `@preload` aliases for main-layer tests.
- Modify: `src/types/env.d.ts` - add raw SQL module declaration.
- Modify: `src/main/index.ts` - initialize and dispose the main backend around Electron lifecycle.
- Modify: `tests/main/dev-renderer-url.test.ts` - extend Electron mock with `app.getPath`, `app.on('before-quit')`, and backend mocking.
- Create: `src/main/db/paths.ts` - resolve `data` directory and `infinity.sqlite` path from Electron `userData`.
- Create: `src/main/db/schema.ts` - Kysely table interfaces and row/insert/update helper types.
- Create: `src/main/db/sqlite.ts` - open SQLite, apply PRAGMA settings, create Kysely instance, dispose connection.
- Create: `src/main/db/migrations.ts` - raw SQL migration manifest.
- Create: `src/main/db/migration-runner.ts` - `_migrations` table, checksum validation, idempotent migration application.
- Create: `src/main/db/json.ts` - JSON encode/decode helpers for text JSON columns.
- Create: `src/main/db/ids.ts` - `crypto.randomUUID()` wrapper for repository IDs.
- Create: `src/main/db/repositories/app-settings.ts`.
- Create: `src/main/db/repositories/providers.ts`.
- Create: `src/main/db/repositories/projects.ts`.
- Create: `src/main/db/repositories/sessions.ts`.
- Create: `src/main/db/repositories/messages.ts`.
- Create: `src/main/db/repositories/files.ts`.
- Create: `src/main/db/repositories/jobs.ts`.
- Create: `src/main/db/repositories/memory.ts`.
- Create: `src/main/db/repositories/summaries.ts`.
- Create: `src/main/db/repositories/index.ts`.
- Create: `src/main/backend.ts` - backend container that wires paths, SQLite, migrations and repositories.
- Create: `migrations/0001_initial_schema.sql` - base domain schema, indexes and message FTS5.
- Create: `tests/main/db/test-db.ts` - temporary SQLite test helper.
- Create: `tests/main/db/paths.test.ts`.
- Create: `tests/main/db/migration-runner.test.ts`.
- Create: `tests/main/db/repositories.test.ts`.
- Create: `tests/main/backend.test.ts`.

## Data Model Rules

- IDs are text UUIDs generated in repository code.
- Timestamps are UTC ISO strings generated in repository code through `new Date().toISOString()`.
- JSON columns are stored as `TEXT` with valid JSON strings.
- Boolean values are stored as SQLite integer `0` or `1`.
- Foreign keys are enabled with `PRAGMA foreign_keys = ON`.
- SQLite uses WAL mode with `PRAGMA journal_mode = WAL`, `PRAGMA synchronous = NORMAL`, and `PRAGMA busy_timeout = 5000`.
- FTS5 is initialized for messages in Stage 2, but UI search remains Stage 8.
- No renderer code imports `@main`, `better-sqlite3`, `kysely`, `node:*`, `electron` or `fs`.

## Task 1: Stage Preflight And Dependencies

**Files:**

- Read: `AGENTS.md`
- Read: `00docs/development-rules-v1.md`
- Read: `00plans/v1-rough-implementation-plan.md`
- Read: `00docs/technical-spec-v1.md`
- Read: `00docs/backlog.md`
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

Expected: no unrelated user edits. If `00docs/backlog.md` is still uncommitted from planning, preserve it and include it in the stage branch notes.

- [ ] **Step 3: Create the implementation branch**

Run:

```powershell
git checkout -b codex/v1-stage-2-sqlite-kysely-migrations
```

Expected: branch `codex/v1-stage-2-sqlite-kysely-migrations` is created. If it already exists, run:

```powershell
git switch codex/v1-stage-2-sqlite-kysely-migrations
```

- [ ] **Step 4: Read required project instructions**

Run each command from `F:\projects\infinity-chat`:

```powershell
Get-Content -Raw -Encoding UTF8 AGENTS.md
Get-Content -Raw -Encoding UTF8 00docs\development-rules-v1.md
Get-Content -Raw -Encoding UTF8 00plans\v1-rough-implementation-plan.md
Get-Content -Raw -Encoding UTF8 00docs\technical-spec-v1.md
Get-Content -Raw -Encoding UTF8 00docs\backlog.md
```

Expected: instructions confirm npm, SQL-first migrations in `migrations`, main-process persistence, final verification with `typecheck`, `lint`, `test`, and `build`, and no custom data path in Stage 2.

- [ ] **Step 5: Install Stage 2 dependencies**

Run:

```powershell
npm install kysely better-sqlite3
npm install -D @types/better-sqlite3 @electron/rebuild
```

Expected:

- `package.json` gains exact runtime dependencies `kysely` and `better-sqlite3`.
- `package.json` gains exact dev dependencies `@types/better-sqlite3` and `@electron/rebuild`.
- `package-lock.json` updates.

- [ ] **Step 6: Add native rebuild scripts**

Modify the `scripts` block in `package.json` to include these entries without removing existing scripts:

```json
{
  "rebuild:native": "electron-rebuild -f -w better-sqlite3",
  "postinstall": "electron-rebuild -f -w better-sqlite3"
}
```

Expected: local installs rebuild `better-sqlite3` for Electron. If `electron-rebuild` fails because the native module is already compatible, record the exact output in implementation notes and keep `npm run rebuild:native` available for Electron ABI issues.

- [ ] **Step 7: Run native rebuild explicitly**

Run:

```powershell
npm run rebuild:native
```

Expected: command exits with code `0`.

- [ ] **Step 8: Run dependency baseline checks**

Run:

```powershell
npm run typecheck
npm run test
```

Expected: existing Stage 1 source still typechecks and tests pass before DB edits.

- [ ] **Step 9: Commit dependency baseline**

Run:

```powershell
git add package.json package-lock.json
git commit -m "chore: add sqlite persistence dependencies"
```

Expected: commit succeeds.

## Task 2: Test And TypeScript Setup For Main DB Code

**Files:**

- Modify: `vitest.config.ts`
- Modify: `src/types/env.d.ts`
- Test: `tests/main/db/paths.test.ts`

- [ ] **Step 1: Add main aliases to Vitest**

Replace `vitest.config.ts` with:

```ts
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@app': resolve(__dirname, 'src/app'),
      '@features': resolve(__dirname, 'src/features'),
      '@main': resolve(__dirname, 'src/main'),
      '@preload': resolve(__dirname, 'src/preload'),
      '@shared': resolve(__dirname, 'src/shared'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    setupFiles: ['./tests/setup/vitest.setup.ts'],
  },
});
```

Expected: DB tests can import `@main/db/...` without long relative paths.

- [ ] **Step 2: Add SQL raw module declaration**

Append this declaration to `src/types/env.d.ts`:

```ts
declare module '*.sql?raw' {
  const content: string;
  export default content;
}
```

Expected: TypeScript accepts raw SQL imports from the migration manifest.

- [ ] **Step 3: Write the failing data path test**

Create `tests/main/db/paths.test.ts`:

```ts
// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { ensureDatabasePaths, resolveDatabasePaths } from '@main/db/paths';

describe('database paths', () => {
  it('resolves the Stage 2 database under userData/data', () => {
    const paths = resolveDatabasePaths('C:\\Users\\tester\\AppData\\Roaming\\Infinity Chat');

    expect(paths.dataDir).toBe('C:\\Users\\tester\\AppData\\Roaming\\Infinity Chat\\data');
    expect(paths.dbPath).toBe(
      'C:\\Users\\tester\\AppData\\Roaming\\Infinity Chat\\data\\infinity.sqlite',
    );
  });

  it('creates the data directory without creating the database file', async () => {
    const root = join(tmpdir(), `infinity-chat-paths-${crypto.randomUUID()}`);
    await mkdir(root, { recursive: true });

    try {
      const paths = await ensureDatabasePaths(root);

      expect(paths.dataDir.endsWith('data')).toBe(true);
      expect(paths.dbPath.endsWith('infinity.sqlite')).toBe(true);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

Run:

```powershell
npm run test -- tests/main/db/paths.test.ts
```

Expected: FAIL because `@main/db/paths` does not exist.

- [ ] **Step 5: Keep the failing path test for the next task**

Run:

```powershell
git status --short
```

Expected: `vitest.config.ts`, `src/types/env.d.ts`, and `tests/main/db/paths.test.ts` are modified or untracked. Do not commit this failing test yet; Task 3 commits it after the implementation passes.

## Task 3: Data Paths And SQLite Connection

**Files:**

- Create: `src/main/db/paths.ts`
- Create: `src/main/db/schema.ts`
- Create: `src/main/db/sqlite.ts`
- Test: `tests/main/db/paths.test.ts`

- [ ] **Step 1: Implement database path resolver**

Create `src/main/db/paths.ts`:

```ts
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const dataDirectoryName = 'data';
const databaseFileName = 'infinity.sqlite';

export type DatabasePaths = {
  readonly dataDir: string;
  readonly dbPath: string;
};

export function resolveDatabasePaths(userDataPath: string): DatabasePaths {
  const dataDir = join(userDataPath, dataDirectoryName);

  return {
    dataDir,
    dbPath: join(dataDir, databaseFileName),
  };
}

export async function ensureDatabasePaths(userDataPath: string): Promise<DatabasePaths> {
  const paths = resolveDatabasePaths(userDataPath);
  await mkdir(paths.dataDir, { recursive: true });

  return paths;
}
```

Expected: Stage 2 has exactly one storage location and no custom-path override.

- [ ] **Step 2: Create Kysely schema helper types**

Create `src/main/db/schema.ts` with the table interfaces matching `migrations/0001_initial_schema.sql`. Use these helper types at the top:

```ts
import type { ColumnType, Generated, Insertable, Selectable, Updateable } from 'kysely';

export type TimestampColumn = ColumnType<string, string | undefined, string | undefined>;
export type NullableTimestampColumn = ColumnType<
  string | null,
  string | null | undefined,
  string | null
>;
export type JsonTextColumn = ColumnType<string, string | undefined, string>;
export type BooleanIntColumn = ColumnType<0 | 1, 0 | 1 | undefined, 0 | 1>;
```

Then define this database interface and exported helper types:

```ts
export interface InfinityDatabase {
  _migrations: MigrationsTable;
  app_settings: AppSettingsTable;
  providers: ProvidersTable;
  provider_models: ProviderModelsTable;
  projects: ProjectsTable;
  sessions: SessionsTable;
  messages: MessagesTable;
  files: FilesTable;
  background_jobs: BackgroundJobsTable;
  memory_events: MemoryEventsTable;
  memory_items: MemoryItemsTable;
  memory_candidates: MemoryCandidatesTable;
  summaries: SummariesTable;
}

export type AppSettingRow = Selectable<AppSettingsTable>;
export type NewAppSettingRow = Insertable<AppSettingsTable>;
export type AppSettingUpdate = Updateable<AppSettingsTable>;
export type ProviderRow = Selectable<ProvidersTable>;
export type NewProviderRow = Insertable<ProvidersTable>;
export type ProviderUpdate = Updateable<ProvidersTable>;
export type ProviderModelRow = Selectable<ProviderModelsTable>;
export type NewProviderModelRow = Insertable<ProviderModelsTable>;
export type ProjectRow = Selectable<ProjectsTable>;
export type NewProjectRow = Insertable<ProjectsTable>;
export type ProjectUpdate = Updateable<ProjectsTable>;
export type SessionRow = Selectable<SessionsTable>;
export type NewSessionRow = Insertable<SessionsTable>;
export type SessionUpdate = Updateable<SessionsTable>;
export type MessageRow = Selectable<MessagesTable>;
export type NewMessageRow = Insertable<MessagesTable>;
export type MessageUpdate = Updateable<MessagesTable>;
export type FileRow = Selectable<FilesTable>;
export type NewFileRow = Insertable<FilesTable>;
export type BackgroundJobRow = Selectable<BackgroundJobsTable>;
export type NewBackgroundJobRow = Insertable<BackgroundJobsTable>;
export type BackgroundJobUpdate = Updateable<BackgroundJobsTable>;
export type MemoryItemRow = Selectable<MemoryItemsTable>;
export type NewMemoryItemRow = Insertable<MemoryItemsTable>;
export type MemoryEventRow = Selectable<MemoryEventsTable>;
export type NewMemoryEventRow = Insertable<MemoryEventsTable>;
export type MemoryCandidateRow = Selectable<MemoryCandidatesTable>;
export type NewMemoryCandidateRow = Insertable<MemoryCandidatesTable>;
export type SummaryRow = Selectable<SummariesTable>;
export type NewSummaryRow = Insertable<SummariesTable>;
```

Each table interface must include the columns declared in Task 5 SQL. Keep column names snake_case to match SQLite.

- [ ] **Step 3: Implement SQLite/Kysely connection**

Create `src/main/db/sqlite.ts`:

```ts
import Database from 'better-sqlite3';
import { Kysely, SqliteDialect } from 'kysely';
import type { InfinityDatabase } from './schema';

export type SqliteConnection = {
  readonly db: Kysely<InfinityDatabase>;
  readonly native: Database.Database;
  readonly databasePath: string;
};

export function openSqliteConnection(databasePath: string): SqliteConnection {
  const native = new Database(databasePath);

  native.pragma('foreign_keys = ON');
  native.pragma('journal_mode = WAL');
  native.pragma('synchronous = NORMAL');
  native.pragma('busy_timeout = 5000');

  const db = new Kysely<InfinityDatabase>({
    dialect: new SqliteDialect({
      database: native,
    }),
  });

  return {
    db,
    native,
    databasePath,
  };
}

export async function closeSqliteConnection(connection: SqliteConnection): Promise<void> {
  await connection.db.destroy();
}
```

Expected: `better-sqlite3` is the native SQLite handle for migrations and Kysely is the typed runtime query layer.

- [ ] **Step 4: Run path test**

Run:

```powershell
npm run test -- tests/main/db/paths.test.ts
```

Expected: PASS.

- [ ] **Step 5: Run typecheck**

Run:

```powershell
npm run typecheck
```

Expected: PASS. If TypeScript reports a `better-sqlite3` default import issue, use `import DatabaseConstructor from 'better-sqlite3'` consistently and keep the exported `SqliteConnection` type unchanged.

- [ ] **Step 6: Commit paths and connection**

Run:

```powershell
git add vitest.config.ts src/types/env.d.ts src/main/db/paths.ts src/main/db/schema.ts src/main/db/sqlite.ts tests/main/db/paths.test.ts
git commit -m "feat: add sqlite connection foundation"
```

Expected: commit succeeds.

## Task 4: SQL Migration Runner

**Files:**

- Create: `src/main/db/migration-runner.ts`
- Create: `src/main/db/migrations.ts`
- Create: `tests/main/db/test-db.ts`
- Test: `tests/main/db/migration-runner.test.ts`

- [ ] **Step 1: Write migration runner tests**

Create `tests/main/db/migration-runner.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { runSqlMigrations } from '@main/db/migration-runner';
import { createTemporaryDb } from './test-db';

describe('runSqlMigrations', () => {
  it('applies unapplied SQL migrations once', async () => {
    const temp = await createTemporaryDb();

    try {
      const first = runSqlMigrations(temp.connection.native, [
        {
          id: '0001_test',
          name: 'test migration',
          sql: 'CREATE TABLE example (id TEXT PRIMARY KEY);',
        },
      ]);
      const second = runSqlMigrations(temp.connection.native, [
        {
          id: '0001_test',
          name: 'test migration',
          sql: 'CREATE TABLE example (id TEXT PRIMARY KEY);',
        },
      ]);

      expect(first.appliedMigrationIds).toEqual(['0001_test']);
      expect(second.appliedMigrationIds).toEqual([]);
      expect(
        temp.connection.native.prepare('SELECT COUNT(*) AS count FROM _migrations').get(),
      ).toEqual({
        count: 1,
      });
    } finally {
      await temp.cleanup();
    }
  });

  it('rejects changed SQL for an already applied migration id', async () => {
    const temp = await createTemporaryDb();

    try {
      runSqlMigrations(temp.connection.native, [
        {
          id: '0001_test',
          name: 'test migration',
          sql: 'CREATE TABLE example (id TEXT PRIMARY KEY);',
        },
      ]);

      expect(() =>
        runSqlMigrations(temp.connection.native, [
          {
            id: '0001_test',
            name: 'test migration',
            sql: 'CREATE TABLE example (id TEXT PRIMARY KEY, name TEXT);',
          },
        ]),
      ).toThrow(/checksum mismatch/i);
    } finally {
      await temp.cleanup();
    }
  });

  it('runs each migration in a transaction', async () => {
    const temp = await createTemporaryDb();

    try {
      expect(() =>
        runSqlMigrations(temp.connection.native, [
          {
            id: '0001_broken',
            name: 'broken migration',
            sql: [
              'CREATE TABLE will_rollback (id TEXT PRIMARY KEY);',
              'INSERT INTO missing_table VALUES (1);',
            ].join('\n'),
          },
        ]),
      ).toThrow();

      const table = temp.connection.native
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'will_rollback'")
        .get();

      expect(table).toBeUndefined();
    } finally {
      await temp.cleanup();
    }
  });
});
```

- [ ] **Step 2: Create temporary DB helper**

Create `tests/main/db/test-db.ts`:

```ts
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  closeSqliteConnection,
  openSqliteConnection,
  type SqliteConnection,
} from '@main/db/sqlite';

export type TemporaryDb = {
  readonly connection: SqliteConnection;
  readonly rootDir: string;
  readonly cleanup: () => Promise<void>;
};

export async function createTemporaryDb(): Promise<TemporaryDb> {
  const rootDir = join(tmpdir(), `infinity-chat-db-${crypto.randomUUID()}`);
  await mkdir(rootDir, { recursive: true });
  const connection = openSqliteConnection(join(rootDir, 'test.sqlite'));

  return {
    connection,
    rootDir,
    cleanup: async () => {
      await closeSqliteConnection(connection);
      await rm(rootDir, { force: true, recursive: true });
    },
  };
}
```

- [ ] **Step 3: Run tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/db/migration-runner.test.ts
```

Expected: FAIL because `@main/db/migration-runner` does not exist.

- [ ] **Step 4: Implement migration runner**

Create `src/main/db/migration-runner.ts`:

```ts
import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';

export type SqlMigration = {
  readonly id: string;
  readonly name: string;
  readonly sql: string;
};

export type MigrationResult = {
  readonly appliedMigrationIds: readonly string[];
};

type AppliedMigrationRow = {
  readonly id: string;
  readonly checksum: string;
};

function checksumSql(sql: string): string {
  return createHash('sha256').update(sql, 'utf8').digest('hex');
}

function ensureMigrationsTable(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      checksum TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);
}

export function runSqlMigrations(
  database: Database.Database,
  migrations: readonly SqlMigration[],
): MigrationResult {
  ensureMigrationsTable(database);

  const appliedMigrationIds: string[] = [];
  const findApplied = database.prepare('SELECT id, checksum FROM _migrations WHERE id = ?');
  const insertApplied = database.prepare(
    'INSERT INTO _migrations (id, name, checksum) VALUES (?, ?, ?)',
  );

  for (const migration of migrations) {
    const checksum = checksumSql(migration.sql);
    const applied = findApplied.get(migration.id) as AppliedMigrationRow | undefined;

    if (applied) {
      if (applied.checksum !== checksum) {
        throw new Error(`Migration checksum mismatch for ${migration.id}.`);
      }

      continue;
    }

    const applyMigration = database.transaction(() => {
      database.exec(migration.sql);
      insertApplied.run(migration.id, migration.name, checksum);
    });

    applyMigration();
    appliedMigrationIds.push(migration.id);
  }

  return { appliedMigrationIds };
}
```

- [ ] **Step 5: Add migration manifest placeholder with no migrations**

Create `src/main/db/migrations.ts`:

```ts
import type { SqlMigration } from './migration-runner';

export const sqlMigrations: readonly SqlMigration[] = [];
```

Expected: Task 5 replaces this with `0001_initial_schema.sql?raw`.

- [ ] **Step 6: Run migration runner tests**

Run:

```powershell
npm run test -- tests/main/db/migration-runner.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit migration runner**

Run:

```powershell
git add src/main/db/migration-runner.ts src/main/db/migrations.ts tests/main/db/test-db.ts tests/main/db/migration-runner.test.ts
git commit -m "feat: add sql migration runner"
```

Expected: commit succeeds.

## Task 5: Initial SQL Schema, Indexes And Message FTS5

**Files:**

- Create: `migrations/0001_initial_schema.sql`
- Modify: `src/main/db/migrations.ts`
- Modify: `src/main/db/schema.ts`
- Test: `tests/main/db/migration-runner.test.ts`

- [ ] **Step 1: Create initial SQL migration**

Create `migrations/0001_initial_schema.sql`:

```sql
PRAGMA foreign_keys = ON;

CREATE TABLE app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE providers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('mock', 'openai-compatible')),
  base_url TEXT,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE provider_models (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  model_type TEXT NOT NULL CHECK (model_type IN ('chat', 'embedding', 'vision')),
  context_window INTEGER,
  supports_streaming INTEGER NOT NULL DEFAULT 0 CHECK (supports_streaming IN (0, 1)),
  supports_vision INTEGER NOT NULL DEFAULT 0 CHECK (supports_vision IN (0, 1)),
  supports_embeddings INTEGER NOT NULL DEFAULT 0 CHECK (supports_embeddings IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (provider_id, name)
);

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('chat', 'interactive-story', 'roleplay')),
  title TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'ru',
  nsfw INTEGER NOT NULL DEFAULT 0 CHECK (nsfw IN (0, 1)),
  tags_json TEXT NOT NULL DEFAULT '[]',
  provider_id TEXT REFERENCES providers(id) ON DELETE SET NULL,
  chat_model_id TEXT REFERENCES provider_models(id) ON DELETE SET NULL,
  embedding_model_id TEXT REFERENCES provider_models(id) ON DELETE SET NULL,
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_opened_at TEXT
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_message_at TEXT
);

CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  order_index INTEGER NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('system', 'user', 'assistant', 'tool')),
  status TEXT NOT NULL DEFAULT 'complete' CHECK (status IN ('pending', 'streaming', 'complete', 'error')),
  content TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  token_count INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (session_id, order_index)
);

CREATE TABLE files (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'registered' CHECK (status IN ('registered', 'parsing', 'chunking', 'embedding', 'indexed', 'error')),
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE background_jobs (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  scope_type TEXT NOT NULL DEFAULT 'app' CHECK (scope_type IN ('app', 'project', 'session', 'file')),
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE,
  file_id TEXT REFERENCES files(id) ON DELETE CASCADE,
  progress REAL NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 1),
  user_status TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  error_json TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  started_at TEXT,
  finished_at TEXT
);

CREATE TABLE memory_items (
  id TEXT PRIMARY KEY,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('user', 'project', 'session', 'file')),
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('fact', 'preference', 'rule', 'note', 'project-state', 'session-state')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived', 'deleted')),
  priority INTEGER NOT NULL DEFAULT 0,
  content TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual', 'message', 'file', 'summary')),
  source_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  source_file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
  pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  confidence REAL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE memory_events (
  id TEXT PRIMARY KEY,
  memory_item_id TEXT REFERENCES memory_items(id) ON DELETE SET NULL,
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE memory_candidates (
  id TEXT PRIMARY KEY,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('user', 'project', 'session', 'file')),
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('fact', 'preference', 'rule', 'note', 'project-state', 'session-state')),
  content TEXT NOT NULL,
  confidence REAL,
  source_type TEXT NOT NULL DEFAULT 'message' CHECK (source_type IN ('message', 'file', 'summary')),
  source_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  source_file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'edited')),
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE summaries (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('session', 'range', 'project')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'stale', 'archived')),
  content TEXT NOT NULL,
  range_start_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  range_end_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_provider_models_provider_id ON provider_models(provider_id);
CREATE INDEX idx_projects_updated_at ON projects(updated_at DESC);
CREATE INDEX idx_projects_last_opened_at ON projects(last_opened_at DESC);
CREATE INDEX idx_sessions_project_id ON sessions(project_id);
CREATE INDEX idx_sessions_last_message_at ON sessions(project_id, last_message_at DESC);
CREATE INDEX idx_messages_session_order ON messages(session_id, order_index);
CREATE INDEX idx_messages_project_created ON messages(project_id, created_at DESC);
CREATE INDEX idx_files_project_status ON files(project_id, status);
CREATE INDEX idx_background_jobs_status ON background_jobs(status, created_at);
CREATE INDEX idx_background_jobs_scope ON background_jobs(scope_type, project_id, session_id, file_id);
CREATE INDEX idx_memory_items_scope_status ON memory_items(scope_type, project_id, session_id, status);
CREATE INDEX idx_memory_items_pinned ON memory_items(pinned, status);
CREATE INDEX idx_memory_events_item_created ON memory_events(memory_item_id, created_at);
CREATE INDEX idx_memory_candidates_status ON memory_candidates(status, created_at);
CREATE INDEX idx_summaries_project_session ON summaries(project_id, session_id, status);

CREATE VIRTUAL TABLE messages_fts USING fts5(
  message_id UNINDEXED,
  project_id UNINDEXED,
  session_id UNINDEXED,
  role UNINDEXED,
  content,
  tokenize = 'unicode61'
);

CREATE TRIGGER messages_ai AFTER INSERT ON messages BEGIN
  INSERT INTO messages_fts(rowid, message_id, project_id, session_id, role, content)
  VALUES (new.rowid, new.id, new.project_id, new.session_id, new.role, new.content);
END;

CREATE TRIGGER messages_au AFTER UPDATE ON messages BEGIN
  DELETE FROM messages_fts WHERE rowid = old.rowid;
  INSERT INTO messages_fts(rowid, message_id, project_id, session_id, role, content)
  VALUES (new.rowid, new.id, new.project_id, new.session_id, new.role, new.content);
END;

CREATE TRIGGER messages_ad AFTER DELETE ON messages BEGIN
  DELETE FROM messages_fts WHERE rowid = old.rowid;
END;
```

- [ ] **Step 2: Register migration in manifest**

Replace `src/main/db/migrations.ts` with:

```ts
import initialSchemaSql from '../../../migrations/0001_initial_schema.sql?raw';
import type { SqlMigration } from './migration-runner';

export const sqlMigrations: readonly SqlMigration[] = [
  {
    id: '0001_initial_schema',
    name: 'initial schema',
    sql: initialSchemaSql,
  },
];
```

- [ ] **Step 3: Complete Kysely schema interfaces**

Update `src/main/db/schema.ts` so every SQL table has a matching interface. Example shape:

```ts
export interface MessagesTable {
  id: string;
  project_id: string;
  session_id: string;
  order_index: number;
  role: 'system' | 'user' | 'assistant' | 'tool';
  status: 'pending' | 'streaming' | 'complete' | 'error';
  content: string;
  metadata_json: JsonTextColumn;
  token_count: number | null;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}
```

Repeat this exact column-to-interface mapping for `_migrations`, `app_settings`, `providers`, `provider_models`, `projects`, `sessions`, `files`, `background_jobs`, `memory_items`, `memory_events`, `memory_candidates`, and `summaries`.

- [ ] **Step 4: Add schema migration coverage**

Append this test to `tests/main/db/migration-runner.test.ts`:

```ts
import { sqlMigrations } from '@main/db/migrations';

it('applies the initial Infinity Chat schema and message FTS triggers', async () => {
  const temp = await createTemporaryDb();

  try {
    const result = runSqlMigrations(temp.connection.native, sqlMigrations);

    expect(result.appliedMigrationIds).toEqual(['0001_initial_schema']);
    expect(
      temp.connection.native
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'projects'")
        .get(),
    ).toEqual({ name: 'projects' });
    expect(
      temp.connection.native
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'messages_fts'")
        .get(),
    ).toEqual({ name: 'messages_fts' });
  } finally {
    await temp.cleanup();
  }
});
```

- [ ] **Step 5: Run migration tests**

Run:

```powershell
npm run test -- tests/main/db/migration-runner.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit initial schema**

Run:

```powershell
git add migrations/0001_initial_schema.sql src/main/db/migrations.ts src/main/db/schema.ts tests/main/db/migration-runner.test.ts
git commit -m "feat: add initial sqlite schema"
```

Expected: commit succeeds.

## Task 6: Repository Helpers And Core Repositories

**Files:**

- Create: `src/main/db/ids.ts`
- Create: `src/main/db/json.ts`
- Create: `src/main/db/repositories/app-settings.ts`
- Create: `src/main/db/repositories/providers.ts`
- Create: `src/main/db/repositories/projects.ts`
- Create: `src/main/db/repositories/sessions.ts`
- Create: `src/main/db/repositories/messages.ts`
- Create: `src/main/db/repositories/index.ts`
- Test: `tests/main/db/repositories.test.ts`

- [ ] **Step 1: Write repository tests**

Create `tests/main/db/repositories.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createRepositories } from '@main/db/repositories';
import { runSqlMigrations } from '@main/db/migration-runner';
import { sqlMigrations } from '@main/db/migrations';
import { createTemporaryDb } from './test-db';

describe('database repositories', () => {
  it('persists app settings as JSON', async () => {
    const temp = await createTemporaryDb();

    try {
      runSqlMigrations(temp.connection.native, sqlMigrations);
      const repos = createRepositories(temp.connection.db);

      await repos.appSettings.set('locale', { value: 'ru' });

      await expect(repos.appSettings.get<{ value: string }>('locale')).resolves.toEqual({
        value: 'ru',
      });
    } finally {
      await temp.cleanup();
    }
  });

  it('creates providers, models, projects and sessions', async () => {
    const temp = await createTemporaryDb();

    try {
      runSqlMigrations(temp.connection.native, sqlMigrations);
      const repos = createRepositories(temp.connection.db);

      const provider = await repos.providers.createProvider({
        kind: 'mock',
        name: 'Mock Provider',
      });
      const model = await repos.providers.createModel({
        modelType: 'chat',
        name: 'mock-chat',
        providerId: provider.id,
        supportsStreaming: true,
      });
      const project = await repos.projects.createProject({
        chatModelId: model.id,
        providerId: provider.id,
        tags: ['local', 'chat'],
        title: 'Personal Assistant',
        type: 'chat',
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Default',
      });

      await expect(repos.projects.listProjects()).resolves.toHaveLength(1);
      await expect(repos.sessions.listSessions(project.id)).resolves.toEqual([session]);
    } finally {
      await temp.cleanup();
    }
  });

  it('appends messages and finds them through FTS', async () => {
    const temp = await createTemporaryDb();

    try {
      runSqlMigrations(temp.connection.native, sqlMigrations);
      const repos = createRepositories(temp.connection.db);
      const project = await repos.projects.createProject({
        tags: [],
        title: 'Search Project',
        type: 'chat',
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Default',
      });

      await repos.messages.appendMessage({
        content: 'Привет, найди это сообщение',
        projectId: project.id,
        role: 'user',
        sessionId: session.id,
      });

      const results = await repos.messages.searchMessages({
        projectId: project.id,
        query: 'найди',
      });

      expect(results).toHaveLength(1);
      expect(results[0]?.content).toContain('найди');
    } finally {
      await temp.cleanup();
    }
  });
});
```

- [ ] **Step 2: Run repository tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/db/repositories.test.ts
```

Expected: FAIL because repositories do not exist.

- [ ] **Step 3: Add helper utilities**

Create `src/main/db/ids.ts`:

```ts
import { randomUUID } from 'node:crypto';

export function createId(): string {
  return randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}
```

Create `src/main/db/json.ts`:

```ts
export function encodeJson(value: unknown): string {
  return JSON.stringify(value);
}

export function decodeJson<T>(value: string): T {
  return JSON.parse(value) as T;
}
```

- [ ] **Step 4: Implement app settings repository**

Create `src/main/db/repositories/app-settings.ts` with this public API:

```ts
import type { Kysely } from 'kysely';
import type { InfinityDatabase } from '../schema';
import { decodeJson, encodeJson } from '../json';
import { nowIso } from '../ids';

export type AppSettingsRepository = {
  readonly get: <T>(key: string) => Promise<T | null>;
  readonly set: (key: string, value: unknown) => Promise<void>;
};

export function createAppSettingsRepository(db: Kysely<InfinityDatabase>): AppSettingsRepository {
  return {
    async get<T>(key) {
      const row = await db
        .selectFrom('app_settings')
        .select('value_json')
        .where('key', '=', key)
        .executeTakeFirst();

      return row ? decodeJson<T>(row.value_json) : null;
    },
    async set(key, value) {
      const encoded = encodeJson(value);
      await db
        .insertInto('app_settings')
        .values({
          key,
          value_json: encoded,
          updated_at: nowIso(),
        })
        .onConflict((oc) =>
          oc.column('key').doUpdateSet({
            value_json: encoded,
            updated_at: nowIso(),
          }),
        )
        .execute();
    },
  };
}
```

- [ ] **Step 5: Implement provider repository**

Create `src/main/db/repositories/providers.ts` with `createProvider`, `createModel`, `listProviders`, and `listModels(providerId)`. Use this input shape:

```ts
export type CreateProviderInput = {
  readonly name: string;
  readonly kind: 'mock' | 'openai-compatible';
  readonly baseUrl?: string | null;
  readonly enabled?: 0 | 1 | boolean;
  readonly settings?: unknown;
};

export type CreateProviderModelInput = {
  readonly providerId: string;
  readonly name: string;
  readonly modelType: 'chat' | 'embedding' | 'vision';
  readonly contextWindow?: number | null;
  readonly supportsStreaming?: boolean;
  readonly supportsVision?: boolean;
  readonly supportsEmbeddings?: boolean;
};
```

Implementation rules:

- Convert booleans to `0` or `1` before insert.
- Generate IDs with `createId()`.
- Store settings as `settings_json`.
- Return inserted rows through `returningAll()`.

- [ ] **Step 6: Implement project and session repositories**

Create `src/main/db/repositories/projects.ts` with `createProject`, `getProject(id)`, `listProjects()`, and `markOpened(id)`. Use this input shape:

```ts
export type CreateProjectInput = {
  readonly title: string;
  readonly type: 'chat' | 'interactive-story' | 'roleplay';
  readonly language?: string;
  readonly nsfw?: boolean;
  readonly tags: readonly string[];
  readonly providerId?: string | null;
  readonly chatModelId?: string | null;
  readonly embeddingModelId?: string | null;
  readonly settings?: unknown;
};
```

Create `src/main/db/repositories/sessions.ts` with `createSession`, `getSession(id)`, and `listSessions(projectId)`. Use this input shape:

```ts
export type CreateSessionInput = {
  readonly projectId: string;
  readonly title: string;
  readonly settings?: unknown;
};
```

Implementation rules:

- Store `tags` as `tags_json`.
- Default language is `ru`.
- Default project `nsfw` is `0`.
- `listProjects()` orders by `last_opened_at DESC NULLS LAST`, then `updated_at DESC`. For SQLite, implement this as `orderBy(sql\`last_opened_at IS NULL\`).orderBy('last_opened_at', 'desc').orderBy('updated_at', 'desc')`.
- `listSessions(projectId)` orders by `last_message_at DESC NULLS LAST`, then `created_at ASC`.

- [ ] **Step 7: Implement messages repository**

Create `src/main/db/repositories/messages.ts` with `appendMessage`, `listRecentMessages`, and `searchMessages`. Use this input shape:

```ts
export type AppendMessageInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly role: 'system' | 'user' | 'assistant' | 'tool';
  readonly content: string;
  readonly status?: 'pending' | 'streaming' | 'complete' | 'error';
  readonly metadata?: unknown;
  readonly tokenCount?: number | null;
};

export type SearchMessagesInput = {
  readonly query: string;
  readonly projectId?: string;
  readonly sessionId?: string;
  readonly limit?: number;
};
```

Implementation rules:

- Compute `order_index` as `COALESCE(MAX(order_index), -1) + 1` for the session inside a Kysely transaction.
- After appending a message, update `sessions.last_message_at`.
- `listRecentMessages(sessionId, limit)` orders by `order_index DESC`, limits, then returns ascending order to callers.
- `searchMessages()` uses raw SQL through `db.executeQuery` or `sql` because `messages_fts MATCH ?` is SQLite-specific. It must join `messages_fts` to `messages` by `message_id`.

- [ ] **Step 8: Add repository barrel**

Create `src/main/db/repositories/index.ts`:

```ts
import type { Kysely } from 'kysely';
import type { InfinityDatabase } from '../schema';
import { createAppSettingsRepository } from './app-settings';
import { createMessagesRepository } from './messages';
import { createProjectsRepository } from './projects';
import { createProvidersRepository } from './providers';
import { createSessionsRepository } from './sessions';

export function createRepositories(db: Kysely<InfinityDatabase>) {
  return {
    appSettings: createAppSettingsRepository(db),
    messages: createMessagesRepository(db),
    projects: createProjectsRepository(db),
    providers: createProvidersRepository(db),
    sessions: createSessionsRepository(db),
  };
}

export type Repositories = ReturnType<typeof createRepositories>;
```

- [ ] **Step 9: Run repository tests**

Run:

```powershell
npm run test -- tests/main/db/repositories.test.ts
```

Expected: PASS.

- [ ] **Step 10: Commit core repositories**

Run:

```powershell
git add src/main/db/ids.ts src/main/db/json.ts src/main/db/repositories tests/main/db/repositories.test.ts
git commit -m "feat: add core database repositories"
```

Expected: commit succeeds.

## Task 7: Files, Jobs, Memory And Summaries Repositories

**Files:**

- Create: `src/main/db/repositories/files.ts`
- Create: `src/main/db/repositories/jobs.ts`
- Create: `src/main/db/repositories/memory.ts`
- Create: `src/main/db/repositories/summaries.ts`
- Modify: `src/main/db/repositories/index.ts`
- Test: `tests/main/db/repositories.test.ts`

- [ ] **Step 1: Extend repository tests**

Append tests to `tests/main/db/repositories.test.ts` that cover:

```ts
it('tracks background jobs and file records', async () => {
  const temp = await createTemporaryDb();

  try {
    runSqlMigrations(temp.connection.native, sqlMigrations);
    const repos = createRepositories(temp.connection.db);
    const project = await repos.projects.createProject({
      tags: [],
      title: 'Files Project',
      type: 'chat',
    });

    const file = await repos.files.registerFile({
      filePath: 'C:\\Users\\tester\\Documents\\note.md',
      mimeType: 'text/markdown',
      originalName: 'note.md',
      projectId: project.id,
      sha256: 'abc123',
      sizeBytes: 42,
    });
    const job = await repos.jobs.createJob({
      projectId: project.id,
      scopeType: 'file',
      fileId: file.id,
      type: 'file.parsing',
      userStatus: 'Файл ожидает обработки',
    });

    await repos.jobs.updateJob(job.id, {
      progress: 1,
      status: 'succeeded',
      userStatus: 'Файл обработан',
    });

    await expect(repos.jobs.listActiveJobs()).resolves.toEqual([]);
  } finally {
    await temp.cleanup();
  }
});

it('creates memory items, memory events and summaries', async () => {
  const temp = await createTemporaryDb();

  try {
    runSqlMigrations(temp.connection.native, sqlMigrations);
    const repos = createRepositories(temp.connection.db);
    const project = await repos.projects.createProject({
      tags: [],
      title: 'Memory Project',
      type: 'chat',
    });

    const memory = await repos.memory.createMemoryItem({
      content: 'Пользователь предпочитает русский интерфейс',
      priority: 5,
      projectId: project.id,
      scopeType: 'project',
      type: 'preference',
    });
    await repos.memory.addMemoryEvent({
      eventType: 'created',
      memoryItemId: memory.id,
      payload: { source: 'manual' },
      projectId: project.id,
    });
    const summary = await repos.summaries.createSummary({
      content: 'Начальная сводка проекта',
      kind: 'project',
      projectId: project.id,
    });

    await expect(repos.memory.listActiveMemory({ projectId: project.id })).resolves.toHaveLength(1);
    expect(summary.content).toBe('Начальная сводка проекта');
  } finally {
    await temp.cleanup();
  }
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/db/repositories.test.ts
```

Expected: FAIL because `files`, `jobs`, `memory`, and `summaries` repositories are missing from the barrel.

- [ ] **Step 3: Implement files repository**

Create `src/main/db/repositories/files.ts` with `registerFile`, `getFile(id)`, `updateFileStatus(id, status)`, and `listProjectFiles(projectId)`. Use this input shape:

```ts
export type RegisterFileInput = {
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly originalName: string;
  readonly mimeType: string;
  readonly filePath: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly metadata?: unknown;
};
```

Implementation rules:

- Default file status is `registered`.
- `listProjectFiles(projectId)` orders by `created_at DESC`.

- [ ] **Step 4: Implement jobs repository**

Create `src/main/db/repositories/jobs.ts` with `createJob`, `updateJob`, `getJob(id)`, and `listActiveJobs()`. Use these input shapes:

```ts
export type CreateJobInput = {
  readonly type: string;
  readonly userStatus: string;
  readonly scopeType?: 'app' | 'project' | 'session' | 'file';
  readonly projectId?: string | null;
  readonly sessionId?: string | null;
  readonly fileId?: string | null;
  readonly details?: unknown;
};

export type UpdateJobInput = {
  readonly status?: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  readonly progress?: number;
  readonly userStatus?: string;
  readonly details?: unknown;
  readonly error?: unknown | null;
};
```

Implementation rules:

- Clamp progress to `0..1`.
- When status changes to `running`, set `started_at` if it is null.
- When status changes to `succeeded`, `failed`, or `cancelled`, set `finished_at`.
- `listActiveJobs()` returns only `queued` and `running`, ordered by `created_at ASC`.

- [ ] **Step 5: Implement memory repository**

Create `src/main/db/repositories/memory.ts` with `createMemoryItem`, `addMemoryEvent`, `createMemoryCandidate`, `updateCandidateStatus`, and `listActiveMemory`. Use explicit input types for each method and store payloads/metadata through `encodeJson()`.

Implementation rules:

- Default memory item status is `active`.
- Default candidate status is `pending`.
- `listActiveMemory({ projectId, sessionId })` returns status `active` only and orders by `pinned DESC`, `priority DESC`, `updated_at DESC`.

- [ ] **Step 6: Implement summaries repository**

Create `src/main/db/repositories/summaries.ts` with `createSummary`, `getActiveSessionSummary(sessionId)`, and `listProjectSummaries(projectId)`. Use this input shape:

```ts
export type CreateSummaryInput = {
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly kind: 'session' | 'range' | 'project';
  readonly content: string;
  readonly rangeStartMessageId?: string | null;
  readonly rangeEndMessageId?: string | null;
  readonly metadata?: unknown;
};
```

- [ ] **Step 7: Export all repositories**

Update `src/main/db/repositories/index.ts` so `createRepositories()` returns:

```ts
return {
  appSettings: createAppSettingsRepository(db),
  files: createFilesRepository(db),
  jobs: createJobsRepository(db),
  memory: createMemoryRepository(db),
  messages: createMessagesRepository(db),
  projects: createProjectsRepository(db),
  providers: createProvidersRepository(db),
  sessions: createSessionsRepository(db),
  summaries: createSummariesRepository(db),
};
```

- [ ] **Step 8: Run repository tests**

Run:

```powershell
npm run test -- tests/main/db/repositories.test.ts
```

Expected: PASS.

- [ ] **Step 9: Commit remaining repositories**

Run:

```powershell
git add src/main/db/repositories tests/main/db/repositories.test.ts
git commit -m "feat: add persistence repositories"
```

Expected: commit succeeds.

## Task 8: Backend Initialization In Electron Main

**Files:**

- Create: `src/main/backend.ts`
- Modify: `src/main/index.ts`
- Modify: `tests/main/dev-renderer-url.test.ts`
- Test: `tests/main/backend.test.ts`

- [ ] **Step 1: Write backend tests**

Create `tests/main/backend.test.ts`:

```ts
// @vitest-environment node

import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { createMainBackend } from '@main/backend';

describe('createMainBackend', () => {
  it('creates the database under userData/data and applies migrations', async () => {
    const userDataPath = join(tmpdir(), `infinity-chat-backend-${crypto.randomUUID()}`);
    const backend = await createMainBackend({ userDataPath });

    try {
      expect(backend.paths.dbPath).toBe(join(userDataPath, 'data', 'infinity.sqlite'));
      await backend.repositories.appSettings.set('configured', { value: false });
      await expect(
        backend.repositories.appSettings.get<{ value: boolean }>('configured'),
      ).resolves.toEqual({
        value: false,
      });
    } finally {
      await backend.dispose();
      await rm(userDataPath, { force: true, recursive: true });
    }
  });
});
```

- [ ] **Step 2: Run backend test to verify it fails**

Run:

```powershell
npm run test -- tests/main/backend.test.ts
```

Expected: FAIL because `@main/backend` does not exist.

- [ ] **Step 3: Implement backend container**

Create `src/main/backend.ts`:

```ts
import { ensureDatabasePaths, type DatabasePaths } from './db/paths';
import { runSqlMigrations } from './db/migration-runner';
import { sqlMigrations } from './db/migrations';
import { closeSqliteConnection, openSqliteConnection, type SqliteConnection } from './db/sqlite';
import { createRepositories, type Repositories } from './db/repositories';

export type MainBackend = {
  readonly connection: SqliteConnection;
  readonly paths: DatabasePaths;
  readonly repositories: Repositories;
  readonly dispose: () => Promise<void>;
};

export type CreateMainBackendInput = {
  readonly userDataPath: string;
};

export async function createMainBackend(input: CreateMainBackendInput): Promise<MainBackend> {
  const paths = await ensureDatabasePaths(input.userDataPath);
  const connection = openSqliteConnection(paths.dbPath);
  runSqlMigrations(connection.native, sqlMigrations);
  const repositories = createRepositories(connection.db);

  return {
    connection,
    paths,
    repositories,
    dispose: () => closeSqliteConnection(connection),
  };
}
```

- [ ] **Step 4: Wire backend into Electron lifecycle**

Modify `src/main/index.ts`:

- Import `createMainBackend` and `type MainBackend`.
- Add module variable:

```ts
let mainBackend: MainBackend | undefined;
```

- Replace the `app.whenReady().then(() => { ... })` block with:

```ts
app.whenReady().then(async () => {
  mainBackend = await createMainBackend({
    userDataPath: app.getPath('userData'),
  });

  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});
```

- Add a `before-quit` handler:

```ts
app.on('before-quit', () => {
  if (mainBackend) {
    void mainBackend.dispose();
    mainBackend = undefined;
  }
});
```

Expected: migrations run before the first window is created; disposal starts when the app quits.

- [ ] **Step 5: Update existing main process test mock**

Modify `tests/main/dev-renderer-url.test.ts`:

- Mock `@main/backend` before importing `src/main/index`.
- Add `getPath` to the Electron `app` mock.
- Keep existing renderer URL/window expectations.

Use this mock shape:

```ts
vi.mock('@main/backend', () => {
  return {
    createMainBackend: vi.fn(() =>
      Promise.resolve({
        dispose: vi.fn(() => Promise.resolve()),
        paths: {
          dataDir: 'C:\\Users\\tester\\AppData\\Roaming\\Infinity Chat\\data',
          dbPath: 'C:\\Users\\tester\\AppData\\Roaming\\Infinity Chat\\data\\infinity.sqlite',
        },
        repositories: {},
      }),
    ),
  };
});
```

Expected: existing main process tests do not create a real SQLite database.

- [ ] **Step 6: Run backend and main tests**

Run:

```powershell
npm run test -- tests/main/backend.test.ts tests/main/dev-renderer-url.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit backend initialization**

Run:

```powershell
git add src/main/backend.ts src/main/index.ts tests/main/backend.test.ts tests/main/dev-renderer-url.test.ts
git commit -m "feat: initialize sqlite backend"
```

Expected: commit succeeds.

## Task 9: Update Rough Plan Link And Run Verification

**Files:**

- Modify: `00plans/v1-rough-implementation-plan.md`
- Verify: `src/main`, `migrations`, `tests`, `package.json`, `package-lock.json`

- [ ] **Step 1: Add Stage 2 detailed plan link**

In `00plans/v1-rough-implementation-plan.md`, under `## Stage 2: SQLite, Kysely и SQL migrations`, add:

```markdown
**Детальный implementation plan:** `00plans/v1-stage-2-sqlite-kysely-migrations-plan.md`.
```

Expected: Stage 2 matches Stage 0 and Stage 1 documentation style.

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

Expected: PASS. The main bundle includes the raw SQL migration through `src/main/db/migrations.ts`.

- [ ] **Step 6: Run renderer Node/Electron import scan**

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

Expected: no output. If output appears, remove the forbidden renderer import and route access through future Stage 3 IPC contracts.

- [ ] **Step 7: Run migration SQL scan**

Run:

```powershell
$sql = Get-Content -Raw -Encoding UTF8 migrations\0001_initial_schema.sql
if ($sql -notmatch 'CREATE VIRTUAL TABLE messages_fts USING fts5') { throw 'messages_fts missing' }
if ($sql -notmatch 'CREATE TABLE background_jobs') { throw 'background_jobs missing' }
if ($sql -notmatch 'CREATE TABLE memory_events') { throw 'memory_events missing' }
```

Expected: command exits with code `0`.

- [ ] **Step 8: Commit final verification updates**

Run:

```powershell
git add 00plans/v1-rough-implementation-plan.md
git commit -m "docs: link stage 2 implementation plan"
```

Expected: commit succeeds if the rough-plan link changed. If the link was already committed with the plan file, `git status --short` should be clean or show only expected user-owned files.

## Acceptance Checklist

- [ ] SQLite opens through the Electron main/backend layer only.
- [ ] Database path is `app.getPath('userData')/data/infinity.sqlite`.
- [ ] Stage 2 does not implement custom data directory selection.
- [ ] Custom data directory remains documented in `00docs/backlog.md`.
- [ ] `better-sqlite3` and Kysely are installed.
- [ ] Native rebuild script exists for Electron ABI issues.
- [ ] SQL-first migrations live in `migrations`.
- [ ] Raw SQL migration manifest includes `0001_initial_schema.sql`.
- [ ] Migration runner creates `_migrations`.
- [ ] Migration runner is safe on repeated launch.
- [ ] Migration runner rejects changed SQL for an applied migration id.
- [ ] Initial migration creates app settings, providers, provider models, projects, sessions, messages, files, background jobs, memory events, memory items, memory candidates, and summaries.
- [ ] Service indexes exist for projects, sessions, messages, files, jobs, memory and summaries.
- [ ] Message FTS5 table and triggers exist.
- [ ] Kysely schema types match SQL table names and columns.
- [ ] Repositories cover app settings, providers/models, projects, sessions, messages, files, background jobs, memory and summaries.
- [ ] Unit tests cover path resolution, migration runner, idempotent migrations, checksum mismatch, basic repository operations, and message FTS search.
- [ ] Renderer code does not import DB, Kysely, SQLite, Electron, Node or main modules.
- [ ] `npm run typecheck` passes.
- [ ] `npm run lint` passes.
- [ ] `npm run test` passes.
- [ ] `npm run build` passes.

## Risks And Mitigations

- Risk: `better-sqlite3` native module fails under Electron because of ABI mismatch.
  Mitigation: include `@electron/rebuild`, `postinstall`, and `npm run rebuild:native`; keep `better-sqlite3` externalized through `externalizeDepsPlugin`.

- Risk: packaged app cannot find migration SQL files.
  Mitigation: import SQL files through `?raw` in `src/main/db/migrations.ts` so the SQL is bundled into the main build instead of read dynamically from the filesystem.

- Risk: schema types drift from SQL.
  Mitigation: keep snake_case Kysely interfaces in `src/main/db/schema.ts`, add repository tests that exercise real migrations, and avoid schema-builder migrations.

- Risk: FTS triggers get out of sync with messages.
  Mitigation: cover insert/search in repository tests now; Stage 8 adds broader search behavior and larger datasets.

- Risk: repositories grow into service/business logic.
  Mitigation: repositories stay thin CRUD/query wrappers. Provider behavior, chat runtime, memory extraction and file ingestion belong to later feature services.

## Self-Review

- Spec coverage: this plan covers SQLite, Kysely, SQL-first migrations, base tables, indexes, message FTS5, repository/service access, tests and user-data database location.
- Storage consistency: Stage 2 has no custom path selection; `00docs/backlog.md` owns the future custom data root idea.
- Process boundary: all DB code lives under `src/main`; renderer remains separated from Node and SQLite.
- Placeholder scan: the plan names concrete files, commands, table columns, repository methods, expected outputs and verification scans.
- Type consistency: table names, repository method names, migration ids and path helpers are reused consistently across tasks.

## Execution Handoff

Plan complete and saved to `00plans/v1-stage-2-sqlite-kysely-migrations-plan.md`.

Two execution options:

1. Subagent-Driven - dispatch a fresh subagent per task, review between tasks, fast iteration.
2. Inline Execution - execute tasks in this session using batch checkpoints.
