# Docker Postgres Qdrant Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** перевести Infinity Chat с embedded SQLite/LanceDB концепции на локальную Docker-архитектуру с Postgres, Qdrant, custom file-vault и worker-процессом.

**Architecture:** Electron остается host/orchestration layer: UI, typed IPC, native file picker, provider calls and local service orchestration. Canonical application state moves to Postgres, semantic memory moves to Qdrant, bytes move to file-vault, and durable background work is claimed from Postgres through `FOR UPDATE SKIP LOCKED`. Redis, MinIO, SQLite as canonical DB, LanceDB and pgvector are not part of the target architecture.

**Tech Stack:** Electron, React, TypeScript, Vite/electron-vite, CSS Modules, TanStack Router, TanStack Query, Zustand UI-only state, Zod, i18next/react-i18next, Postgres, Kysely, node-postgres `pg`, Qdrant JS REST client, custom file-vault HTTP service, Docker Compose, Vitest, React Testing Library, npm.

---

## Sources And Current State

- Architecture decision: `00docs/docker-backend-stack-v1.md`.
- Required project rules: `00docs/development-rules-v1.md`.
- Current technical spec still says SQLite/LanceDB and must be updated.
- Current rough implementation plan still says SQLite/LanceDB and must be updated.
- Current canonical schema source: `migrations/0001_initial_schema.sql`.
- Current DB code:
  - `src/main/db/sqlite.ts`;
  - `src/main/db/migration-runner.ts`;
  - `src/main/db/migrations.ts`;
  - `src/main/db/schema.ts`;
  - `src/main/db/repositories/*`.
- Current service layer:
  - `src/main/backend.ts`;
  - `src/main/services/index.ts`;
  - `src/main/services/*`;
  - `src/main/ipc/register-ipc-handlers.ts`.
- Current tests already cover repositories, IPC, setup, health, providers, chat runtime and search.
- Docker dev stack already exists:
  - `docker-compose.dev.yml`;
  - `docker-compose.prod.yml`;
  - `docker/file-vault/*`;
  - `docker/pgadmin/*`.

## Target Service Roles

- Postgres on `127.0.0.1:17001`: canonical DB, text search, jobs, memory/story state.
- Qdrant on `127.0.0.1:17002`: semantic indexes and retrieval collections.
- file-vault on `127.0.0.1:17003`: token-protected local byte storage.
- pgAdmin on `127.0.0.1:17004`: dev-only database viewer without login prompts.
- Worker container: no host port in v1; connects through Docker network.

## Migration Principles

- Keep renderer security unchanged: renderer still talks only through typed preload API.
- Keep UI state rules unchanged: Zustand remains UI-only, TanStack Query reads canonical data through IPC.
- Avoid dual canonical storage. SQLite can stay temporarily only as legacy import source during migration tasks.
- Qdrant stores rebuildable semantic points. Postgres stores canonical text, metadata, lifecycle and source links.
- file-vault stores bytes only. Postgres stores file metadata and storage keys.
- Every task ends with a small commit.
- Every implementation task starts with tests that fail for the missing behavior.
- Every verification stage runs `npm run typecheck`, `npm run lint`, `npm run test`, and `npm run build` unless the task explicitly changes only documentation.

## File Structure

### New Files

- `migrations/postgres/0001_initial_schema.sql` - Postgres canonical schema converted from current SQLite migration.
- `migrations/postgres/0002_jobs_claiming.sql` - durable job queue indexes and notification trigger.
- `migrations/postgres/0003_files_and_chunks.sql` - file metadata, chunk tables and text-search indexes.
- `migrations/postgres/0004_story_memory_foundations.sql` - story/RP entity/event/relation foundations.
- `src/main/config/local-services.ts` - localhost ports, URLs, env overrides and secret names.
- `src/main/db/postgres.ts` - `pg.Pool`, Kysely `PostgresDialect`, shutdown.
- `src/main/db/postgres-migrations.ts` - SQL migration registry for Postgres files.
- `src/main/db/postgres-migration-runner.ts` - transactional migration runner with `schema_migrations`.
- `src/main/db/postgres-search.ts` - Postgres full-text query helpers.
- `src/main/jobs/postgres-job-queue.ts` - durable job claim/retry/progress API.
- `src/main/files/file-vault-client.ts` - token-authenticated file-vault client.
- `src/main/rag/qdrant-client.ts` - Qdrant REST client factory.
- `src/main/rag/qdrant-collections.ts` - collection creation and schema policy.
- `src/main/rag/semantic-index.ts` - app-facing vector index interface.
- `src/main/migration/sqlite-to-postgres.ts` - dev/import tool for existing SQLite app data.
- `tests/main/db/postgres-test-db.ts` - integration test helper requiring Docker dev Postgres.
- `tests/main/config/local-services.test.ts`
- `tests/main/db/postgres-migration-runner.test.ts`
- `tests/main/db/postgres-repositories.test.ts`
- `tests/main/search/postgres-message-search.test.ts`
- `tests/main/jobs/postgres-job-queue.test.ts`
- `tests/main/files/file-vault-client.test.ts`
- `tests/main/rag/qdrant-collections.test.ts`
- `tests/main/rag/semantic-index.test.ts`
- `tests/main/migration/sqlite-to-postgres.test.ts`

### Modified Files

- `package.json` - add Docker/service scripts, Postgres/Qdrant dependencies, remove native SQLite rebuild scripts after cutover.
- `package-lock.json` - lock dependency changes.
- `00docs/technical-spec-v1.md` - replace SQLite/LanceDB architecture with Docker/Postgres/Qdrant/file-vault.
- `00docs/development-rules-v1.md` - update persistence/search/job rules.
- `00plans/v1-rough-implementation-plan.md` - replace Stage 2/8/9/10 persistence assumptions and link this migration plan.
- `src/main/backend.ts` - initialize Postgres, Qdrant, file-vault and job queue.
- `src/main/services/index.ts` - inject new dependencies.
- `src/main/services/health-service.ts` - report Docker service health.
- `src/main/services/setup-service.ts` - generate/store local service secrets.
- `src/main/services/files-service.ts` - use file-vault, Postgres metadata and job queue.
- `src/main/services/jobs-service.ts` - use Postgres job queue.
- `src/main/services/mappers.ts` - stop exposing raw local file paths in renderer DTOs.
- `src/main/db/schema.ts` - update Kysely row types for Postgres `jsonb`, booleans and timestamps.
- `src/main/db/repositories/*` - keep repository names, switch implementations to Postgres-compatible Kysely.
- `src/main/search/message-search.ts` - switch from SQLite FTS5 to Postgres full-text search.
- `src/shared/ipc/contracts.ts` - update health/file DTOs if service status changes require new fields.
- `tests/main/**/*` - update database/search/service expectations.

## Task 1: Architecture Docs Cutover

**Files:**

- Modify: `00docs/technical-spec-v1.md`
- Modify: `00docs/development-rules-v1.md`
- Modify: `00plans/v1-rough-implementation-plan.md`
- Read: `00docs/docker-backend-stack-v1.md`

- [ ] **Step 1: Read current architecture docs**

Run:

```powershell
Get-Content -Raw -Encoding UTF8 00docs\technical-spec-v1.md
Get-Content -Raw -Encoding UTF8 00docs\development-rules-v1.md
Get-Content -Raw -Encoding UTF8 00docs\docker-backend-stack-v1.md
Get-Content -Raw -Encoding UTF8 00plans\v1-rough-implementation-plan.md
```

Expected: docs still mention SQLite/LanceDB in technical spec and rough plan, and Docker stack doc mentions Postgres/Qdrant/file-vault.

- [ ] **Step 2: Update technical spec**

Replace the `## База данных` section with the new canonical database decision:

```markdown
## База данных

### Canonical database

Выбор v1: `Postgres` в локальном Docker Compose stack.

Postgres хранит canonical state приложения:

- настройки приложения и локальные service secrets;
- провайдеры и модели;
- проекты;
- сессии;
- сообщения;
- файлы и metadata;
- background jobs;
- memory events, items и candidates;
- summaries;
- story/RP entities, events и relations.

Причины выбора:

- память и storytelling/RP требуют строгой целостности, связей, транзакций и audit trail;
- тяжелые native/storage процессы не должны жить внутри Electron host;
- Postgres хорошо совмещает relational model и `jsonb` для гибких story attributes;
- Docker держит тяжелые сервисы изолированно от host.
```

Replace the semantic search section with:

```markdown
### Семантический поиск

Выбор v1: `Qdrant` в локальном Docker Compose stack.

Qdrant хранит rebuildable semantic indexes для:

- chunks файлов;
- long-term memories;
- story/RP entities;
- story/RP events;
- conversation summaries;
- memory deduplication.

Postgres остается source of truth. Qdrant points всегда содержат stable IDs,
которые указывают на строки Postgres.
```

Replace background jobs section with:

```markdown
## Background jobs

Фоновые задачи хранятся в Postgres и исполняются worker-процессом.

Worker claims jobs через `FOR UPDATE SKIP LOCKED`, пишет progress/result/error
обратно в Postgres, а `LISTEN/NOTIFY` используется только как wake-up механизм.
Redis не входит в v1.
```

- [ ] **Step 3: Update development rules**

Change persistence bullets to:

```markdown
- Canonical domain persistence lives in Postgres through the main/backend service layer.
- SQL-first Postgres migrations live in `migrations/postgres`.
- Renderer code never connects to Postgres, Qdrant, file-vault, Docker, or Node APIs directly.
- Any service exposed to the host must bind to `127.0.0.1` and use approved ports from `00docs/docker-backend-stack-v1.md`.
- Background jobs are durable Postgres rows; Redis is not part of v1 unless this architecture document is changed.
```

- [ ] **Step 4: Update rough plan**

At the top architecture summary, replace SQLite/LanceDB with:

```markdown
**Architecture:** Electron-приложение с React renderer, Node/Electron main process как orchestration layer, Docker Compose backend stack, Postgres как canonical database, Qdrant как semantic/vector memory index, custom file-vault для bytes и Postgres-backed durable jobs. Renderer работает только через typed IPC; тяжелая обработка уходит в worker/container boundary.
```

Add this line under strategy:

```markdown
**Migration plan:** `00plans/v1-docker-postgres-qdrant-migration-plan.md`.
```

- [ ] **Step 5: Verify docs**

Run:

```powershell
rg "SQLite|LanceDB|FTS5|pgvector|Redis|MinIO" 00docs\technical-spec-v1.md 00docs\development-rules-v1.md 00plans\v1-rough-implementation-plan.md
```

Expected: remaining mentions are either historical exclusions, explicit "not used" decisions, or old stage references intentionally rewritten in this task.

- [ ] **Step 6: Commit docs**

Run:

```powershell
git add 00docs/technical-spec-v1.md 00docs/development-rules-v1.md 00plans/v1-rough-implementation-plan.md
git commit -m "docs: align v1 backend architecture"
```

Expected: commit succeeds.

## Task 2: Dependencies, Scripts And Docker Verification

**Files:**

- Modify: `package.json`
- Modify: `package-lock.json`
- Test: `tests/main/docker-stack.test.ts`

- [ ] **Step 1: Add script expectations test**

Create `tests/main/docker-stack.test.ts`:

```ts
// @vitest-environment node

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const packageJson = require('../../package.json') as {
  readonly scripts: Record<string, string>;
};

describe('Docker backend stack scripts', () => {
  it('exposes stable dev stack commands', () => {
    expect(packageJson.scripts['docker:dev:up']).toBe(
      'docker compose -f docker-compose.dev.yml up -d --build',
    );
    expect(packageJson.scripts['docker:dev:down']).toBe(
      'docker compose -f docker-compose.dev.yml down',
    );
    expect(packageJson.scripts['docker:dev:ps']).toBe(
      'docker compose -f docker-compose.dev.yml ps',
    );
    expect(packageJson.scripts['docker:dev:logs']).toBe(
      'docker compose -f docker-compose.dev.yml logs -f',
    );
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run:

```powershell
npm run test -- tests/main/docker-stack.test.ts
```

Expected: FAIL because Docker scripts do not exist.

- [ ] **Step 3: Install Postgres and Qdrant clients**

Run:

```powershell
npm install pg @qdrant/js-client-rest
npm install --save-dev @types/pg
```

Expected: `package.json` and `package-lock.json` include exact versions because `.npmrc` has `save-exact=true`.

- [ ] **Step 4: Add Docker scripts**

Modify `package.json` scripts:

```json
{
  "docker:dev:up": "docker compose -f docker-compose.dev.yml up -d --build",
  "docker:dev:down": "docker compose -f docker-compose.dev.yml down",
  "docker:dev:ps": "docker compose -f docker-compose.dev.yml ps",
  "docker:dev:logs": "docker compose -f docker-compose.dev.yml logs -f",
  "docker:prod:config": "docker compose -f docker-compose.prod.yml config"
}
```

Keep existing `rebuild:native:*` scripts until Task 12 removes SQLite dependencies.

- [ ] **Step 5: Validate compose and tests**

Run:

```powershell
npm run docker:dev:ps
$env:INFINITY_POSTGRES_PASSWORD='prod-postgres-secret'
$env:INFINITY_QDRANT_API_KEY='prod-qdrant-secret'
$env:INFINITY_FILE_VAULT_TOKEN='prod-file-vault-secret'
npm run docker:prod:config
npm run test -- tests/main/docker-stack.test.ts
```

Expected:

- dev stack command prints running or stopped service table;
- prod compose config validates when required env vars are supplied by the shell or `.env`;
- test passes.

- [ ] **Step 6: Commit dependencies and scripts**

Run:

```powershell
git add package.json package-lock.json tests/main/docker-stack.test.ts
git commit -m "chore: add docker backend client dependencies"
```

Expected: commit succeeds.

## Task 3: Local Services Configuration And Secrets

**Files:**

- Create: `src/main/config/local-services.ts`
- Test: `tests/main/config/local-services.test.ts`
- Modify: `src/main/services/setup-service.ts`
- Modify: `src/main/services/health-service.ts`

- [ ] **Step 1: Write config tests**

Create `tests/main/config/local-services.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  buildLocalServicesConfig,
  createFileVaultToken,
  localServicePorts,
} from '@main/config/local-services';

describe('local services config', () => {
  it('uses approved localhost ports', () => {
    expect(localServicePorts).toEqual({
      postgres: 17001,
      qdrant: 17002,
      fileVault: 17003,
      pgAdmin: 17004,
    });
  });

  it('builds localhost service URLs', () => {
    expect(buildLocalServicesConfig({ fileVaultToken: 'token' })).toMatchObject({
      postgres: {
        host: '127.0.0.1',
        port: 17001,
        database: 'infinity_chat',
        user: 'infinity',
      },
      qdrant: {
        url: 'http://127.0.0.1:17002',
      },
      fileVault: {
        url: 'http://127.0.0.1:17003',
        token: 'token',
      },
    });
  });

  it('generates a non-empty hidden file-vault token', () => {
    const token = createFileVaultToken();

    expect(token).toMatch(/^[A-Za-z0-9_-]{43,}$/);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/config/local-services.test.ts
```

Expected: FAIL because config module does not exist.

- [ ] **Step 3: Implement local service config**

Create `src/main/config/local-services.ts`:

```ts
import { randomBytes } from 'node:crypto';

export const localServicePorts = {
  postgres: 17001,
  qdrant: 17002,
  fileVault: 17003,
  pgAdmin: 17004,
} as const;

export interface LocalServicesConfig {
  readonly postgres: {
    readonly host: string;
    readonly port: number;
    readonly database: string;
    readonly user: string;
    readonly password: string;
  };
  readonly qdrant: {
    readonly url: string;
    readonly apiKey?: string;
  };
  readonly fileVault: {
    readonly url: string;
    readonly token: string;
  };
}

export interface LocalServicesConfigInput {
  readonly fileVaultToken: string;
  readonly postgresPassword?: string;
  readonly qdrantApiKey?: string;
}

export function createFileVaultToken(): string {
  return randomBytes(32).toString('base64url');
}

export function buildLocalServicesConfig(input: LocalServicesConfigInput): LocalServicesConfig {
  return {
    postgres: {
      host: process.env.INFINITY_POSTGRES_HOST ?? '127.0.0.1',
      port: Number.parseInt(
        process.env.INFINITY_POSTGRES_PORT ?? String(localServicePorts.postgres),
        10,
      ),
      database: process.env.INFINITY_POSTGRES_DB ?? 'infinity_chat',
      user: process.env.INFINITY_POSTGRES_USER ?? 'infinity',
      password:
        process.env.INFINITY_POSTGRES_PASSWORD ??
        input.postgresPassword ??
        'infinity_dev',
    },
    qdrant: {
      url: process.env.INFINITY_QDRANT_URL ?? `http://127.0.0.1:${localServicePorts.qdrant}`,
      apiKey: process.env.INFINITY_QDRANT_API_KEY ?? input.qdrantApiKey,
    },
    fileVault: {
      url:
        process.env.INFINITY_FILE_VAULT_URL ??
        `http://127.0.0.1:${localServicePorts.fileVault}`,
      token: process.env.INFINITY_FILE_VAULT_TOKEN ?? input.fileVaultToken,
    },
  };
}
```

- [ ] **Step 4: Store token during setup**

Modify setup service so first setup writes a hidden app setting:

```ts
await repositories.appSettings.setJson('localServices.fileVaultToken', createFileVaultToken());
```

If setup can be re-run, keep an existing token:

```ts
const existingToken = await repositories.appSettings.getJson<string>(
  'localServices.fileVaultToken',
);
const fileVaultToken = existingToken ?? createFileVaultToken();
```

- [ ] **Step 5: Expose service health inputs**

Modify health service to accept `LocalServicesConfig` and report:

```ts
{
  postgres: 'ok' | 'error',
  qdrant: 'ok' | 'error',
  fileVault: 'ok' | 'error'
}
```

Keep provider/model health unchanged.

- [ ] **Step 6: Run tests**

Run:

```powershell
npm run test -- tests/main/config/local-services.test.ts tests/main/services/setup-service.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit**

Run:

```powershell
git add src/main/config/local-services.ts src/main/services/setup-service.ts src/main/services/health-service.ts tests/main/config/local-services.test.ts tests/main/services/setup-service.test.ts
git commit -m "feat: add local service configuration"
```

Expected: commit succeeds.

## Task 4: Postgres Migration Runner And Schema

**Files:**

- Create: `migrations/postgres/0001_initial_schema.sql`
- Create: `src/main/db/postgres-migrations.ts`
- Create: `src/main/db/postgres-migration-runner.ts`
- Create: `tests/main/db/postgres-test-db.ts`
- Test: `tests/main/db/postgres-migration-runner.test.ts`

- [ ] **Step 1: Write migration runner test**

Create `tests/main/db/postgres-migration-runner.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { createPostgresTestDb } from './postgres-test-db';

describe('Postgres migration runner', () => {
  it('applies migrations once and records them', async () => {
    const fixture = await createPostgresTestDb();

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      await runPostgresMigrations(fixture.pool, postgresMigrations);

      const tables = await fixture.pool.query<{ table_name: string }>(
        "select table_name from information_schema.tables where table_schema = 'public'",
      );
      const applied = await fixture.pool.query<{ id: string }>(
        'select id from schema_migrations order by id',
      );

      expect(tables.rows.map((row) => row.table_name)).toEqual(
        expect.arrayContaining([
          'app_settings',
          'providers',
          'provider_models',
          'projects',
          'sessions',
          'messages',
          'files',
          'background_jobs',
          'memory_items',
          'memory_events',
          'memory_candidates',
          'summaries',
        ]),
      );
      expect(applied.rows.map((row) => row.id)).toContain('0001_initial_schema');
    } finally {
      await fixture.cleanup();
    }
  });
});
```

- [ ] **Step 2: Add Postgres test helper**

Create `tests/main/db/postgres-test-db.ts`:

```ts
import pg from 'pg';
import { randomId } from '@main/db/ids';

const { Pool } = pg;

export async function createPostgresTestDb() {
  const databaseUrl =
    process.env.INFINITY_TEST_POSTGRES_URL ??
    'postgres://infinity:infinity_dev@127.0.0.1:17001/infinity_chat';
  const schemaName = `test_${randomId().replace(/-/g, '_')}`;
  const adminPool = new Pool({ connectionString: databaseUrl });

  await adminPool.query(`create schema ${schemaName}`);

  const pool = new Pool({
    connectionString: databaseUrl,
    options: `-c search_path=${schemaName},public`,
  });

  return {
    pool,
    schemaName,
    async cleanup() {
      await pool.end();
      await adminPool.query(`drop schema if exists ${schemaName} cascade`);
      await adminPool.end();
    },
  };
}
```

- [ ] **Step 3: Run test to verify it fails**

Run:

```powershell
npm run docker:dev:up
npm run test -- tests/main/db/postgres-migration-runner.test.ts
```

Expected: FAIL because migration registry and runner do not exist.

- [ ] **Step 4: Create Postgres initial migration**

Create `migrations/postgres/0001_initial_schema.sql` by translating `migrations/0001_initial_schema.sql`:

- `TEXT` ids stay `text`.
- `INTEGER` booleans become `boolean`.
- `*_json TEXT` columns become `*_json jsonb`.
- timestamp strings become `timestamptz`.
- defaults use `now()`.
- SQLite triggers become Postgres `plpgsql` trigger functions.
- `messages_fts` virtual table becomes a generated `tsvector` column or trigger-maintained `search_vector`.

Use this pattern for JSON and booleans:

```sql
CREATE TABLE app_settings (
  key text PRIMARY KEY,
  value_json jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE providers (
  id text PRIMARY KEY,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('mock', 'openai-compatible')),
  base_url text,
  enabled boolean NOT NULL DEFAULT true,
  settings_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
```

Use this pattern for messages search:

```sql
ALTER TABLE messages
ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (
  to_tsvector('simple', content)
) STORED;

CREATE INDEX idx_messages_search_vector ON messages USING gin(search_vector);
```

Keep every current table and current project-scope validation rule from SQLite.

- [ ] **Step 5: Register migrations**

Create `src/main/db/postgres-migrations.ts`:

```ts
import initialSchemaSql from '../../../migrations/postgres/0001_initial_schema.sql?raw';

export interface PostgresMigration {
  readonly id: string;
  readonly sql: string;
}

export const postgresMigrations: readonly PostgresMigration[] = [
  {
    id: '0001_initial_schema',
    sql: initialSchemaSql,
  },
];
```

- [ ] **Step 6: Implement migration runner**

Create `src/main/db/postgres-migration-runner.ts`:

```ts
import type pg from 'pg';
import type { PostgresMigration } from './postgres-migrations';

export async function runPostgresMigrations(
  pool: pg.Pool,
  migrations: readonly PostgresMigration[],
): Promise<void> {
  const client = await pool.connect();

  try {
    await client.query('begin');
    await client.query(`
      create table if not exists schema_migrations (
        id text primary key,
        applied_at timestamptz not null default now()
      )
    `);

    for (const migration of migrations) {
      const existing = await client.query('select id from schema_migrations where id = $1', [
        migration.id,
      ]);

      if (existing.rowCount === 0) {
        await client.query(migration.sql);
        await client.query('insert into schema_migrations (id) values ($1)', [migration.id]);
      }
    }

    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}
```

- [ ] **Step 7: Run migration tests**

Run:

```powershell
npm run docker:dev:up
npm run test -- tests/main/db/postgres-migration-runner.test.ts
```

Expected: PASS.

- [ ] **Step 8: Commit**

Run:

```powershell
git add migrations/postgres src/main/db/postgres-migrations.ts src/main/db/postgres-migration-runner.ts tests/main/db/postgres-test-db.ts tests/main/db/postgres-migration-runner.test.ts
git commit -m "feat: add postgres migration foundation"
```

Expected: commit succeeds.

## Task 5: Postgres Connection And Repository Cutover

**Files:**

- Create: `src/main/db/postgres.ts`
- Modify: `src/main/db/schema.ts`
- Modify: `src/main/db/repositories/*`
- Modify: `src/main/backend.ts`
- Modify: `src/main/services/index.ts`
- Test: `tests/main/db/postgres-repositories.test.ts`
- Modify: existing repository/service tests under `tests/main/db` and `tests/main/services`

- [ ] **Step 1: Write repository integration test**

Create `tests/main/db/postgres-repositories.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createRepositories } from '@main/db/repositories';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { createPostgresKysely } from '@main/db/postgres';
import { createPostgresTestDb } from './postgres-test-db';

describe('Postgres repositories', () => {
  it('creates a project, default session, messages and jobs', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);

      const project = await repos.projects.createProject({
        title: 'Docker Memory',
        type: 'chat',
        tags: ['docker'],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Default',
      });
      const message = await repos.messages.createMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Привет из Postgres',
        metadata: {},
      });
      const job = await repos.jobs.createJob({
        type: 'health.check',
        scopeType: 'app',
        userStatus: 'Проверяем сервисы',
        details: {},
      });

      expect(project.title).toBe('Docker Memory');
      expect(session.project_id).toBe(project.id);
      expect(message.content).toContain('Postgres');
      expect(job.status).toBe('queued');
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run:

```powershell
npm run docker:dev:up
npm run test -- tests/main/db/postgres-repositories.test.ts
```

Expected: FAIL because Postgres Kysely factory does not exist and repositories still assume SQLite shapes.

- [ ] **Step 3: Implement Postgres Kysely factory**

Create `src/main/db/postgres.ts`:

```ts
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { Database } from './schema';
import type { LocalServicesConfig } from '@main/config/local-services';

const { Pool } = pg;

export function createPostgresPool(config: LocalServicesConfig['postgres']): pg.Pool {
  return new Pool({
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password: config.password,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 2_000,
  });
}

export function createPostgresKysely(pool: pg.Pool): Kysely<Database> {
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool }),
  });
}
```

- [ ] **Step 4: Update schema row types**

Modify `src/main/db/schema.ts`:

- boolean DB columns become `boolean`;
- `*_json` columns use a `JsonValue`/`JsonObject` type instead of `string`;
- timestamps remain `string` at service DTO boundaries but DB rows can use `Date | string` if Kysely returns dates from `pg`.

Use this type alias:

```ts
export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { readonly [key: string]: JsonValue };
```

- [ ] **Step 5: Update repositories**

Update repositories to:

- pass JSON values directly to `jsonb` columns;
- read JSON values without `JSON.parse` when `pg` returns objects;
- use `true`/`false` instead of `1`/`0`;
- avoid SQLite-only `insert ... returning` assumptions that differ in Postgres;
- use Postgres transactions through Kysely.

Example JSON helper:

```ts
export function normalizeJsonObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  return {};
}
```

- [ ] **Step 6: Update backend initialization**

Modify `src/main/backend.ts` to:

1. load local service config;
2. create `pg.Pool`;
3. run Postgres migrations;
4. create Kysely;
5. create repositories;
6. dispose Kysely and pool on shutdown.

- [ ] **Step 7: Run repository and service tests**

Run:

```powershell
npm run docker:dev:up
npm run test -- tests/main/db/postgres-repositories.test.ts tests/main/services/backend-services.test.ts tests/main/services/setup-service.test.ts tests/main/services/provider-settings-service.test.ts
```

Expected: PASS.

- [ ] **Step 8: Commit**

Run:

```powershell
git add src/main/db src/main/backend.ts src/main/services tests/main/db tests/main/services
git commit -m "feat: move repositories to postgres"
```

Expected: commit succeeds.

## Task 6: Postgres Text Search Replacement

**Files:**

- Create: `src/main/db/postgres-search.ts`
- Modify: `src/main/search/message-search.ts`
- Modify: `tests/main/db/message-search.test.ts`
- Modify: `tests/main/search/message-search.test.ts`

- [ ] **Step 1: Write Postgres search tests**

Create or update `tests/main/search/message-search.test.ts` with a Postgres-backed fixture:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createRepositories } from '@main/db/repositories';
import { createPostgresKysely } from '@main/db/postgres';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { searchMessages } from '@main/search/message-search';
import { createPostgresTestDb } from '../db/postgres-test-db';

describe('Postgres message search', () => {
  it('finds messages and returns surrounding context', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const project = await repos.projects.createProject({ title: 'Search', type: 'chat', tags: [] });
      const session = await repos.sessions.createSession({ projectId: project.id, title: 'Default' });

      await repos.messages.createMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Первое сообщение',
        metadata: {},
      });
      await repos.messages.createMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Контекст про Postgres и Qdrant',
        metadata: {},
      });

      const result = await searchMessages(db, {
        projectId: project.id,
        query: 'Postgres',
        limit: 10,
      });

      expect(result.items[0]?.message.content).toContain('Postgres');
      expect(result.items[0]?.contextBefore).toHaveLength(1);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/search/message-search.test.ts
```

Expected: FAIL if search still uses SQLite FTS5.

- [ ] **Step 3: Implement Postgres search helper**

Create `src/main/db/postgres-search.ts`:

```ts
import { sql, type Kysely } from 'kysely';
import type { Database } from './schema';

export function plainTextQuery(query: string) {
  return sql`plainto_tsquery('simple', ${query})`;
}

export function rankSearchVector(query: string) {
  return sql<number>`ts_rank_cd(search_vector, ${plainTextQuery(query)})`;
}

export async function searchMessageRows(
  db: Kysely<Database>,
  input: { readonly projectId: string; readonly query: string; readonly limit: number },
) {
  const query = plainTextQuery(input.query);

  return db
    .selectFrom('messages')
    .selectAll()
    .where('project_id', '=', input.projectId)
    .where(sql<boolean>`search_vector @@ ${query}`)
    .orderBy(rankSearchVector(input.query), 'desc')
    .orderBy('created_at', 'desc')
    .limit(input.limit)
    .execute();
}
```

- [ ] **Step 4: Update message search service**

Modify `src/main/search/message-search.ts` to call `searchMessageRows` and keep the existing IPC DTO shape.

- [ ] **Step 5: Run search tests**

Run:

```powershell
npm run test -- tests/main/search/message-search.test.ts tests/main/db/message-search.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

Run:

```powershell
git add src/main/db/postgres-search.ts src/main/search/message-search.ts tests/main/search/message-search.test.ts tests/main/db/message-search.test.ts
git commit -m "feat: move message search to postgres"
```

Expected: commit succeeds.

## Task 7: Postgres Durable Job Queue

**Files:**

- Create: `migrations/postgres/0002_jobs_claiming.sql`
- Modify: `src/main/db/postgres-migrations.ts`
- Create: `src/main/jobs/postgres-job-queue.ts`
- Modify: `src/main/services/jobs-service.ts`
- Test: `tests/main/jobs/postgres-job-queue.test.ts`

- [ ] **Step 1: Write queue tests**

Create `tests/main/jobs/postgres-job-queue.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { createPostgresJobQueue } from '@main/jobs/postgres-job-queue';
import { createPostgresTestDb } from '../db/postgres-test-db';

describe('PostgresJobQueue', () => {
  it('claims one queued job once and records progress', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const queue = createPostgresJobQueue(db, { workerId: 'worker-a' });

      const job = await queue.enqueue({
        type: 'file.ingest',
        scopeType: 'app',
        userStatus: 'Готовим файл',
        details: { fileId: 'file-1' },
      });
      const claimed = await queue.claimNext(['file.ingest']);
      const secondClaim = await queue.claimNext(['file.ingest']);

      expect(claimed?.id).toBe(job.id);
      expect(secondClaim).toBeNull();

      await queue.updateProgress(job.id, {
        progress: 0.5,
        userStatus: 'Индексируем локально',
        detailsPatch: { phase: 'embedding' },
      });
      await queue.complete(job.id, { indexed: true });

      const completed = await queue.getJob(job.id);
      expect(completed?.status).toBe('succeeded');
      expect(completed?.progress).toBe(1);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/jobs/postgres-job-queue.test.ts
```

Expected: FAIL because queue module does not exist.

- [ ] **Step 3: Add job migration**

Create `migrations/postgres/0002_jobs_claiming.sql`:

```sql
ALTER TABLE background_jobs
ADD COLUMN IF NOT EXISTS priority integer NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS run_after timestamptz NOT NULL DEFAULT now(),
ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS max_attempts integer NOT NULL DEFAULT 3,
ADD COLUMN IF NOT EXISTS locked_by text,
ADD COLUMN IF NOT EXISTS locked_at timestamptz,
ADD COLUMN IF NOT EXISTS result_json jsonb;

CREATE INDEX IF NOT EXISTS idx_background_jobs_claim
ON background_jobs (status, run_after, priority DESC, created_at)
WHERE status = 'queued';
```

Register migration in `src/main/db/postgres-migrations.ts`.

- [ ] **Step 4: Implement queue claim query**

Create `src/main/jobs/postgres-job-queue.ts` with this claim pattern:

```ts
const claimed = await db
  .updateTable('background_jobs')
  .set({
    status: 'running',
    locked_by: workerId,
    locked_at: sql`now()`,
    started_at: sql`coalesce(started_at, now())`,
    attempts: sql`attempts + 1`,
    updated_at: sql`now()`,
  })
  .where(
    'id',
    '=',
    sql<string>`(
      select id
      from background_jobs
      where status = 'queued'
        and run_after <= now()
        and type = any(${types})
      order by priority desc, created_at asc
      for update skip locked
      limit 1
    )`,
  )
  .returningAll()
  .executeTakeFirst();
```

Expose methods:

```ts
enqueue(input): Promise<BackgroundJobRow>
claimNext(types): Promise<BackgroundJobRow | null>
updateProgress(jobId, input): Promise<BackgroundJobRow>
complete(jobId, result): Promise<BackgroundJobRow>
fail(jobId, error): Promise<BackgroundJobRow>
getJob(jobId): Promise<BackgroundJobRow | null>
```

- [ ] **Step 5: Update jobs service**

Modify `src/main/services/jobs-service.ts` to delegate to `PostgresJobQueue` while preserving IPC DTOs.

- [ ] **Step 6: Run tests**

Run:

```powershell
npm run test -- tests/main/jobs/postgres-job-queue.test.ts tests/main/services/backend-services.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit**

Run:

```powershell
git add migrations/postgres/0002_jobs_claiming.sql src/main/db/postgres-migrations.ts src/main/jobs/postgres-job-queue.ts src/main/services/jobs-service.ts tests/main/jobs/postgres-job-queue.test.ts tests/main/services/backend-services.test.ts
git commit -m "feat: add postgres job queue"
```

Expected: commit succeeds.

## Task 8: file-vault Client And File Metadata Cutover

**Files:**

- Create: `src/main/files/file-vault-client.ts`
- Modify: `src/main/services/files-service.ts`
- Modify: `src/main/services/mappers.ts`
- Modify: `src/shared/ipc/contracts.ts`
- Test: `tests/main/files/file-vault-client.test.ts`
- Test: `tests/main/services/files-service.test.ts`

- [ ] **Step 1: Write file-vault client test**

Create `tests/main/files/file-vault-client.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createFileVaultClient } from '@main/files/file-vault-client';

describe('file-vault client', () => {
  it('stores, reads, stats and deletes bytes through the dev service', async () => {
    const client = createFileVaultClient({
      url: process.env.INFINITY_FILE_VAULT_URL ?? 'http://127.0.0.1:17003',
      token: process.env.INFINITY_FILE_VAULT_TOKEN ?? 'infinity-dev-file-vault-token',
    });
    const fileId = `test-${Date.now()}`;

    const stored = await client.put(fileId, new Blob(['hello vault']));
    const bytes = await client.get(fileId);
    const head = await client.head(fileId);
    await client.delete(fileId);

    expect(stored).toMatchObject({ fileId, sizeBytes: 11 });
    expect(await bytes.text()).toBe('hello vault');
    expect(head.sizeBytes).toBe(11);
    await expect(client.get(fileId)).rejects.toMatchObject({ status: 404 });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```powershell
npm run docker:dev:up
npm run test -- tests/main/files/file-vault-client.test.ts
```

Expected: FAIL because file-vault client does not exist.

- [ ] **Step 3: Implement file-vault client**

Create `src/main/files/file-vault-client.ts`:

```ts
export interface FileVaultConfig {
  readonly url: string;
  readonly token: string;
}

export interface StoredFileResult {
  readonly fileId: string;
  readonly sha256: string;
  readonly sizeBytes: number;
}

export class FileVaultError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function createFileVaultClient(config: FileVaultConfig) {
  const headers = { Authorization: `Bearer ${config.token}` };

  async function ensureOk(response: Response) {
    if (!response.ok) {
      throw new FileVaultError(`file-vault request failed: ${response.status}`, response.status);
    }
  }

  return {
    async put(fileId: string, body: BodyInit): Promise<StoredFileResult> {
      const response = await fetch(`${config.url}/files/${encodeURIComponent(fileId)}`, {
        method: 'PUT',
        headers,
        body,
      });
      await ensureOk(response);
      return (await response.json()) as StoredFileResult;
    },
    async get(fileId: string): Promise<Blob> {
      const response = await fetch(`${config.url}/files/${encodeURIComponent(fileId)}`, { headers });
      await ensureOk(response);
      return response.blob();
    },
    async head(fileId: string): Promise<{ readonly sizeBytes: number }> {
      const response = await fetch(`${config.url}/files/${encodeURIComponent(fileId)}`, {
        method: 'HEAD',
        headers,
      });
      await ensureOk(response);
      return { sizeBytes: Number(response.headers.get('content-length') ?? 0) };
    },
    async delete(fileId: string): Promise<void> {
      const response = await fetch(`${config.url}/files/${encodeURIComponent(fileId)}`, {
        method: 'DELETE',
        headers,
      });
      await ensureOk(response);
    },
  };
}
```

- [ ] **Step 4: Update file DTO privacy**

Modify `src/shared/ipc/contracts.ts` and `src/main/services/mappers.ts` so renderer-facing `FileDto` does not include `filePath`, `storageKey`, or absolute paths.

Renderer DTO should include:

```ts
{
  id,
  projectId,
  sessionId,
  originalName,
  mimeType,
  sha256,
  sizeBytes,
  status,
  metadata,
  createdAt,
  updatedAt
}
```

- [ ] **Step 5: Update files service**

Modify `src/main/services/files-service.ts`:

- native picker path stays in main only;
- main streams selected bytes to file-vault with generated `fileId`;
- Postgres `files` row stores `storage_key = fileId`;
- UI receives no raw path;
- text files enqueue `file.ingest`;
- images register without RAG job.

- [ ] **Step 6: Run tests**

Run:

```powershell
npm run test -- tests/main/files/file-vault-client.test.ts tests/main/services/files-service.test.ts tests/shared/ipc-contracts.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit**

Run:

```powershell
git add src/main/files/file-vault-client.ts src/main/services/files-service.ts src/main/services/mappers.ts src/shared/ipc/contracts.ts tests/main/files/file-vault-client.test.ts tests/main/services/files-service.test.ts tests/shared/ipc-contracts.test.ts
git commit -m "feat: store files in local file vault"
```

Expected: commit succeeds.

## Task 9: Qdrant Semantic Index Foundation

**Files:**

- Create: `src/main/rag/qdrant-client.ts`
- Create: `src/main/rag/qdrant-collections.ts`
- Create: `src/main/rag/semantic-index.ts`
- Test: `tests/main/rag/qdrant-collections.test.ts`
- Test: `tests/main/rag/semantic-index.test.ts`

- [ ] **Step 1: Write Qdrant collection tests**

Create `tests/main/rag/qdrant-collections.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createQdrantClient } from '@main/rag/qdrant-client';
import { ensureInfinityCollections, qdrantCollections } from '@main/rag/qdrant-collections';

describe('Qdrant collections', () => {
  it('creates required semantic memory collections', async () => {
    const client = createQdrantClient({
      url: process.env.INFINITY_QDRANT_URL ?? 'http://127.0.0.1:17002',
    });

    await ensureInfinityCollections(client, { vectorSize: 64 });

    const collections = await client.getCollections();
    const names = collections.collections.map((collection) => collection.name);

    expect(names).toEqual(expect.arrayContaining(Object.values(qdrantCollections)));
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```powershell
npm run docker:dev:up
npm run test -- tests/main/rag/qdrant-collections.test.ts
```

Expected: FAIL because Qdrant modules do not exist.

- [ ] **Step 3: Implement Qdrant client factory**

Create `src/main/rag/qdrant-client.ts`:

```ts
import { QdrantClient } from '@qdrant/js-client-rest';

export interface QdrantConfig {
  readonly url: string;
  readonly apiKey?: string;
}

export function createQdrantClient(config: QdrantConfig): QdrantClient {
  return new QdrantClient({
    url: config.url,
    apiKey: config.apiKey,
  });
}
```

- [ ] **Step 4: Implement collections**

Create `src/main/rag/qdrant-collections.ts`:

```ts
import type { QdrantClient } from '@qdrant/js-client-rest';

export const qdrantCollections = {
  knowledgeChunks: 'knowledge_chunks',
  memories: 'memories',
  narrativeEntities: 'narrative_entities',
  narrativeEvents: 'narrative_events',
  conversationContext: 'conversation_context',
} as const;

export async function ensureInfinityCollections(
  client: QdrantClient,
  input: { readonly vectorSize: number },
): Promise<void> {
  const existing = await client.getCollections();
  const names = new Set(existing.collections.map((collection) => collection.name));

  for (const name of Object.values(qdrantCollections)) {
    if (!names.has(name)) {
      await client.createCollection(name, {
        vectors: {
          size: input.vectorSize,
          distance: 'Cosine',
        },
      });
    }
  }
}
```

- [ ] **Step 5: Implement app-facing semantic index**

Create `src/main/rag/semantic-index.ts`:

```ts
export interface SemanticPoint {
  readonly id: string;
  readonly vector: readonly number[];
  readonly payload: Record<string, string | number | boolean | null>;
}

export interface SemanticIndex {
  readonly upsert: (
    collection: string,
    points: readonly SemanticPoint[],
  ) => Promise<void>;
  readonly search: (
    collection: string,
    input: {
      readonly vector: readonly number[];
      readonly limit: number;
      readonly filter?: Record<string, string | number | boolean>;
    },
  ) => Promise<readonly { readonly id: string; readonly score: number }[]>;
  readonly deleteByIds: (collection: string, ids: readonly string[]) => Promise<void>;
}
```

Implement Qdrant-backed adapter in the same file or `src/main/rag/qdrant-semantic-index.ts` if it grows beyond 150 lines.

- [ ] **Step 6: Run Qdrant tests**

Run:

```powershell
npm run test -- tests/main/rag/qdrant-collections.test.ts tests/main/rag/semantic-index.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit**

Run:

```powershell
git add src/main/rag tests/main/rag
git commit -m "feat: add qdrant semantic index"
```

Expected: commit succeeds.

## Task 10: Files And RAG Pipeline On Docker Backend

**Files:**

- Create: `migrations/postgres/0003_files_and_chunks.sql`
- Modify: `src/main/db/postgres-migrations.ts`
- Create: `src/main/files/file-types.ts`
- Create: `src/main/files/file-parser.ts`
- Create: `src/main/files/text-chunker.ts`
- Create: `src/main/files/file-ingestion-pipeline.ts`
- Create: `src/main/files/file-ingestion-worker.ts`
- Modify: `src/main/services/files-service.ts`
- Test: `tests/main/files/file-types.test.ts`
- Test: `tests/main/files/text-chunker.test.ts`
- Test: `tests/main/files/file-ingestion-pipeline.test.ts`

- [ ] **Step 1: Add chunk migration**

Create `migrations/postgres/0003_files_and_chunks.sql`:

```sql
ALTER TABLE files
ADD COLUMN IF NOT EXISTS storage_key text,
ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'unknown'
  CHECK (kind IN ('unknown', 'rag-text', 'image-attachment'));

CREATE TABLE IF NOT EXISTS file_chunks (
  id text PRIMARY KEY,
  file_id text NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id text REFERENCES sessions(id) ON DELETE SET NULL,
  chunk_index integer NOT NULL,
  content text NOT NULL,
  token_estimate integer NOT NULL,
  char_start integer NOT NULL,
  char_end integer NOT NULL,
  embedding_status text NOT NULL DEFAULT 'pending'
    CHECK (embedding_status IN ('pending', 'embedded', 'error')),
  vector_id text,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (file_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_file_chunks_file_index ON file_chunks(file_id, chunk_index);
CREATE INDEX IF NOT EXISTS idx_file_chunks_project ON file_chunks(project_id, file_id);
CREATE INDEX IF NOT EXISTS idx_file_chunks_search ON file_chunks USING gin(search_vector);
```

- [ ] **Step 2: Write pipeline tests**

Create `tests/main/files/file-ingestion-pipeline.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { runFileIngestionPipeline } from '@main/files/file-ingestion-pipeline';

describe('file ingestion pipeline', () => {
  it('reads bytes from file-vault, writes chunks to Postgres and vectors to Qdrant', async () => {
    const result = await runFileIngestionPipeline({
      fileId: 'fixture-file',
      projectId: 'project-1',
      sessionId: 'session-1',
      originalName: 'notes.md',
      text: '# Notes\n\nPostgres and Qdrant are the new memory substrate.',
      embeddingRuntime: {
        name: 'local-hash-v1',
        version: '1',
        dimensions: 64,
        embed: async (texts) => texts.map(() => Array.from({ length: 64 }, (_, index) => index / 64)),
      },
      repositories: fixtureRepositories,
      semanticIndex: fixtureSemanticIndex,
      collectionName: 'knowledge_chunks',
    });

    expect(result.chunkCount).toBeGreaterThan(0);
    expect(result.vectorIds[0]).toContain('fixture-file');
  });
});
```

Use fixture repositories and semantic index fakes in the test file so the first red failure is missing pipeline code, not Docker availability.

- [ ] **Step 3: Run tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/files/file-ingestion-pipeline.test.ts
```

Expected: FAIL because pipeline does not exist.

- [ ] **Step 4: Implement file type detection**

Support:

- RAG text: `.txt`, `.md`, `text/plain`, `text/markdown`, `text/x-markdown`.
- Image attachment: `.jpg`, `.jpeg`, `.png`, `.webp`, `.gif`.

Reject unsupported files before sending bytes to file-vault.

- [ ] **Step 5: Implement parser and chunker**

Parser:

- UTF-8 only;
- strip BOM;
- reject empty text;
- reject binary-looking text.

Chunker:

- `targetChars: 1200`;
- `overlapChars: 180`;
- `minChunkChars: 120`;
- preserve `charStart` and `charEnd`.

- [ ] **Step 6: Implement pipeline**

Pipeline order:

1. mark file `parsing`;
2. read bytes from file-vault or receive worker text payload;
3. parse text;
4. mark file `chunking`;
5. chunk text;
6. mark file `embedding`;
7. create embeddings;
8. upsert Qdrant points in `knowledge_chunks`;
9. replace Postgres `file_chunks`;
10. mark file `indexed`;
11. complete job.

Rollback rule:

- if Qdrant upsert succeeds but Postgres chunk replace fails, delete newly inserted Qdrant point IDs;
- once Postgres chunk replace succeeds, do not remove vectors under those chunk rows.

- [ ] **Step 7: Run file tests**

Run:

```powershell
npm run test -- tests/main/files/file-types.test.ts tests/main/files/text-chunker.test.ts tests/main/files/file-ingestion-pipeline.test.ts tests/main/services/files-service.test.ts
```

Expected: PASS.

- [ ] **Step 8: Commit**

Run:

```powershell
git add migrations/postgres/0003_files_and_chunks.sql src/main/db/postgres-migrations.ts src/main/files src/main/services/files-service.ts tests/main/files tests/main/services/files-service.test.ts
git commit -m "feat: add docker-backed file ingestion"
```

Expected: commit succeeds.

## Task 11: Story And Memory Foundations For Future RP

**Files:**

- Create: `migrations/postgres/0004_story_memory_foundations.sql`
- Modify: `src/main/db/postgres-migrations.ts`
- Create: `src/main/story/story-repositories.ts`
- Create: `src/main/memory/semantic-memory-index.ts`
- Test: `tests/main/story/story-repositories.test.ts`
- Test: `tests/main/memory/semantic-memory-index.test.ts`

- [ ] **Step 1: Add story/RP schema migration**

Create `migrations/postgres/0004_story_memory_foundations.sql`:

```sql
CREATE TABLE IF NOT EXISTS story_entity_kinds (
  id text PRIMARY KEY,
  label text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO story_entity_kinds (id, label)
VALUES
  ('character', 'Character'),
  ('location', 'Location'),
  ('faction', 'Faction'),
  ('item', 'Item'),
  ('quest', 'Quest'),
  ('rule', 'Rule'),
  ('species', 'Species'),
  ('magic-system', 'Magic System')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS story_entities (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind_id text NOT NULL REFERENCES story_entity_kinds(id),
  name text NOT NULL,
  summary text NOT NULL DEFAULT '',
  visibility text NOT NULL DEFAULT 'private'
    CHECK (visibility IN ('private', 'assistant-visible', 'user-visible')),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'archived', 'deleted')),
  attributes_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS story_events (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id text REFERENCES sessions(id) ON DELETE SET NULL,
  scene_key text,
  story_time text,
  status text NOT NULL DEFAULT 'canon'
    CHECK (status IN ('draft', 'canon', 'alternate', 'archived')),
  summary text NOT NULL,
  source_message_id text REFERENCES messages(id) ON DELETE SET NULL,
  attributes_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS story_event_entities (
  event_id text NOT NULL REFERENCES story_events(id) ON DELETE CASCADE,
  entity_id text NOT NULL REFERENCES story_entities(id) ON DELETE CASCADE,
  role text NOT NULL,
  PRIMARY KEY (event_id, entity_id, role)
);

CREATE TABLE IF NOT EXISTS story_relations (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source_entity_id text NOT NULL REFERENCES story_entities(id) ON DELETE CASCADE,
  target_entity_id text NOT NULL REFERENCES story_entities(id) ON DELETE CASCADE,
  relation_type text NOT NULL,
  strength integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'archived', 'deleted')),
  visibility text NOT NULL DEFAULT 'private'
    CHECK (visibility IN ('private', 'assistant-visible', 'user-visible')),
  attributes_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_story_entities_project_kind
ON story_entities(project_id, kind_id, status);

CREATE INDEX IF NOT EXISTS idx_story_events_project_session
ON story_events(project_id, session_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_story_relations_source
ON story_relations(project_id, source_entity_id, relation_type, status);
```

- [ ] **Step 2: Write repository tests**

Create `tests/main/story/story-repositories.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createStoryRepositories } from '@main/story/story-repositories';

describe('story repositories', () => {
  it('stores entities, events and relations for roleplay state', async () => {
    const fixture = await createStoryFixture();

    try {
      const story = createStoryRepositories(fixture.db);
      const character = await story.entities.create({
        projectId: fixture.project.id,
        kindId: 'character',
        name: 'Арина',
        summary: 'Следопыт, который помнит старые дороги.',
        attributes: { goals: ['найти карту'] },
      });
      const location = await story.entities.create({
        projectId: fixture.project.id,
        kindId: 'location',
        name: 'Северный тракт',
        summary: 'Дорога через холодные холмы.',
        attributes: {},
      });
      const event = await story.events.create({
        projectId: fixture.project.id,
        sessionId: fixture.session.id,
        summary: 'Арина нашла следы каравана на Северном тракте.',
        entityLinks: [
          { entityId: character.id, role: 'actor' },
          { entityId: location.id, role: 'location' },
        ],
      });

      expect(event.summary).toContain('каравана');
      expect(await story.entities.listByProject(fixture.project.id)).toHaveLength(2);
    } finally {
      await fixture.cleanup();
    }
  });
});
```

- [ ] **Step 3: Implement repositories**

Create `src/main/story/story-repositories.ts` with focused repository groups:

```ts
export function createStoryRepositories(db: Kysely<Database>) {
  return {
    entities: createStoryEntitiesRepository(db),
    events: createStoryEventsRepository(db),
    relations: createStoryRelationsRepository(db),
  };
}
```

Keep every function project-scoped.

- [ ] **Step 4: Add semantic index mapping**

Create `src/main/memory/semantic-memory-index.ts` to map canonical Postgres rows to Qdrant collections:

- story entities -> `narrative_entities`;
- story events -> `narrative_events`;
- memory items -> `memories`;
- summaries -> `conversation_context`.

Expose pure mappers:

```ts
toStoryEntityPoint(row, vector)
toStoryEventPoint(row, vector)
toMemoryItemPoint(row, vector)
toSummaryPoint(row, vector)
```

- [ ] **Step 5: Run tests**

Run:

```powershell
npm run test -- tests/main/story/story-repositories.test.ts tests/main/memory/semantic-memory-index.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

Run:

```powershell
git add migrations/postgres/0004_story_memory_foundations.sql src/main/db/postgres-migrations.ts src/main/story src/main/memory tests/main/story tests/main/memory
git commit -m "feat: add story memory foundations"
```

Expected: commit succeeds.

## Task 12: Legacy SQLite Import And Native Dependency Removal

**Files:**

- Create: `src/main/migration/sqlite-to-postgres.ts`
- Test: `tests/main/migration/sqlite-to-postgres.test.ts`
- Modify: `package.json`
- Modify: `package-lock.json`
- Delete or archive: `src/main/db/sqlite.ts`
- Keep as legacy source until this task: `migrations/0001_initial_schema.sql`

- [ ] **Step 1: Write legacy import test**

Create `tests/main/migration/sqlite-to-postgres.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { importSqliteToPostgres } from '@main/migration/sqlite-to-postgres';

describe('SQLite to Postgres import', () => {
  it('imports projects, sessions and messages from a legacy sqlite database', async () => {
    const fixture = await createSqliteAndPostgresImportFixture();

    try {
      await fixture.sqliteRepos.projects.createProject({
        title: 'Legacy',
        type: 'chat',
        tags: ['old'],
      });

      const report = await importSqliteToPostgres({
        sqliteDbPath: fixture.sqlitePath,
        postgresDb: fixture.postgresDb,
      });

      expect(report.projects).toBe(1);
      expect(await fixture.postgresRepos.projects.listProjects()).toHaveLength(1);
    } finally {
      await fixture.cleanup();
    }
  });
});
```

- [ ] **Step 2: Implement import utility**

Create `src/main/migration/sqlite-to-postgres.ts`:

- open legacy SQLite read-only;
- read rows from `app_settings`, `providers`, `provider_models`, `projects`, `sessions`, `messages`, `files`, `background_jobs`, `memory_items`, `memory_events`, `memory_candidates`, `summaries`;
- insert into Postgres inside a transaction;
- convert JSON strings to `jsonb` values;
- convert `0/1` booleans to `false/true`;
- skip rows that already exist by primary key;
- return counts per table.

This is a dev/user-data import tool, not runtime dual-write.

- [ ] **Step 3: Remove SQLite runtime from app path**

After Postgres repositories and import tests pass:

- remove `better-sqlite3` from dependencies;
- remove `@types/better-sqlite3`;
- remove `@electron/rebuild` if no other native dependency needs it;
- remove `rebuild:native:*` scripts;
- remove `postinstall` native rebuild script;
- update tests that imported SQLite helpers.

- [ ] **Step 4: Run full verification**

Run:

```powershell
npm install
npm run typecheck
npm run lint
npm run test
npm run build
```

Expected: PASS, and no script rebuilds `better-sqlite3`.

- [ ] **Step 5: Commit**

Run:

```powershell
git add package.json package-lock.json src/main/migration src/main/db tests/main/migration tests/main/db
git commit -m "chore: remove sqlite runtime dependency"
```

Expected: commit succeeds.

## Task 13: Health, IPC And UI Integration

**Files:**

- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Modify: `src/main/services/health-service.ts`
- Modify: `src/shared/i18n/resources.ts`
- Modify: relevant health/setup UI tests

- [ ] **Step 1: Extend health contract tests**

Update `tests/shared/ipc-contracts.test.ts`:

```ts
it('validates local backend service health', () => {
  expect(ipcContracts['health:getSnapshot'].output.parse({
    database: { status: 'ok' },
    qdrant: { status: 'ok' },
    fileVault: { status: 'ok' },
    providers: [],
    backgroundJobs: [],
  })).toMatchObject({
    database: { status: 'ok' },
    qdrant: { status: 'ok' },
    fileVault: { status: 'ok' },
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: FAIL until contracts and handlers expose new service health.

- [ ] **Step 3: Update health DTOs**

Add health DTO fields:

```ts
database: serviceHealthSchema;
qdrant: serviceHealthSchema;
fileVault: serviceHealthSchema;
```

Use `database` for Postgres. Do not expose raw passwords, tokens, Docker env vars or connection strings.

- [ ] **Step 4: Update i18n labels**

Add Russian labels:

```ts
health: {
  services: {
    postgres: 'Postgres',
    qdrant: 'Qdrant',
    fileVault: 'Хранилище файлов',
  },
}
```

- [ ] **Step 5: Run IPC/UI tests**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/app
```

Expected: PASS.

- [ ] **Step 6: Commit**

Run:

```powershell
git add src/shared src/preload src/main/ipc src/main/services/health-service.ts src/shared/i18n/resources.ts tests/shared tests/preload tests/main/ipc tests/app
git commit -m "feat: expose local backend health"
```

Expected: commit succeeds.

## Task 14: Final Verification And Developer Handoff

**Files:**

- Modify: `README.md`
- Modify: `00docs/docker-backend-stack-v1.md`
- Verify: `docker-compose.dev.yml`
- Verify: `docker-compose.prod.yml`
- Verify: `src`
- Verify: `tests`

- [ ] **Step 1: Document dev commands**

Add to `README.md`:

````markdown
## Local Backend Stack

Start development services:

```powershell
npm run docker:dev:up
```

Open viewers:

- pgAdmin: http://127.0.0.1:17004
- Qdrant dashboard: http://127.0.0.1:17002/dashboard

Stop services:

```powershell
npm run docker:dev:down
```
````

- [ ] **Step 2: Validate ports**

Run:

```powershell
rg "127\.0\.0\.1:(7000|7001|7002|7003|7004|7005|7006|7007|7008|7009|7010|17000|17007|17010)" .
```

Expected: no production/dev binding uses banned ports.

- [ ] **Step 3: Validate Docker stack**

Run:

```powershell
npm run docker:dev:up
npm run docker:dev:ps
Invoke-RestMethod -Uri 'http://127.0.0.1:17003/health'
Invoke-RestMethod -Uri 'http://127.0.0.1:17002/healthz'
docker compose -f docker-compose.dev.yml exec -T postgres pg_isready -U infinity -d infinity_chat
```

Expected:

- all services are up;
- file-vault returns `{ "ok": true }`;
- Qdrant returns a healthy response;
- Postgres accepts connections.

- [ ] **Step 4: Run code verification**

Run:

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
```

Expected: PASS.

- [ ] **Step 5: Run manual app smoke**

Run:

```powershell
npm run dev
```

Manual checks:

- app starts without SQLite native rebuild;
- setup/health shows Postgres, Qdrant and file-vault statuses;
- create a Chat project;
- send a message through mock provider;
- search message history;
- attach a `.md` file;
- file status reaches indexed;
- Qdrant dashboard shows `knowledge_chunks`;
- pgAdmin shows project/session/message/file rows;
- renderer UI never displays local absolute file paths.

- [ ] **Step 6: Commit docs and verification fixes**

Run:

```powershell
git add README.md 00docs/docker-backend-stack-v1.md package.json package-lock.json src tests
git commit -m "docs: add docker backend developer workflow"
```

Expected: commit succeeds if docs or verification fixes changed. If no files changed, leave worktree clean.

## Acceptance Checklist

- [ ] `00docs/technical-spec-v1.md` no longer describes SQLite/LanceDB as target v1 architecture.
- [ ] `00plans/v1-rough-implementation-plan.md` links this migration plan.
- [ ] Docker dev stack starts through `npm run docker:dev:up`.
- [ ] Host-exposed ports are only `17001`, `17002`, `17003`, `17004`.
- [ ] Postgres is canonical DB for projects, sessions, messages, files, jobs, memory and story foundations.
- [ ] Qdrant collections exist for `knowledge_chunks`, `memories`, `narrative_entities`, `narrative_events`, `conversation_context`.
- [ ] file-vault stores bytes and requires bearer token for non-health requests.
- [ ] Renderer DTOs do not expose raw file paths or service secrets.
- [ ] Postgres job queue claims jobs with `FOR UPDATE SKIP LOCKED`.
- [ ] Redis is not added.
- [ ] MinIO is not added.
- [ ] pgvector is not added.
- [ ] SQLite runtime dependency is removed after import path exists.
- [ ] `npm run typecheck` passes.
- [ ] `npm run lint` passes.
- [ ] `npm run test` passes.
- [ ] `npm run build` passes.

## Risks And Mitigations

- Risk: Postgres integration tests depend on Docker being available.
  Mitigation: make `npm run docker:dev:up` an explicit verification step and keep unit tests for pure helpers independent from Docker.

- Risk: pgAdmin latest image changes bootstrap validation.
  Mitigation: use the custom dev pgAdmin image in `docker/pgadmin` and keep login/master-password disabled by config.

- Risk: Qdrant semantic points can diverge from Postgres rows.
  Mitigation: Postgres remains canonical; Qdrant points use stable Postgres IDs and are rebuildable through jobs.

- Risk: file-vault token defaults could leak into production.
  Mitigation: prod compose requires `INFINITY_FILE_VAULT_TOKEN`; dev default is local-only and documented as non-production.

- Risk: removing SQLite too early can break existing dev data.
  Mitigation: implement `sqlite-to-postgres` import before removing `better-sqlite3`.

- Risk: migration scope is broad.
  Mitigation: execute task-by-task with fresh subagents and review after each task; keep UI behavior stable until persistence cutover passes tests.

## Self-Review

- Spec coverage: plan covers architecture docs, dependencies, Docker scripts, service config, Postgres migrations, repository cutover, text search, jobs, file-vault, Qdrant, file ingestion, memory/story foundations, SQLite import/removal, health IPC/UI and final verification.
- Placeholder scan: no task depends on an unnamed future decision; every service, file path, port, collection and command is concrete.
- Type consistency: service config, file-vault client, Qdrant collections, job queue and repository names are consistent across tasks.
- Scope check: plan is broad but intentionally split into independently reviewable commits. The first execution pass should stop after Task 5 if persistence cutover reveals deeper repository incompatibilities.

## Execution Handoff

Plan complete and saved to `00plans/v1-docker-postgres-qdrant-migration-plan.md`.

Two execution options:

1. **Subagent-Driven (recommended)** - dispatch a fresh subagent per task, review between tasks, fast iteration.
2. **Inline Execution** - execute tasks in this session using `superpowers:executing-plans`, batch execution with checkpoints.
