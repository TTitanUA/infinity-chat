# Stage 9: Files v1 And RAG Ingestion Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** добавить v1-загрузку файлов: `txt/md` проходят локальный RAG ingestion pipeline, изображения регистрируются как вложения с проверкой vision capability, а пользователь видит тихий статус обработки через files modal.

**Architecture:** SQLite остается canonical source для файлов, чанков, статусов и background jobs. Текстовые файлы копируются в app data, парсятся, чанкуются и эмбеддятся внутренним локальным runtime без участия выбранного chat-провайдера; LanceDB хранит векторные строки для чанков. Renderer не получает Node/fs доступ и вызывает только typed IPC; UI файлов живет в overlay/modal без постоянных панелей.

**Tech Stack:** Electron, React, TypeScript, TanStack Query, Zustand UI-only overlay state, CSS Modules, CSS custom properties, i18next/react-i18next, lucide-react, Zod, SQLite, Kysely, LanceDB, worker_threads, Vitest, React Testing Library, npm.

---

## Sources And Current State

- Stage source: `00plans/v1-rough-implementation-plan.md`, раздел `Stage 9: Files v1 и RAG ingestion pipeline`.
- Required rules: `00docs/development-rules-v1.md`.
- Technical source: `00docs/technical-spec-v1.md`, разделы `Файлы и RAG`, `Семантический поиск`, `Background jobs`, `IPC`, `State management`.
- Design source: `00docs/design-v1.md`, разделы `Главный чат-экран`, `Модалки и overlays`, `Фидбек и состояния`.
- Existing file persistence: `files` table already exists in `migrations/0001_initial_schema.sql`; repository exists in `src/main/db/repositories/files.ts`.
- Existing jobs persistence: `background_jobs` table and `JobsRepository` already exist.
- Existing IPC bridge: `src/shared/ipc/contracts.ts`, `src/preload/index.ts`, `src/shared/lib/electron-api.ts`, `src/main/ipc/register-ipc-handlers.ts`.
- Existing chat attach affordance: `src/features/chat/ChatComposer.tsx` shows a paperclip button with Stage 9 placeholder.
- Existing overlay state: `src/app/state/ui-store.ts` already has `files`.
- Existing health capability logic: `src/main/services/provider-capabilities.ts` currently reports internal embeddings as not configured and vision from provider model metadata.
- LanceDB docs checked during planning through Context7 CLI:
  - selected library ID: `/websites/lancedb`;
  - relevant APIs: `lancedb.connect(path)`, `createTable`, `createEmptyTable`, `table.add`, `table.search`, Arrow schema with `FixedSizeList` vector fields.

## Stage Decisions

- Install `@lancedb/lancedb` and `apache-arrow`. LanceDB is the vector store; Arrow is used to define the local table schema explicitly.
- Add `file_chunks` and `file_chunks_fts` in a new SQL migration. SQLite stores canonical chunk text, source offsets, embedding status and LanceDB vector ids.
- Use a bootstrap internal embedding runtime named `local-hash-v1` with fixed dimension `64`. It is deterministic, local, testable, not a provider model, and every vector row stores `embeddingRuntime` plus `embeddingVersion` so a future real local model can trigger reindexing.
- Treat Stage 9 as ingestion/indexing, not context assembly. Retrieval methods are added behind `src/main/rag` for tests and future Stage 10 use, but chat context does not consume file chunks in this stage.
- Text files supported for RAG: `.txt`, `.md`, MIME `text/plain`, `text/markdown`, `text/x-markdown`.
- Image files supported as attachments only: `.jpg`, `.jpeg`, `.png`, `.webp`, `.gif`. They are copied and registered, but no parse/chunk/embed job is created.
- Image registration records a metadata warning when the active project model does not support vision. Upload is still allowed because the file is a local attachment; UI displays the warning quietly.
- The renderer never sends raw filesystem paths. It asks main process to open a native file dialog through `files:selectAndRegister`, and main copies allowed files into `data/files/<projectId>/<fileId>/`.
- `files:listProjectFiles` stays as the list API. Add `files:selectAndRegister` and `files:retryIngestion`; keep the IPC surface small.
- Background job type for text ingestion is `file.ingestion`. Job details include the current pipeline phase: `register`, `parse`, `chunk`, `embedding`, `index`.
- File statuses use the existing enum: `registered`, `parsing`, `chunking`, `embedding`, `indexed`, `error`.
- Text parsing reads UTF-8 and strips BOM. Non-UTF text fails with a user-facing parsing error in v1.
- Chunking is paragraph-aware with `targetChars: 1200`, `overlapChars: 180`, `minChunkChars: 120`. Oversized paragraphs are split by sentence-like boundaries and then by hard character limits.
- File status UI is a centered modal. No permanent sidebar, right panel, file dashboard or dense file manager is added.

## File Structure

- Modify: `package.json` - add exact runtime dependencies `@lancedb/lancedb` and `apache-arrow`.
- Modify: `package-lock.json` - lock the new dependencies.
- Create: `migrations/0002_file_chunks.sql` - create `file_chunks`, indexes, FTS5 table and triggers.
- Modify: `src/main/db/migrations.ts` - import and register the new migration.
- Modify: `src/main/db/schema.ts` - add `FileChunksTable` and row types.
- Modify: `src/main/db/paths.ts` - add `filesDir` and `vectorDir`.
- Modify: `src/main/db/repositories/files.ts` - add file metadata updates and file chunk methods.
- Create: `src/main/files/file-types.ts` - allowed type detection, limits, labels and RAG/image classification.
- Create: `src/main/files/file-storage.ts` - safe copy into app data, SHA-256 hashing and file name sanitization.
- Create: `src/main/files/file-parser.ts` - parse `txt/md` copied files into text.
- Create: `src/main/files/text-chunker.ts` - deterministic paragraph-aware chunking.
- Create: `src/main/files/file-ingestion-queue.ts` - enqueue and serialize ingestion work.
- Create: `src/main/files/file-ingestion-pipeline.ts` - update SQLite/jobs and write chunk vectors.
- Create: `src/main/files/project-file-picker.ts` - Electron native picker wrapper with allowed filters.
- Create: `src/main/files/project-vision-capability.ts` - project-level vision availability check.
- Create: `src/main/rag/local-embedding-runtime.ts` - deterministic internal embedding runtime.
- Create: `src/main/rag/lancedb-store.ts` - LanceDB connection, table creation, upsert and search.
- Create: `src/workers/file-ingestion-worker.ts` - worker_threads entrypoint for parse/chunk/embed.
- Create: `src/workers/file-ingestion-task.ts` - pure worker task used by tests and worker entrypoint.
- Modify: `src/main/services/files-service.ts` - select/register files, retry ingestion and list statuses.
- Modify: `src/main/services/index.ts` - pass `DatabasePaths` and ingestion dependencies to file service.
- Modify: `src/main/services/provider-capabilities.ts` - report internal embedding runtime readiness.
- Modify: `tsconfig.node.json` - add `@workers/*` path alias for node-side worker tests/imports.
- Modify: `vitest.config.ts` - add `@workers` alias for tests.
- Modify: `src/shared/ipc/contracts.ts` - add file upload/retry schemas and DTOs.
- Modify: `src/shared/lib/electron-api.ts` - expose typed file bridge methods.
- Modify: `src/preload/index.ts` - wire new bridge calls.
- Modify: `src/main/ipc/register-ipc-handlers.ts` - register new file handlers.
- Create: `src/features/files/FileUploadModal.tsx` - upload/status modal.
- Create: `src/features/files/FileUploadModal.module.css` - modal layout and status styles.
- Create: `src/features/files/file-status-model.ts` - pure UI labels, progress and warning helpers.
- Create: `src/features/files/file-query-keys.ts` - TanStack Query keys.
- Modify: `src/features/chat/ChatComposer.tsx` - paperclip opens files modal.
- Modify: `src/features/chat/ChatScreen.tsx` - render files modal when `activeOverlay === 'files'`.
- Modify: `src/features/chat/ChatScreen.module.css` - remove Stage 9 attachment placeholder dependence if needed.
- Modify: `src/shared/i18n/resources.ts` - file upload, statuses, warnings and errors.
- Test: `tests/main/db/file-chunks.test.ts`.
- Test: `tests/main/files/file-types.test.ts`.
- Test: `tests/main/files/file-storage.test.ts`.
- Test: `tests/main/files/text-chunker.test.ts`.
- Test: `tests/main/files/file-ingestion-task.test.ts`.
- Test: `tests/main/rag/local-embedding-runtime.test.ts`.
- Test: `tests/main/rag/lancedb-store.test.ts`.
- Test: `tests/main/services/files-service.test.ts`.
- Modify: `tests/main/services/backend-services.test.ts`.
- Modify: `tests/shared/ipc-contracts.test.ts`.
- Modify: `tests/preload/domain-api.test.ts`.
- Modify: `tests/main/ipc/register-ipc-handlers.test.ts`.
- Test: `tests/app/file-status-model.test.ts`.
- Test: `tests/app/file-upload-modal.test.tsx`.
- Modify: `tests/app/chat-screen.test.tsx`.
- Modify: `00plans/v1-rough-implementation-plan.md` - add Stage 9 detailed plan link.

## IPC Surface

Add these contracts in `src/shared/ipc/contracts.ts`:

```ts
export const fileKindSchema = z.enum(['rag-text', 'image-attachment']);

export const selectAndRegisterFilesInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema.optional(),
  })
  .strict();

export const retryFileIngestionInputSchema = z
  .object({
    fileId: entityIdSchema,
  })
  .strict();

export const registeredFileResultDtoSchema = z
  .object({
    file: fileDtoSchema,
    kind: fileKindSchema,
    job: backgroundJobDtoSchema.nullable(),
    warning: nonEmptyTextSchema.nullable(),
  })
  .strict();

export const selectAndRegisterFilesResultSchema = z
  .object({
    registered: z.array(registeredFileResultDtoSchema),
    cancelled: z.boolean(),
  })
  .strict();
```

Add channels:

```ts
'files:selectAndRegister': {
  input: selectAndRegisterFilesInputSchema,
  output: selectAndRegisterFilesResultSchema,
},
'files:retryIngestion': {
  input: retryFileIngestionInputSchema,
  output: registeredFileResultDtoSchema,
},
```

Renderer calls:

```ts
await window.infinity.files.selectAndRegister({
  projectId,
  sessionId,
});

await window.infinity.files.retryIngestion({
  fileId,
});

await window.infinity.files.listProjectFiles({
  projectId,
});
```

## Task 1: Preflight, Docs And Dependencies

**Files:**

- Read: `AGENTS.md`
- Read: `00docs/development-rules-v1.md`
- Read: `00docs/technical-spec-v1.md`
- Read: `00docs/design-v1.md`
- Read: `00plans/v1-rough-implementation-plan.md`
- Modify: `package.json`
- Modify: `package-lock.json`

- [ ] **Step 1: Confirm workspace**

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

Expected: preserve unrelated user edits. Do not format files outside Stage 9 scope.

- [ ] **Step 3: Create implementation branch**

Run:

```powershell
git checkout -b codex/v1-stage-9-files-rag-ingestion-pipeline
```

If the branch exists, run:

```powershell
git switch codex/v1-stage-9-files-rag-ingestion-pipeline
```

- [ ] **Step 4: Read required project instructions**

Run:

```powershell
Get-Content -Raw -Encoding UTF8 AGENTS.md
Get-Content -Raw -Encoding UTF8 00docs\development-rules-v1.md
Get-Content -Raw -Encoding UTF8 00docs\technical-spec-v1.md
Get-Content -Raw -Encoding UTF8 00docs\design-v1.md
Get-Content -Raw -Encoding UTF8 00plans\v1-rough-implementation-plan.md
```

Expected: instructions confirm plans in `00plans`, typed IPC, SQLite canonical state, renderer no Node/fs access, Zustand UI-only, files in overlays and final verification with `typecheck`, `lint`, `test`, `build`.

- [ ] **Step 5: Check LanceDB docs through Context7**

Run:

```powershell
npx ctx7@latest library "LanceDB" "Stage 9 Files v1 RAG ingestion pipeline Electron TypeScript embedded vector store create table add vectors search file chunks"
npx ctx7@latest docs "/websites/lancedb" "TypeScript JavaScript embedded LanceDB connect local path create table add vectors search filter schema Electron Node file chunks"
```

Expected: Context7 returns current TypeScript examples for local `connect`, table creation, `add`, `search` and Arrow schema. If quota is exhausted, stop and ask the user to run `npx ctx7@latest login` or set `CONTEXT7_API_KEY`.

- [ ] **Step 6: Install vector store dependencies**

Run:

```powershell
npm install @lancedb/lancedb apache-arrow
```

Expected: `package.json` and `package-lock.json` gain exact locked dependencies because `.npmrc` uses `save-exact=true`.

- [ ] **Step 7: Run baseline checks**

Run:

```powershell
npm run typecheck
npm run test
```

Expected: current Stage 0-8 code passes before Stage 9 edits.

- [ ] **Step 8: Commit dependencies**

Run:

```powershell
git add package.json package-lock.json
git commit -m "chore: add rag vector dependencies"
```

Expected: commit succeeds.

## Task 2: SQLite File Chunks And Repository Methods

**Files:**

- Create: `migrations/0002_file_chunks.sql`
- Modify: `src/main/db/migrations.ts`
- Modify: `src/main/db/schema.ts`
- Modify: `src/main/db/repositories/files.ts`
- Test: `tests/main/db/file-chunks.test.ts`

- [ ] **Step 1: Write migration/repository tests**

Create `tests/main/db/file-chunks.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { sqlMigrations } from '@main/db/migrations';
import { runSqlMigrations } from '@main/db/migration-runner';
import { createRepositories } from '@main/db/repositories';
import { createTemporaryDb } from './test-db';

async function createFixture() {
  const temporaryDb = await createTemporaryDb();
  runSqlMigrations(temporaryDb.connection.native, sqlMigrations);
  const repos = createRepositories(temporaryDb.connection.db);
  const project = await repos.projects.createProject({ title: 'Files', type: 'chat', tags: [] });
  const session = await repos.sessions.createSession({ projectId: project.id, title: 'Default' });
  const file = await repos.files.registerFile({
    projectId: project.id,
    sessionId: session.id,
    originalName: 'notes.md',
    mimeType: 'text/markdown',
    filePath: 'F:\\stored\\notes.md',
    sha256: 'notes-hash',
    sizeBytes: 128,
    metadata: { kind: 'rag-text' },
  });

  return { ...temporaryDb, file, project, repos, session };
}

describe('file chunks persistence', () => {
  it('stores chunks, replaces previous chunks, and indexes text with FTS', async () => {
    const fixture = await createFixture();

    try {
      const first = await fixture.repos.files.replaceFileChunks({
        fileId: fixture.file.id,
        projectId: fixture.project.id,
        sessionId: fixture.session.id,
        chunks: [
          {
            chunkIndex: 0,
            content: 'Первая заметка про локальную память.',
            charStart: 0,
            charEnd: 36,
            tokenEstimate: 6,
            vectorId: 'vector-a',
            metadata: { heading: 'Intro' },
          },
          {
            chunkIndex: 1,
            content: 'Вторая заметка про RAG pipeline.',
            charStart: 37,
            charEnd: 70,
            tokenEstimate: 5,
            vectorId: 'vector-b',
          },
        ],
      });

      expect(first).toHaveLength(2);
      expect(first[0]).toMatchObject({
        file_id: fixture.file.id,
        project_id: fixture.project.id,
        session_id: fixture.session.id,
        chunk_index: 0,
        embedding_status: 'embedded',
        vector_id: 'vector-a',
      });

      await fixture.repos.files.replaceFileChunks({
        fileId: fixture.file.id,
        projectId: fixture.project.id,
        sessionId: fixture.session.id,
        chunks: [
          {
            chunkIndex: 0,
            content: 'Обновленная заметка про поиск.',
            charStart: 0,
            charEnd: 31,
            tokenEstimate: 4,
            vectorId: 'vector-c',
          },
        ],
      });

      const chunks = await fixture.repos.files.listFileChunks(fixture.file.id);
      const searchResults = await fixture.repos.files.searchFileChunks({
        projectId: fixture.project.id,
        query: 'поиск',
      });

      expect(chunks).toHaveLength(1);
      expect(chunks[0]?.vector_id).toBe('vector-c');
      expect(searchResults[0]?.chunk.content).toContain('поиск');
    } finally {
      await fixture.cleanup();
    }
  });

  it('updates file status and metadata without dropping existing metadata keys', async () => {
    const fixture = await createFixture();

    try {
      const updated = await fixture.repos.files.updateFileIngestionState(fixture.file.id, {
        status: 'embedding',
        metadataPatch: {
          chunkCount: 2,
          ingestionStage: 'embedding',
        },
      });

      expect(updated.status).toBe('embedding');
      expect(updated.metadata_json).toContain('"kind":"rag-text"');
      expect(updated.metadata_json).toContain('"chunkCount":2');
    } finally {
      await fixture.cleanup();
    }
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/db/file-chunks.test.ts
```

Expected: FAIL because `0002_file_chunks.sql` and repository chunk methods do not exist.

- [ ] **Step 3: Add migration**

Create `migrations/0002_file_chunks.sql`:

```sql
PRAGMA foreign_keys = ON;

CREATE TABLE file_chunks (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  chunk_index INTEGER NOT NULL,
  content TEXT NOT NULL,
  token_estimate INTEGER NOT NULL,
  char_start INTEGER NOT NULL,
  char_end INTEGER NOT NULL,
  embedding_status TEXT NOT NULL DEFAULT 'pending' CHECK (embedding_status IN ('pending', 'embedded', 'error')),
  vector_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (file_id, chunk_index)
);

CREATE INDEX idx_file_chunks_file_index ON file_chunks(file_id, chunk_index);
CREATE INDEX idx_file_chunks_project ON file_chunks(project_id, file_id);
CREATE INDEX idx_file_chunks_embedding_status ON file_chunks(embedding_status, updated_at);

CREATE VIRTUAL TABLE file_chunks_fts USING fts5(
  chunk_id UNINDEXED,
  file_id UNINDEXED,
  project_id UNINDEXED,
  session_id UNINDEXED,
  content,
  tokenize = 'unicode61'
);

CREATE TRIGGER file_chunks_fts_after_insert
AFTER INSERT ON file_chunks
BEGIN
  INSERT INTO file_chunks_fts (rowid, chunk_id, file_id, project_id, session_id, content)
  VALUES (new.rowid, new.id, new.file_id, new.project_id, new.session_id, new.content);
END;

CREATE TRIGGER file_chunks_fts_after_update
AFTER UPDATE ON file_chunks
BEGIN
  DELETE FROM file_chunks_fts WHERE rowid = old.rowid;
  INSERT INTO file_chunks_fts (rowid, chunk_id, file_id, project_id, session_id, content)
  VALUES (new.rowid, new.id, new.file_id, new.project_id, new.session_id, new.content);
END;

CREATE TRIGGER file_chunks_fts_after_delete
AFTER DELETE ON file_chunks
BEGIN
  DELETE FROM file_chunks_fts WHERE rowid = old.rowid;
END;
```

- [ ] **Step 4: Register migration**

Modify `src/main/db/migrations.ts`:

```ts
import type { SqlMigration } from './migration-runner';
import initialSchemaSql from '../../../migrations/0001_initial_schema.sql?raw';
import fileChunksSql from '../../../migrations/0002_file_chunks.sql?raw';

export const sqlMigrations: readonly SqlMigration[] = [
  {
    id: '0001_initial_schema',
    name: 'initial schema',
    sql: initialSchemaSql,
  },
  {
    id: '0002_file_chunks',
    name: 'file chunks',
    sql: fileChunksSql,
  },
];
```

- [ ] **Step 5: Extend schema and repository**

Modify `src/main/db/schema.ts` by adding `file_chunks` to `InfinityDatabase`, a `FileChunksTable` interface, and row types:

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
  file_chunks: FileChunksTable;
  background_jobs: BackgroundJobsTable;
  memory_events: MemoryEventsTable;
  memory_items: MemoryItemsTable;
  memory_candidates: MemoryCandidatesTable;
  summaries: SummariesTable;
}

export interface FileChunksTable {
  id: string;
  file_id: string;
  project_id: string;
  session_id: string | null;
  chunk_index: number;
  content: string;
  token_estimate: number;
  char_start: number;
  char_end: number;
  embedding_status: 'pending' | 'embedded' | 'error';
  vector_id: string | null;
  metadata_json: JsonTextColumn;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

export type FileChunkRow = Selectable<FileChunksTable>;
export type NewFileChunkRow = Insertable<FileChunksTable>;
```

Add repository methods in `src/main/db/repositories/files.ts`:

```ts
export type ReplaceFileChunkInput = {
  readonly chunkIndex: number;
  readonly content: string;
  readonly tokenEstimate: number;
  readonly charStart: number;
  readonly charEnd: number;
  readonly vectorId?: string | null;
  readonly metadata?: unknown;
};

export type ReplaceFileChunksInput = {
  readonly fileId: string;
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly chunks: readonly ReplaceFileChunkInput[];
};

export type SearchFileChunksInput = {
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly query: string;
  readonly limit?: number;
};
```

Implement `replaceFileChunks`, `listFileChunks`, `searchFileChunks`, and `updateFileIngestionState`. Use a transaction for delete+insert replacement, preserve metadata by decoding existing JSON before applying `metadataPatch`, and clamp search `limit` to `1..50`.

- [ ] **Step 6: Run repository tests**

Run:

```powershell
npm run test -- tests/main/db/file-chunks.test.ts tests/main/db/repositories.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit database slice**

Run:

```powershell
git add migrations/0002_file_chunks.sql src/main/db/migrations.ts src/main/db/schema.ts src/main/db/repositories/files.ts tests/main/db/file-chunks.test.ts tests/main/db/repositories.test.ts
git commit -m "feat: add file chunk persistence"
```

Expected: commit succeeds.

## Task 3: File Type Detection, Safe Storage, Parsing And Chunking

**Files:**

- Modify: `src/main/db/paths.ts`
- Create: `src/main/files/file-types.ts`
- Create: `src/main/files/file-storage.ts`
- Create: `src/main/files/file-parser.ts`
- Create: `src/main/files/text-chunker.ts`
- Test: `tests/main/files/file-types.test.ts`
- Test: `tests/main/files/file-storage.test.ts`
- Test: `tests/main/files/text-chunker.test.ts`

- [ ] **Step 1: Write file type tests**

Create `tests/main/files/file-types.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { classifySelectedFile, getOpenDialogFilters } from '@main/files/file-types';

describe('file type classification', () => {
  it('accepts txt and markdown as RAG text files', () => {
    expect(classifySelectedFile('notes.txt')).toMatchObject({
      kind: 'rag-text',
      mimeType: 'text/plain',
    });
    expect(classifySelectedFile('plan.md')).toMatchObject({
      kind: 'rag-text',
      mimeType: 'text/markdown',
    });
  });

  it('accepts supported images as local attachments', () => {
    expect(classifySelectedFile('image.PNG')).toMatchObject({
      kind: 'image-attachment',
      mimeType: 'image/png',
    });
    expect(classifySelectedFile('animation.gif')).toMatchObject({
      kind: 'image-attachment',
      mimeType: 'image/gif',
    });
  });

  it('rejects unsupported files', () => {
    expect(classifySelectedFile('archive.zip')).toBeNull();
    expect(classifySelectedFile('document.pdf')).toBeNull();
  });

  it('exposes a compact native dialog filter set', () => {
    expect(getOpenDialogFilters()).toEqual([
      { name: 'Поддерживаемые файлы', extensions: ['txt', 'md', 'jpg', 'jpeg', 'png', 'webp', 'gif'] },
      { name: 'Текст для RAG', extensions: ['txt', 'md'] },
      { name: 'Изображения', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] },
    ]);
  });
});
```

- [ ] **Step 2: Write storage and chunking tests**

Create `tests/main/files/file-storage.test.ts` and `tests/main/files/text-chunker.test.ts`:

```ts
// @vitest-environment node

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { copySelectedFileIntoProjectStorage } from '@main/files/file-storage';

describe('file storage', () => {
  it('copies a selected file into app data and computes sha256', async () => {
    const root = join(tmpdir(), `infinity-file-storage-${crypto.randomUUID()}`);
    const sourceDir = join(root, 'source');
    const dataDir = join(root, 'data');
    await mkdir(sourceDir, { recursive: true });
    const sourcePath = join(sourceDir, 'notes.md');
    await writeFile(sourcePath, '# Notes\n\nLocal RAG.', 'utf8');

    try {
      const stored = await copySelectedFileIntoProjectStorage({
        dataDir,
        fileId: 'file-1',
        projectId: 'project-1',
        sourcePath,
      });

      expect(stored.originalName).toBe('notes.md');
      expect(stored.relativePath).toBe('files\\project-1\\file-1\\notes.md');
      expect(stored.sizeBytes).toBeGreaterThan(0);
      expect(stored.sha256).toMatch(/^[a-f0-9]{64}$/);
      await expect(readFile(stored.filePath, 'utf8')).resolves.toContain('Local RAG');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
```

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { chunkTextForRag } from '@main/files/text-chunker';

describe('text chunker', () => {
  it('keeps short markdown as one chunk with offsets', () => {
    const chunks = chunkTextForRag('# Title\n\nShort body.', {
      targetChars: 1200,
      overlapChars: 180,
      minChunkChars: 120,
    });

    expect(chunks).toEqual([
      {
        chunkIndex: 0,
        content: '# Title\n\nShort body.',
        charStart: 0,
        charEnd: 20,
        tokenEstimate: 5,
      },
    ]);
  });

  it('splits long text and keeps overlap', () => {
    const paragraph = 'Локальный RAG должен работать спокойно и предсказуемо. ';
    const text = paragraph.repeat(80);
    const chunks = chunkTextForRag(text, {
      targetChars: 900,
      overlapChars: 120,
      minChunkChars: 120,
    });

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0]?.chunkIndex).toBe(0);
    expect(chunks[1]?.charStart).toBeLessThan(chunks[0]?.charEnd ?? 0);
    expect(chunks.every((chunk) => chunk.content.length <= 1100)).toBe(true);
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/files/file-types.test.ts tests/main/files/file-storage.test.ts tests/main/files/text-chunker.test.ts
```

Expected: FAIL because files modules do not exist.

- [ ] **Step 4: Extend database paths**

Modify `src/main/db/paths.ts`:

```ts
const filesDirectoryName = 'files';
const vectorDirectoryName = 'lancedb';

export type DatabasePaths = {
  readonly dataDir: string;
  readonly dbPath: string;
  readonly filesDir: string;
  readonly vectorDir: string;
};

export function resolveDatabasePaths(userDataPath: string): DatabasePaths {
  const dataDir = join(userDataPath, dataDirectoryName);

  return {
    dataDir,
    dbPath: join(dataDir, databaseFileName),
    filesDir: join(dataDir, filesDirectoryName),
    vectorDir: join(dataDir, vectorDirectoryName),
  };
}

export async function ensureDatabasePaths(userDataPath: string): Promise<DatabasePaths> {
  const paths = resolveDatabasePaths(userDataPath);
  await mkdir(paths.dataDir, { recursive: true });
  await mkdir(paths.filesDir, { recursive: true });
  await mkdir(paths.vectorDir, { recursive: true });

  return paths;
}
```

- [ ] **Step 5: Implement file type module**

Create `src/main/files/file-types.ts`:

```ts
import { extname } from 'node:path';
import type { FileFilter } from 'electron';

export type SupportedFileKind = 'rag-text' | 'image-attachment';

export type SupportedFileType = {
  readonly extension: string;
  readonly kind: SupportedFileKind;
  readonly mimeType: string;
  readonly maxSizeBytes: number;
};

const supportedTypes = new Map<string, SupportedFileType>([
  ['.txt', { extension: 'txt', kind: 'rag-text', mimeType: 'text/plain', maxSizeBytes: 5 * 1024 * 1024 }],
  ['.md', { extension: 'md', kind: 'rag-text', mimeType: 'text/markdown', maxSizeBytes: 5 * 1024 * 1024 }],
  ['.jpg', { extension: 'jpg', kind: 'image-attachment', mimeType: 'image/jpeg', maxSizeBytes: 20 * 1024 * 1024 }],
  ['.jpeg', { extension: 'jpeg', kind: 'image-attachment', mimeType: 'image/jpeg', maxSizeBytes: 20 * 1024 * 1024 }],
  ['.png', { extension: 'png', kind: 'image-attachment', mimeType: 'image/png', maxSizeBytes: 20 * 1024 * 1024 }],
  ['.webp', { extension: 'webp', kind: 'image-attachment', mimeType: 'image/webp', maxSizeBytes: 20 * 1024 * 1024 }],
  ['.gif', { extension: 'gif', kind: 'image-attachment', mimeType: 'image/gif', maxSizeBytes: 20 * 1024 * 1024 }],
]);

export function classifySelectedFile(filePath: string): SupportedFileType | null {
  return supportedTypes.get(extname(filePath).toLowerCase()) ?? null;
}

export function getOpenDialogFilters(): FileFilter[] {
  return [
    { name: 'Поддерживаемые файлы', extensions: ['txt', 'md', 'jpg', 'jpeg', 'png', 'webp', 'gif'] },
    { name: 'Текст для RAG', extensions: ['txt', 'md'] },
    { name: 'Изображения', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] },
  ];
}
```

- [ ] **Step 6: Implement safe storage, parser and chunker**

Create the modules from the tests. Storage must:

- create `data/files/<projectId>/<fileId>/`;
- sanitize the basename to letters, numbers, spaces, `.`, `_`, `-`;
- copy bytes with `fs.promises.copyFile`;
- compute SHA-256 from bytes read through a stream;
- return absolute `filePath`, Windows-style `relativePath`, `originalName`, `sha256`, `sizeBytes`.

Parser must expose:

```ts
export type ParsedTextFile = {
  readonly text: string;
  readonly lineCount: number;
};

export async function parseTextFile(filePath: string): Promise<ParsedTextFile> {
  const buffer = await readFile(filePath);
  const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '');

  return {
    text,
    lineCount: text.length === 0 ? 0 : text.split(/\r\n|\r|\n/u).length,
  };
}
```

Chunker must expose `chunkTextForRag(text, options)` and produce stable `chunkIndex`, `content`, `charStart`, `charEnd`, `tokenEstimate`. Use `Math.ceil(content.trim().split(/\s+/u).length * 1.35)` for the v1 token estimate.

- [ ] **Step 7: Run file utility tests**

Run:

```powershell
npm run test -- tests/main/files/file-types.test.ts tests/main/files/file-storage.test.ts tests/main/files/text-chunker.test.ts
```

Expected: PASS.

- [ ] **Step 8: Commit utility slice**

Run:

```powershell
git add src/main/db/paths.ts src/main/files tests/main/files
git commit -m "feat: add file storage and text chunking"
```

Expected: commit succeeds.

## Task 4: Internal Embeddings And LanceDB Store

**Files:**

- Create: `src/main/rag/local-embedding-runtime.ts`
- Create: `src/main/rag/lancedb-store.ts`
- Test: `tests/main/rag/local-embedding-runtime.test.ts`
- Test: `tests/main/rag/lancedb-store.test.ts`

- [ ] **Step 1: Write embedding runtime tests**

Create `tests/main/rag/local-embedding-runtime.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createLocalEmbeddingRuntime } from '@main/rag/local-embedding-runtime';

describe('local embedding runtime', () => {
  it('returns deterministic normalized vectors without provider settings', async () => {
    const runtime = createLocalEmbeddingRuntime();
    const first = await runtime.embedText('локальный RAG');
    const second = await runtime.embedText('локальный RAG');
    const magnitude = Math.sqrt(first.vector.reduce((sum, value) => sum + value * value, 0));

    expect(first.runtime).toBe('local-hash-v1');
    expect(first.dimension).toBe(64);
    expect(first.vector).toEqual(second.vector);
    expect(magnitude).toBeCloseTo(1, 5);
  });
});
```

- [ ] **Step 2: Write LanceDB store tests**

Create `tests/main/rag/lancedb-store.test.ts`:

```ts
// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createLocalEmbeddingRuntime } from '@main/rag/local-embedding-runtime';
import { createLanceDbFileChunkStore } from '@main/rag/lancedb-store';

describe('LanceDB file chunk store', () => {
  it('adds file chunk vectors and searches them', async () => {
    const root = join(tmpdir(), `infinity-lancedb-${crypto.randomUUID()}`);
    await mkdir(root, { recursive: true });
    const runtime = createLocalEmbeddingRuntime();
    const store = await createLanceDbFileChunkStore({ vectorDir: root, dimension: runtime.dimension });

    try {
      const local = await runtime.embedText('локальная память и файлы');
      const remote = await runtime.embedText('другая тема');

      await store.addFileChunks([
        {
          id: 'chunk-1',
          fileId: 'file-1',
          projectId: 'project-1',
          sessionId: 'session-1',
          chunkIndex: 0,
          content: 'локальная память и файлы',
          sourceName: 'notes.md',
          sha256: 'hash-1',
          charStart: 0,
          charEnd: 24,
          vector: local.vector,
          embeddingRuntime: local.runtime,
          embeddingVersion: local.version,
        },
        {
          id: 'chunk-2',
          fileId: 'file-2',
          projectId: 'project-1',
          sessionId: null,
          chunkIndex: 0,
          content: 'другая тема',
          sourceName: 'other.md',
          sha256: 'hash-2',
          charStart: 0,
          charEnd: 11,
          vector: remote.vector,
          embeddingRuntime: remote.runtime,
          embeddingVersion: remote.version,
        },
      ]);

      const results = await store.searchFileChunks({
        projectId: 'project-1',
        vector: local.vector,
        limit: 1,
      });

      expect(results[0]).toMatchObject({
        id: 'chunk-1',
        fileId: 'file-1',
        projectId: 'project-1',
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/rag/local-embedding-runtime.test.ts tests/main/rag/lancedb-store.test.ts
```

Expected: FAIL because RAG modules do not exist.

- [ ] **Step 4: Implement embedding runtime**

Create `src/main/rag/local-embedding-runtime.ts`:

```ts
import { createHash } from 'node:crypto';

export type LocalEmbeddingResult = {
  readonly runtime: 'local-hash-v1';
  readonly version: 1;
  readonly dimension: 64;
  readonly vector: readonly number[];
};

export function createLocalEmbeddingRuntime() {
  const dimension = 64 as const;

  return {
    runtime: 'local-hash-v1' as const,
    version: 1 as const,
    dimension,
    isAvailable: () => true,
    async embedText(text: string): Promise<LocalEmbeddingResult> {
      const vector = new Array<number>(dimension).fill(0);
      const tokens = text.toLocaleLowerCase('ru-RU').match(/[\p{L}\p{N}_]+/gu) ?? [];

      for (const token of tokens) {
        const digest = createHash('sha256').update(token).digest();
        const index = digest[0] % dimension;
        const sign = digest[1] % 2 === 0 ? 1 : -1;
        vector[index] += sign;
      }

      const magnitude = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;

      return {
        runtime: 'local-hash-v1',
        version: 1,
        dimension,
        vector: vector.map((value) => value / magnitude),
      };
    },
  };
}
```

- [ ] **Step 5: Implement LanceDB store**

Create `src/main/rag/lancedb-store.ts`. Use an Arrow schema with `FixedSizeList(dimension, Float32)` for `vector`, create/open a table named `file_chunks`, and expose:

```ts
export type FileChunkVectorRow = {
  readonly id: string;
  readonly fileId: string;
  readonly projectId: string;
  readonly sessionId: string | null;
  readonly chunkIndex: number;
  readonly content: string;
  readonly sourceName: string;
  readonly sha256: string;
  readonly charStart: number;
  readonly charEnd: number;
  readonly vector: readonly number[];
  readonly embeddingRuntime: string;
  readonly embeddingVersion: number;
};

export type FileChunkSearchInput = {
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly vector: readonly number[];
  readonly limit?: number;
};
```

`addFileChunks(rows)` must no-op for an empty array. `deleteFileChunks(fileId)` must remove existing vector rows for retry/reindex before new rows are added. `searchFileChunks(input)` must filter by `projectId` and optionally `sessionId`, limit to `1..20`, and return rows with `_distance` when LanceDB includes it.

- [ ] **Step 6: Run RAG tests**

Run:

```powershell
npm run test -- tests/main/rag/local-embedding-runtime.test.ts tests/main/rag/lancedb-store.test.ts
```

Expected: PASS. If LanceDB native packaging fails during tests, document the exact error in this plan under `Verification notes` and verify the embedding runtime independently before fixing packaging.

- [ ] **Step 7: Commit RAG store slice**

Run:

```powershell
git add src/main/rag tests/main/rag
git commit -m "feat: add local rag vector store"
```

Expected: commit succeeds.

## Task 5: Worker Ingestion Pipeline And File Service

**Files:**

- Create: `src/workers/file-ingestion-task.ts`
- Create: `src/workers/file-ingestion-worker.ts`
- Create: `src/main/files/file-ingestion-queue.ts`
- Create: `src/main/files/file-ingestion-pipeline.ts`
- Create: `src/main/files/project-file-picker.ts`
- Create: `src/main/files/project-vision-capability.ts`
- Modify: `src/main/services/files-service.ts`
- Modify: `src/main/services/index.ts`
- Modify: `src/main/services/provider-capabilities.ts`
- Modify: `tsconfig.node.json`
- Modify: `vitest.config.ts`
- Test: `tests/main/files/file-ingestion-task.test.ts`
- Test: `tests/main/services/files-service.test.ts`
- Modify: `tests/main/services/backend-services.test.ts`

- [ ] **Step 1: Write worker task test**

Create `tests/main/files/file-ingestion-task.test.ts`:

```ts
// @vitest-environment node

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runFileIngestionTask } from '@workers/file-ingestion-task';

describe('file ingestion worker task', () => {
  it('parses, chunks and embeds a markdown file', async () => {
    const root = join(tmpdir(), `infinity-ingestion-task-${crypto.randomUUID()}`);
    await mkdir(root, { recursive: true });
    const filePath = join(root, 'notes.md');
    await writeFile(filePath, '# Notes\n\nЛокальная память помогает RAG.\n'.repeat(20), 'utf8');

    try {
      const result = await runFileIngestionTask({
        fileId: 'file-1',
        projectId: 'project-1',
        sessionId: 'session-1',
        originalName: 'notes.md',
        sha256: 'hash',
        filePath,
      });

      expect(result.fileId).toBe('file-1');
      expect(result.lineCount).toBeGreaterThan(1);
      expect(result.chunks.length).toBeGreaterThan(0);
      expect(result.vectorRows[0]).toMatchObject({
        fileId: 'file-1',
        projectId: 'project-1',
        sourceName: 'notes.md',
        embeddingRuntime: 'local-hash-v1',
        embeddingVersion: 1,
      });
      expect(result.vectorRows[0]?.vector).toHaveLength(64);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
```

- [ ] **Step 2: Write file service tests**

Create `tests/main/services/files-service.test.ts`:

```ts
// @vitest-environment node

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { sqlMigrations } from '@main/db/migrations';
import { runSqlMigrations } from '@main/db/migration-runner';
import { ensureDatabasePaths } from '@main/db/paths';
import { createRepositories } from '@main/db/repositories';
import { openSqliteConnection, closeSqliteConnection } from '@main/db/sqlite';
import { createFilesService } from '@main/services/files-service';

describe('files service', () => {
  it('selects, copies and queues text files for ingestion', async () => {
    const root = join(tmpdir(), `infinity-files-service-${crypto.randomUUID()}`);
    const sourceDir = join(root, 'selected');
    const userDataPath = join(root, 'user-data');
    await mkdir(sourceDir, { recursive: true });
    const sourcePath = join(sourceDir, 'notes.md');
    await writeFile(sourcePath, '# Notes\n\nLocal RAG.', 'utf8');
    const paths = await ensureDatabasePaths(userDataPath);
    const connection = openSqliteConnection(paths.dbPath);
    runSqlMigrations(connection.native, sqlMigrations);
    const repos = createRepositories(connection.db);
    const project = await repos.projects.createProject({ title: 'Files', type: 'chat', tags: [] });
    const session = await repos.sessions.createSession({ projectId: project.id, title: 'Default' });
    const enqueue = vi.fn(async () => undefined);
    const service = createFilesService(repos, paths, {
      enqueueIngestion: enqueue,
      pickFiles: async () => [sourcePath],
    });

    try {
      const result = await service.selectAndRegister({
        projectId: project.id,
        sessionId: session.id,
      });

      expect(result.cancelled).toBe(false);
      expect(result.registered[0]?.kind).toBe('rag-text');
      expect(result.registered[0]?.job).toMatchObject({
        type: 'file.ingestion',
        status: 'queued',
        fileId: result.registered[0]?.file.id,
      });
      expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
        fileId: result.registered[0]?.file.id,
        jobId: result.registered[0]?.job?.id,
      }));
    } finally {
      await closeSqliteConnection(connection);
      await rm(root, { recursive: true, force: true });
    }
  });

  it('registers images without ingestion jobs and includes a vision warning', async () => {
    const root = join(tmpdir(), `infinity-files-image-${crypto.randomUUID()}`);
    const sourceDir = join(root, 'selected');
    const userDataPath = join(root, 'user-data');
    await mkdir(sourceDir, { recursive: true });
    const sourcePath = join(sourceDir, 'image.png');
    await writeFile(sourcePath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const paths = await ensureDatabasePaths(userDataPath);
    const connection = openSqliteConnection(paths.dbPath);
    runSqlMigrations(connection.native, sqlMigrations);
    const repos = createRepositories(connection.db);
    const project = await repos.projects.createProject({ title: 'Images', type: 'chat', tags: [] });
    const service = createFilesService(repos, paths, {
      enqueueIngestion: vi.fn(async () => undefined),
      pickFiles: async () => [sourcePath],
    });

    try {
      const result = await service.selectAndRegister({ projectId: project.id });

      expect(result.registered[0]).toMatchObject({
        kind: 'image-attachment',
        job: null,
        warning: 'Vision недоступен для выбранной модели.',
      });
    } finally {
      await closeSqliteConnection(connection);
      await rm(root, { recursive: true, force: true });
    }
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/files/file-ingestion-task.test.ts tests/main/services/files-service.test.ts
```

Expected: FAIL because worker task and service dependencies do not exist.

- [ ] **Step 4: Implement worker task and worker entrypoint**

Add worker aliases before importing worker modules from tests:

`tsconfig.node.json`:

```json
"paths": {
  "@shared/*": ["src/shared/*"],
  "@main/*": ["src/main/*"],
  "@preload/*": ["src/preload/*"],
  "@workers/*": ["src/workers/*"]
}
```

`vitest.config.ts`:

```ts
alias: {
  '@app': resolve(__dirname, 'src/app'),
  '@features': resolve(__dirname, 'src/features'),
  '@main': resolve(__dirname, 'src/main'),
  '@preload': resolve(__dirname, 'src/preload'),
  '@shared': resolve(__dirname, 'src/shared'),
  '@workers': resolve(__dirname, 'src/workers'),
},
```

Then create the worker files.

Create `src/workers/file-ingestion-task.ts` with a pure `runFileIngestionTask(input)` that:

- calls `parseTextFile`;
- calls `chunkTextForRag`;
- creates a local embedding runtime;
- embeds each chunk;
- returns `{ fileId, projectId, sessionId, lineCount, chunks, vectorRows }`.

Create `src/workers/file-ingestion-worker.ts`:

```ts
import { parentPort } from 'node:worker_threads';
import { runFileIngestionTask } from './file-ingestion-task';

if (!parentPort) {
  throw new Error('file-ingestion-worker must run inside worker_threads.');
}

parentPort.on('message', (payload: unknown) => {
  void runFileIngestionTask(payload as Parameters<typeof runFileIngestionTask>[0])
    .then((result) => parentPort?.postMessage({ ok: true, result }))
    .catch((error: unknown) => {
      parentPort?.postMessage({
        ok: false,
        error: error instanceof Error ? error.message : 'Не удалось обработать файл.',
      });
    });
});
```

- [ ] **Step 5: Implement ingestion pipeline and queue**

`src/main/files/file-ingestion-pipeline.ts` must expose `runFileIngestionPipeline(input)` that updates:

1. job `running`, progress `0.1`, user status `Читаем файл`;
2. file status `parsing`;
3. file status `chunking`, job progress `0.35`;
4. file status `embedding`, job progress `0.65`;
5. replace SQLite chunks, delete existing LanceDB rows for the file and add fresh vector rows;
6. file status `indexed`, metadata `{ chunkCount, lineCount, embeddingRuntime, embeddingVersion, indexedAt }`;
7. job `succeeded`, progress `1`, user status `Файл проиндексирован`;
8. on error: file status `error`, metadata `{ ingestionError }`, job `failed`.

`src/main/files/file-ingestion-queue.ts` must serialize ingestion per process:

```ts
export type FileIngestionQueue = {
  readonly enqueue: (input: QueueFileIngestionInput) => Promise<void>;
  readonly drainForTests: () => Promise<void>;
};
```

Production queue uses one promise chain so multiple uploads do not write LanceDB concurrently. Tests can inject a fake `enqueueIngestion`.

- [ ] **Step 6: Implement native picker and vision capability**

Create `src/main/files/project-file-picker.ts`:

```ts
import { dialog } from 'electron';
import { getOpenDialogFilters } from './file-types';

export async function pickProjectFiles(): Promise<readonly string[]> {
  const result = await dialog.showOpenDialog({
    properties: ['openFile', 'multiSelections'],
    filters: getOpenDialogFilters(),
  });

  return result.canceled ? [] : result.filePaths;
}
```

Create `src/main/files/project-vision-capability.ts` with `getProjectVisionCapability(repositories, projectId)`:

- load project;
- if project has `chat_model_id`, load provider models for the provider and find that model;
- return available if model has `supports_vision === 1` or model type is `vision`;
- otherwise return unavailable with warning `Vision недоступен для выбранной модели.`

- [ ] **Step 7: Implement file service**

Modify `src/main/services/files-service.ts`:

- constructor signature becomes `createFilesService(repositories, paths, dependencies)`;
- keep `listProjectFiles`;
- add `selectAndRegister(input)`;
- add `retryIngestion(input)`;
- classify each picked path;
- reject unsupported files with a user-facing `RangeError`;
- copy into app data;
- register the file with metadata:

```ts
{
  kind,
  originalSource: 'native-dialog',
  storedRelativePath,
  ingestionStage: kind === 'rag-text' ? 'registered' : 'attachment',
  vision: kind === 'image-attachment' ? visionCapability : undefined,
}
```

- create `file.ingestion` job only for `rag-text`;
- enqueue ingestion with file id, job id and stored file path;
- return registered DTOs.

Modify `src/main/services/index.ts` to create the real file ingestion queue and pass `paths`.

Modify `src/main/services/provider-capabilities.ts` so internal embeddings report:

```ts
embeddings: {
  configured: true,
  count: 1,
}
```

because `local-hash-v1` is available without provider configuration.

- [ ] **Step 8: Run service tests**

Run:

```powershell
npm run test -- tests/main/files/file-ingestion-task.test.ts tests/main/services/files-service.test.ts tests/main/services/backend-services.test.ts
```

Expected: PASS.

- [ ] **Step 9: Commit ingestion service slice**

Run:

```powershell
git add src/main/files src/main/rag src/main/services src/workers tsconfig.node.json vitest.config.ts tests/main/files tests/main/services
git commit -m "feat: add file ingestion pipeline"
```

Expected: commit succeeds.

## Task 6: IPC And Preload Bridge

**Files:**

- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Modify: `tests/shared/ipc-contracts.test.ts`
- Modify: `tests/preload/domain-api.test.ts`
- Modify: `tests/main/ipc/register-ipc-handlers.test.ts`

- [ ] **Step 1: Extend contract tests**

Add assertions to `tests/shared/ipc-contracts.test.ts`:

```ts
it('validates file upload contracts', () => {
  expect(ipcContracts['files:selectAndRegister'].input.parse({
    projectId: 'project-1',
    sessionId: 'session-1',
  })).toEqual({
    projectId: 'project-1',
    sessionId: 'session-1',
  });

  expect(ipcContracts['files:retryIngestion'].input.parse({
    fileId: 'file-1',
  })).toEqual({
    fileId: 'file-1',
  });

  expect(ipcContracts['files:selectAndRegister'].output.parse({
    cancelled: false,
    registered: [],
  })).toEqual({
    cancelled: false,
    registered: [],
  });
});
```

Add preload assertions to `tests/preload/domain-api.test.ts`:

```ts
await bridge.files.selectAndRegister({ projectId: 'project-1', sessionId: 'session-1' });
await bridge.files.retryIngestion({ fileId: 'file-1' });

expect(electronMock.invoke).toHaveBeenCalledWith('files:selectAndRegister', {
  projectId: 'project-1',
  sessionId: 'session-1',
});
expect(electronMock.invoke).toHaveBeenCalledWith('files:retryIngestion', {
  fileId: 'file-1',
});
```

- [ ] **Step 2: Run IPC tests to verify they fail**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: FAIL because new channels are not wired.

- [ ] **Step 3: Add IPC schemas and bridge types**

Implement the IPC surface from the `IPC Surface` section. Add to `FilesBridge`:

```ts
readonly selectAndRegister: (
  input: IpcRequest<'files:selectAndRegister'>,
) => Promise<IpcResponse<'files:selectAndRegister'>>;
readonly retryIngestion: (
  input: IpcRequest<'files:retryIngestion'>,
) => Promise<IpcResponse<'files:retryIngestion'>>;
```

- [ ] **Step 4: Wire preload and main handlers**

Modify `src/preload/index.ts`:

```ts
files: {
  listProjectFiles: (input) => invokeDomain('files:listProjectFiles', input),
  selectAndRegister: (input) => invokeDomain('files:selectAndRegister', input),
  retryIngestion: (input) => invokeDomain('files:retryIngestion', input),
},
```

Modify `src/main/ipc/register-ipc-handlers.ts`:

```ts
'files:selectAndRegister': async (payload) =>
  ok(
    await services.files.selectAndRegister(
      ipcContracts['files:selectAndRegister'].input.parse(payload),
    ),
  ),
'files:retryIngestion': async (payload) =>
  ok(
    await services.files.retryIngestion(
      ipcContracts['files:retryIngestion'].input.parse(payload),
    ),
  ),
```

- [ ] **Step 5: Run IPC tests**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit IPC slice**

Run:

```powershell
git add src/shared/ipc/contracts.ts src/shared/lib/electron-api.ts src/preload/index.ts src/main/ipc/register-ipc-handlers.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
git commit -m "feat: expose file upload ipc"
```

Expected: commit succeeds.

## Task 7: Files Modal UI And Chat Integration

**Files:**

- Create: `src/features/files/FileUploadModal.tsx`
- Create: `src/features/files/FileUploadModal.module.css`
- Create: `src/features/files/file-status-model.ts`
- Create: `src/features/files/file-query-keys.ts`
- Modify: `src/features/chat/ChatComposer.tsx`
- Modify: `src/features/chat/ChatScreen.tsx`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/file-status-model.test.ts`
- Test: `tests/app/file-upload-modal.test.tsx`
- Modify: `tests/app/chat-screen.test.tsx`

- [ ] **Step 1: Write status model tests**

Create `tests/app/file-status-model.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { getFileKindLabel, getFileStatusTone, getFileStatusText } from '@features/files/file-status-model';

describe('file status model', () => {
  it('maps file statuses to quiet Russian labels', () => {
    expect(getFileStatusText('registered')).toBe('Зарегистрирован');
    expect(getFileStatusText('parsing')).toBe('Читаем файл');
    expect(getFileStatusText('chunking')).toBe('Делим на фрагменты');
    expect(getFileStatusText('embedding')).toBe('Индексируем локально');
    expect(getFileStatusText('indexed')).toBe('Готов к RAG');
    expect(getFileStatusText('error')).toBe('Нужна проверка');
  });

  it('maps kinds and tones', () => {
    expect(getFileKindLabel({ mimeType: 'text/markdown' })).toBe('Markdown');
    expect(getFileKindLabel({ mimeType: 'image/png' })).toBe('Изображение');
    expect(getFileStatusTone('error')).toBe('error');
    expect(getFileStatusTone('indexed')).toBe('ok');
  });
});
```

- [ ] **Step 2: Write modal component test**

Create `tests/app/file-upload-modal.test.tsx`:

```tsx
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { FileUploadModal } from '@features/files/FileUploadModal';
import type { IpcResponse } from '@shared/ipc';

function file(status: IpcResponse<'files:listProjectFiles'>[number]['status']) {
  return {
    id: `file-${status}`,
    projectId: 'project-1',
    sessionId: 'session-1',
    originalName: 'notes.md',
    mimeType: 'text/markdown',
    filePath: 'F:\\data\\files\\notes.md',
    sha256: 'hash',
    sizeBytes: 128,
    status,
    metadata: { kind: 'rag-text' },
    createdAt: '2026-05-19T10:00:00.000Z',
    updatedAt: '2026-05-19T10:00:00.000Z',
  };
}

describe('FileUploadModal', () => {
  it('lists files and runs native selection through the bridge', async () => {
    const listProjectFiles = vi.fn(async () => [file('indexed')]);
    const selectAndRegister = vi.fn(async () => ({
      cancelled: false,
      registered: [
        {
          file: file('registered'),
          kind: 'rag-text' as const,
          job: null,
          warning: null,
        },
      ],
    }));

    render(
      <FileUploadModal
        listProjectFiles={listProjectFiles}
        onClose={vi.fn()}
        projectId="project-1"
        retryIngestion={vi.fn()}
        selectAndRegister={selectAndRegister}
        sessionId="session-1"
      />,
    );

    expect(await screen.findByText('notes.md')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать файлы' }));

    await waitFor(() => {
      expect(selectAndRegister).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
      });
    });
  });
});
```

- [ ] **Step 3: Run UI tests to verify they fail**

Run:

```powershell
npm run test -- tests/app/file-status-model.test.ts tests/app/file-upload-modal.test.tsx tests/app/chat-screen.test.tsx
```

Expected: FAIL because files feature UI does not exist and ChatComposer still shows the placeholder.

- [ ] **Step 4: Add i18n keys**

Modify `src/shared/i18n/resources.ts`:

```ts
files: {
  title: 'Файлы',
  subtitle: 'Текстовые файлы индексируются локально. Изображения остаются вложениями.',
  choose: 'Выбрать файлы',
  close: 'Закрыть файлы',
  empty: 'Файлы еще не прикреплены.',
  loading: 'Загружаем файлы...',
  loadError: 'Не удалось загрузить файлы.',
  uploadError: 'Не удалось добавить файлы.',
  retry: 'Повторить индексацию',
  status: {
    registered: 'Зарегистрирован',
    parsing: 'Читаем файл',
    chunking: 'Делим на фрагменты',
    embedding: 'Индексируем локально',
    indexed: 'Готов к RAG',
    error: 'Нужна проверка',
  },
  kind: {
    markdown: 'Markdown',
    text: 'Text',
    image: 'Изображение',
    file: 'Файл',
  },
  warning: {
    visionUnavailable: 'Vision недоступен для выбранной модели.',
  },
}
```

- [ ] **Step 5: Implement file status model and query keys**

Create `src/features/files/file-status-model.ts` with pure helpers from the tests.

Create `src/features/files/file-query-keys.ts`:

```ts
export const fileQueryKeys = {
  projectFiles: (projectId: string) => ['files', 'project', projectId] as const,
};
```

- [ ] **Step 6: Implement FileUploadModal**

Create `src/features/files/FileUploadModal.tsx`. Requirements:

- render a centered `ModalSurface`;
- call `listProjectFiles({ projectId })` through TanStack Query;
- call `selectAndRegister({ projectId, sessionId })` through a mutation;
- invalidate `projectFiles` and `jobs:listActive` data after upload or retry;
- show file name, kind label, size, status chip and warning from metadata;
- show retry button only for `status === 'error'`;
- do not render raw local paths in the visible UI;
- do not store file rows in Zustand.

- [ ] **Step 7: Integrate with chat**

Modify `src/features/chat/ChatComposer.tsx`:

- add prop `onOpenFiles: () => void`;
- paperclip button calls `onOpenFiles`;
- remove the Stage 9 attachment placeholder popover for the paperclip.

Modify `src/features/chat/ChatScreen.tsx`:

```tsx
import { FileUploadModal } from '@features/files/FileUploadModal';
```

Render:

```tsx
<ChatComposer
  disabled={sendMutation.isPending}
  onOpenFiles={() => openOverlay('files')}
  onSend={handleSend}
  sessionId={sessionId}
/>
{activeOverlay === 'files' ? (
  <FileUploadModal
    onClose={closeOverlay}
    projectId={projectId}
    sessionId={sessionId}
  />
) : null}
```

- [ ] **Step 8: Add modal styles**

Create `src/features/files/FileUploadModal.module.css` with:

- fixed backdrop;
- centered modal `width: min(760px, calc(100vw - 48px))`;
- max height with internal list scrolling;
- status chips using theme tokens;
- compact row layout that wraps on narrow screens;
- no nested cards and no dashboard grid.

- [ ] **Step 9: Run UI tests**

Run:

```powershell
npm run test -- tests/app/file-status-model.test.ts tests/app/file-upload-modal.test.tsx tests/app/chat-screen.test.tsx
```

Expected: PASS.

- [ ] **Step 10: Commit UI slice**

Run:

```powershell
git add src/features/files src/features/chat src/shared/i18n/resources.ts tests/app/file-status-model.test.ts tests/app/file-upload-modal.test.tsx tests/app/chat-screen.test.tsx
git commit -m "feat: add file upload modal"
```

Expected: commit succeeds.

## Task 8: Integration Verification And Documentation Link

**Files:**

- Modify: `00plans/v1-rough-implementation-plan.md`
- Verify: `src/main`
- Verify: `src/preload`
- Verify: `src/shared`
- Verify: `src/app`
- Verify: `src/features`
- Verify: `src/workers`
- Verify: `tests`

- [ ] **Step 1: Link the detailed Stage 9 plan**

In `00plans/v1-rough-implementation-plan.md`, under `## Stage 9: Files v1 и RAG ingestion pipeline`, add:

```markdown
**Детальный implementation plan:** `00plans/v1-stage-9-files-rag-ingestion-pipeline-plan.md`.
```

Expected: Stage 9 matches previous stage documentation style.

- [ ] **Step 2: Run targeted Stage 9 tests**

Run:

```powershell
npm run test -- tests/main/db/file-chunks.test.ts tests/main/files/file-types.test.ts tests/main/files/file-storage.test.ts tests/main/files/text-chunker.test.ts tests/main/files/file-ingestion-task.test.ts tests/main/rag/local-embedding-runtime.test.ts tests/main/rag/lancedb-store.test.ts tests/main/services/files-service.test.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/app/file-status-model.test.ts tests/app/file-upload-modal.test.tsx tests/app/chat-screen.test.tsx
```

Expected: PASS.

- [ ] **Step 3: Run TypeScript**

Run:

```powershell
npm run typecheck
```

Expected: PASS.

- [ ] **Step 4: Run lint**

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

Expected: PASS. If LanceDB native packaging fails, capture the exact module/build error and fix Electron packaging before marking Stage 9 done.

- [ ] **Step 7: Scan renderer for forbidden backend imports**

Run:

```powershell
$files = Get-ChildItem -Path src\app,src\features,src\shared -Recurse -File -Include *.ts,*.tsx
foreach ($file in $files) {
  $content = Get-Content -Raw -Encoding UTF8 $file.FullName
  if ($content -match "from 'electron'|from `"electron`"|ipcRenderer|from 'node:|from `"node:|better-sqlite3|kysely|@main/|@workers/|@preload/") {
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
  if ($content -match "FileDto|files:|filePath|sha256|metadata|backgroundJob|chunk") {
    $file.FullName
  }
}
```

Expected: no production store stores canonical files, chunks, jobs or local file paths. Existing UI-only chat draft state may still appear and is acceptable after manual inspection.

- [ ] **Step 9: Manual dev verification**

Run:

```powershell
npm run dev
```

Expected manual checks:

- Open a `Chat` project session.
- Click the paperclip icon.
- Files modal opens as centered overlay.
- Select a `.md` or `.txt` file through the native dialog.
- The file appears with status `Зарегистрирован`, then progresses through parsing/chunking/embedding and ends as `Готов к RAG`.
- The app remains responsive while indexing.
- `jobs:listActive` reflects the active `file.ingestion` job while it runs.
- Close and reopen the modal; indexed status persists from SQLite.
- Select `.png` or `.jpg`; it registers as an image attachment and does not create an ingestion job.
- If the project model lacks vision, the modal shows the quiet vision warning.
- Unsupported extensions are not selectable through the native dialog.
- No raw local filesystem path is visible in renderer UI.
- No permanent file sidebar, right panel or dashboard appears.

- [ ] **Step 10: Commit documentation link and verification fixes**

Run:

```powershell
git status --short
git add 00plans/v1-rough-implementation-plan.md src tests migrations package.json package-lock.json
git commit -m "docs: link stage 9 implementation plan"
```

Expected: commit succeeds if files changed after previous commits. If there are no changes, `git status --short` is clean.

## Acceptance Checklist

- [ ] `@lancedb/lancedb` and `apache-arrow` are installed and locked.
- [ ] `DatabasePaths` exposes `filesDir` and `vectorDir`, and both directories are created at startup.
- [ ] `file_chunks` migration applies to a clean database.
- [ ] `file_chunks_fts` indexes inserted and updated chunk content.
- [ ] File chunk repository methods are covered by tests.
- [ ] Renderer cannot send arbitrary file paths to backend.
- [ ] Native file dialog allows only `txt`, `md`, `jpg`, `jpeg`, `png`, `webp`, `gif`.
- [ ] Selected files are copied into app data before registration.
- [ ] File SHA-256 and size are recorded.
- [ ] `txt/md` files create `file.ingestion` background jobs.
- [ ] Images are registered without RAG jobs.
- [ ] Images record whether vision is available for the active project model.
- [ ] Text parsing reads UTF-8 and strips BOM.
- [ ] Chunking is deterministic and includes source offsets.
- [ ] Internal embedding runtime works without chat provider embedding settings.
- [ ] LanceDB table is created/opened under the app data vector directory.
- [ ] LanceDB rows include project, session, file, chunk and embedding runtime metadata.
- [ ] Ingestion status transitions are visible through SQLite `files.status` and background jobs.
- [ ] Failed parsing/indexing marks file `error` and stores a user-facing reason in metadata/job error.
- [ ] Retry reuses the copied file and replaces stale chunks/vector rows.
- [ ] New IPC payloads are validated with Zod.
- [ ] Preload exposes typed file bridge methods without exposing `ipcRenderer`.
- [ ] Files modal uses TanStack Query, not Zustand, for file rows.
- [ ] Zustand remains UI-only for `activeOverlay === 'files'`.
- [ ] Paperclip opens the files modal.
- [ ] File UI is an overlay/modal, not a permanent panel.
- [ ] File UI does not reveal raw absolute local paths.
- [ ] No renderer file imports `electron`, `node:*`, `fs`, `path`, Kysely, SQLite, `@main`, `@workers` or `ipcRenderer`.
- [ ] `npm run typecheck` passes.
- [ ] `npm run lint` passes.
- [ ] `npm run test` passes.
- [ ] `npm run build` passes.

## Risks And Mitigations

- Risk: LanceDB native dependency may require Electron packaging/rebuild work.
  Mitigation: install and verify early, run `npm run build`, and keep LanceDB access isolated in `src/main/rag/lancedb-store.ts`.

- Risk: a deterministic hash embedding runtime is not semantically strong.
  Mitigation: store runtime/version metadata and use it only as the internal local v1 bootstrap so the ingestion pipeline, statuses and vector persistence are real and replaceable.

- Risk: file ingestion could block Electron main process.
  Mitigation: parse/chunk/embed in `src/workers/file-ingestion-worker.ts`; main orchestrates SQLite, jobs and LanceDB writes.

- Risk: retry can duplicate stale chunks or vector rows.
  Mitigation: replace SQLite chunks in a transaction and write vector ids deterministically as `${fileId}:${chunkIndex}:${embeddingVersion}`.

- Risk: UI leaks private file paths.
  Mitigation: visible UI uses `originalName`, size, status and warnings only; absolute `filePath` stays behind typed IPC and is not rendered.

- Risk: users expect image RAG or OCR.
  Mitigation: Stage 9 labels images as attachments and records vision capability only. OCR and image-to-text RAG are outside this stage.

- Risk: text files with non-UTF encodings fail.
  Mitigation: fail with a clear parsing error in v1; encoding detection can be added as an explicit later capability.

## Self-Review

- Spec coverage: the plan covers file upload modal, `txt/md` RAG ingestion, image attachment registration with vision capability check, SQLite file records, background pipeline phases, internal embeddings, LanceDB writes, status UI and user-facing errors.
- Current-state fit: it builds on existing `files`, `background_jobs`, typed IPC, app overlay state, chat composer paperclip, TanStack Query and SQLite/Kysely repositories.
- Scope check: it does not implement OCR, PDF/DOCX parsing, external embedding providers, provider-backed embeddings, retrieval in chat context, memory review, command palette file commands or Playwright smoke.
- Placeholder scan: file paths, channel names, schemas, tests, commands, expected outputs, statuses and commit messages are concrete.
- Type consistency: DTO names, channel names and module names consistently use `files:selectAndRegister`, `files:retryIngestion`, `FileUploadModal`, `file_chunks`, `local-hash-v1`, `FileIngestionQueue`, `projectId`, `sessionId`, `fileId` and `chunkIndex`.

## Execution Handoff

Plan complete and saved to `00plans/v1-stage-9-files-rag-ingestion-pipeline-plan.md`.

Two execution options:

1. Subagent-Driven - dispatch a fresh subagent per task, review between tasks, fast iteration.
2. Inline Execution - execute tasks in this session using batch checkpoints.
