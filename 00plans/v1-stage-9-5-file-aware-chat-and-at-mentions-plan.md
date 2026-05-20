# Stage 9.5: File-Aware Chat Queries And @ File Mentions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** научить чат надежно отвечать на вопросы о доступных файлах проекта и дать пользователю быстрый `@file` macro для явного ограничения вопроса одним или несколькими файлами.

**Architecture:** Stage 9 уже добавил file ingestion and semantic RAG, но chat runtime получает только релевантные chunks, а не file inventory. Этот follow-up добавляет безопасный file manifest context для inventory-вопросов, explicit referenced file ids в `chatRuntime:sendMessage` and composer `@` suggestions. Renderer продолжает работать только через typed IPC and TanStack Query; local paths, storage keys and service internals stay in Electron main/Postgres.

**Tech Stack:** Electron main/preload IPC, React, TypeScript, TanStack Query, Zustand UI-only composer state, CSS Modules, i18next/react-i18next, lucide-react, Zod, Postgres, Kysely, Qdrant, Vitest, React Testing Library, npm.

---

## Sources And Current State

- Stage source: `00plans/v1-rough-implementation-plan.md`, sections `Stage 7: Chat screen`, `Stage 9: Files v1 и RAG ingestion pipeline`.
- Current detailed source: `00plans/v1-stage-9-files-rag-ingestion-plan.md`.
- Required rules: `00docs/development-rules-v1.md`.
- Technical source: `00docs/technical-spec-v1.md`, sections `Файлы и RAG`, `IPC`, `State management`, `Семантический поиск`.
- Design source: `00docs/design-v1.md`, sections `Главный чат-экран`, `Модалки и overlays`, `Фидбек и состояния`.
- Current baseline:
  - `src/main/chat/file-context-retriever.ts` retrieves semantic chunks from Qdrant and builds a hidden provider system message.
  - `src/main/services/chat-runtime-service.ts` calls file context retrieval before provider requests and journals `chat.file_context.retrieved`.
  - `src/main/chat/context-assembler.ts` places file context after memory/summary and before recent messages.
  - `src/main/db/repositories/files.ts` can list project files and retrieve chunks by vector ids.
  - `src/features/files/FileUploadOverlay.tsx` shows project files and statuses.
  - `src/features/chat/ChatComposer.tsx` sends plain text only; `chatRuntime:sendMessage` currently accepts only `projectId`, `sessionId`, and `content`.

## Stage Decisions

- Asking `какие файлы у тебя есть?`, `что загружено?`, `list files`, or similar inventory questions must not rely on semantic chunk retrieval. Chat runtime should include a bounded safe file manifest system message.
- File manifest context contains safe public fields only: `fileId`, `originalName`, `kind`, `status`, `sizeBytes`, `createdAt`, and whether text chunks are indexed. It never includes `file_path`, `storage_key`, local paths, file-vault tokens, hashes unless already public, or Qdrant vector ids.
- `@file` macro resolves to canonical file ids before sending. The user-visible text may contain `@test-file.md`, but the trusted runtime signal is `referencedFileIds`.
- Mention suggestions use the existing file list IPC data through TanStack Query. Canonical file rows stay in TanStack Query; Zustand may store only transient composer draft and selected mention ids.
- If the user types a raw `@filename` without selecting a suggestion, the send path may resolve it only when there is exactly one safe filename match in the current project/session. Ambiguous or missing raw mentions remain plain text and should not silently select a file.
- Explicit file mentions constrain RAG retrieval to the referenced file ids. If a referenced file is not indexed text, the model receives a safe manifest note explaining that the file exists but has no indexed text context yet.
- Existing broad RAG remains available for normal content questions without `@file`.
- UI must stay compact: no permanent file sidebar, dashboard grid, or visible “prompt engineering” text in chat.

## File Structure

- Modify: `src/shared/ipc/contracts.ts` - add referenced file ids to `chatRuntime:sendMessage`.
- Modify: `src/shared/lib/electron-api.ts` - bridge types update through shared IPC types.
- Modify: `src/preload/index.ts` - no new method expected unless contract wrapper tests require explicit type coverage.
- Modify: `src/main/db/repositories/files.ts` - add safe file manifest and indexed chunks by file ids helpers.
- Create: `src/main/chat/file-intent-model.ts` - pure detection helpers for inventory questions and raw `@filename` candidates.
- Create: `src/main/chat/file-manifest-context.ts` - build safe provider system messages for file inventory and referenced-file status.
- Modify: `src/main/chat/file-context-retriever.ts` - accept `referencedFileIds` and constrain retrieval to explicit files.
- Modify: `src/main/chat/context-assembler.ts` - accept optional file manifest context before semantic file chunks.
- Modify: `src/main/services/chat-runtime-service.ts` - resolve file inventory intent, validate referenced files, pass referenced ids to retriever, journal manifest inclusion.
- Modify: `src/features/chat/ChatComposer.tsx` - implement `@` mention trigger, suggestions, and selected file mention state.
- Modify: `src/features/chat/ChatScreen.tsx` - fetch/pass project files to composer and include `referencedFileIds` in send.
- Modify: `src/features/chat/ChatScreen.module.css` - style mention suggestions without layout jump.
- Modify: `src/features/chat/state/chat-ui-store.ts` - store transient selected file mention ids only if composer state already lives there.
- Modify: `src/shared/i18n/resources.ts` - add Russian strings for file mention suggestions and ambiguous/missing file hint.
- Test: `tests/shared/ipc-contracts.test.ts`.
- Test: `tests/main/chat/file-intent-model.test.ts`.
- Test: `tests/main/chat/file-manifest-context.test.ts`.
- Modify: `tests/main/chat/file-context-retriever.test.ts`.
- Modify: `tests/main/services/chat-runtime-service.test.ts`.
- Modify: `tests/main/db/repositories.test.ts`.
- Test: `tests/app/chat-file-mentions.test.tsx`.
- Modify: `tests/app/chat-screen.test.tsx`.
- Modify: `tests/app/chat-ui-store.test.ts` if transient mention state is added to Zustand.

## Task 1: Chat IPC For Referenced Files

**Files:**

- Modify: `src/shared/ipc/contracts.ts`
- Test: `tests/shared/ipc-contracts.test.ts`

- [ ] **Step 1: Add failing IPC contract tests**

Add tests that parse a chat send payload with explicit referenced files:

```ts
const parsed = ipcContracts['chatRuntime:sendMessage'].input.parse({
  projectId: 'project-1',
  sessionId: 'session-1',
  content: '@test-file.md расскажи о чем этот файл.',
  referencedFileIds: ['file-1'],
});

expect(parsed.referencedFileIds).toEqual(['file-1']);
```

Add a cap test:

```ts
expect(() =>
  ipcContracts['chatRuntime:sendMessage'].input.parse({
    projectId: 'project-1',
    sessionId: 'session-1',
    content: 'Сравни файлы.',
    referencedFileIds: Array.from({ length: 9 }, (_, index) => `file-${index}`),
  }),
).toThrow();
```

- [ ] **Step 2: Run IPC tests to verify failure**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts
```

Expected: FAIL because `referencedFileIds` is not supported yet.

- [ ] **Step 3: Extend send chat schema**

Modify `sendChatMessageInputSchema`:

```ts
export const sendChatMessageInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    content: nonEmptyTextSchema,
    referencedFileIds: z.array(entityIdSchema).max(8).default([]),
  })
  .strict();
```

- [ ] **Step 4: Run IPC tests**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit IPC contract change**

Run:

```powershell
git add src/shared/ipc/contracts.ts tests/shared/ipc-contracts.test.ts
git commit -m "feat: add referenced files to chat ipc"
```

Expected: commit succeeds.

## Task 2: Safe File Intent And Manifest Context

**Files:**

- Create: `src/main/chat/file-intent-model.ts`
- Create: `src/main/chat/file-manifest-context.ts`
- Test: `tests/main/chat/file-intent-model.test.ts`
- Test: `tests/main/chat/file-manifest-context.test.ts`

- [ ] **Step 1: Write intent model tests**

Create `tests/main/chat/file-intent-model.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  detectFileInventoryIntent,
  extractRawFileMentionTokens,
} from '@main/chat/file-intent-model';

describe('file intent model', () => {
  it('detects Russian and English file inventory questions', () => {
    expect(detectFileInventoryIntent('Какие файлы у тебя есть?')).toBe(true);
    expect(detectFileInventoryIntent('Что загружено в проект?')).toBe(true);
    expect(detectFileInventoryIntent('list files in this project')).toBe(true);
  });

  it('does not treat ordinary file-content questions as inventory questions', () => {
    expect(detectFileInventoryIntent('Что сказано в файле про память?')).toBe(false);
  });

  it('extracts raw at-file tokens without punctuation', () => {
    expect(extractRawFileMentionTokens('@test-file.md расскажи о нем')).toEqual(['test-file.md']);
    expect(extractRawFileMentionTokens('сравни @a.md и @b.txt')).toEqual(['a.md', 'b.txt']);
  });
});
```

- [ ] **Step 2: Implement intent helpers**

Create `src/main/chat/file-intent-model.ts`:

```ts
const inventoryPatterns = [
  /какие\s+файлы/iu,
  /что\s+загружено/iu,
  /список\s+файлов/iu,
  /доступн\w+\s+файл/iu,
  /\blist\s+(available\s+)?files\b/iu,
  /\bwhat\s+files\s+(do\s+you\s+have|are\s+available)\b/iu,
];

export function detectFileInventoryIntent(content: string): boolean {
  return inventoryPatterns.some((pattern) => pattern.test(content));
}

export function extractRawFileMentionTokens(content: string): readonly string[] {
  const matches = content.matchAll(/(^|\s)@([^\s@,;:!?()[\]{}]+)/gu);

  return Array.from(matches, (match) => match[2]).filter(
    (token): token is string => token !== undefined && token.length > 0,
  );
}
```

- [ ] **Step 3: Write manifest context tests**

Create `tests/main/chat/file-manifest-context.test.ts` with safe rows:

```ts
import { describe, expect, it } from 'vitest';
import { buildFileManifestContextMessage } from '@main/chat/file-manifest-context';

describe('file manifest context', () => {
  it('builds a safe file inventory system message', () => {
    const message = buildFileManifestContextMessage([
      {
        id: 'file-1',
        originalName: 'test-file.md',
        kind: 'rag-text',
        status: 'indexed',
        sizeBytes: 128,
        createdAt: '2026-05-20T10:00:00.000Z',
        indexedChunkCount: 3,
      },
    ]);

    expect(message?.role).toBe('system');
    expect(message?.content).toContain('Доступные файлы проекта');
    expect(message?.content).toContain('test-file.md');
    expect(message?.content).not.toContain('file_path');
    expect(message?.content).not.toContain('storage_key');
    expect(message?.content).not.toContain('F:\\');
  });
});
```

- [ ] **Step 4: Implement manifest context builder**

Create `src/main/chat/file-manifest-context.ts`:

```ts
import type { ProviderChatMessage } from '@main/providers/types';

export type SafeFileManifestItem = {
  readonly id: string;
  readonly originalName: string;
  readonly kind: string;
  readonly status: string;
  readonly sizeBytes: number;
  readonly createdAt: string;
  readonly indexedChunkCount: number;
};

export function buildFileManifestContextMessage(
  files: readonly SafeFileManifestItem[],
): ProviderChatMessage | null {
  if (files.length === 0) {
    return {
      role: 'system',
      content: 'Доступные файлы проекта: файлов пока нет.',
    };
  }

  return {
    role: 'system',
    content: [
      'Доступные файлы проекта.',
      'Отвечай на вопросы о списке файлов только по этому списку. Не выдумывай файлы.',
      '',
      files
        .map(
          (file, index) =>
            `${index + 1}. ${file.originalName} — ${file.kind}, статус: ${file.status}, chunks: ${file.indexedChunkCount}, размер: ${file.sizeBytes} байт`,
        )
        .join('\n'),
    ].join('\n'),
  };
}
```

- [ ] **Step 5: Run intent and manifest tests**

Run:

```powershell
npm run test -- tests/main/chat/file-intent-model.test.ts tests/main/chat/file-manifest-context.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit model helpers**

Run:

```powershell
git add src/main/chat/file-intent-model.ts src/main/chat/file-manifest-context.ts tests/main/chat/file-intent-model.test.ts tests/main/chat/file-manifest-context.test.ts
git commit -m "feat: add file chat intent helpers"
```

Expected: commit succeeds.

## Task 3: File Repository Helpers For Manifest And Explicit Mentions

**Files:**

- Modify: `src/main/db/repositories/files.ts`
- Modify: `tests/main/db/repositories.test.ts`

- [ ] **Step 1: Add repository tests**

Add tests to `tests/main/db/repositories.test.ts` proving:

- manifest rows include only project files;
- indexed chunk counts are available for rag-text files;
- chunks by explicit file ids return only indexed `rag-text` chunks for files in the requested project/session.

Core expectations:

```ts
const manifest = await repos.files.listProjectFileManifest(project.id);
expect(manifest.map((file) => file.original_name)).toContain('test-file.md');
expect(manifest[0]).not.toHaveProperty('file_path');
expect(manifest[0]).not.toHaveProperty('storage_key');

const chunks = await repos.files.listIndexedChunksByFileIds({
  projectId: project.id,
  sessionId: session.id,
  fileIds: [file.id],
  limitPerFile: 4,
});
expect(chunks.every((chunk) => chunk.file_id === file.id)).toBe(true);
```

- [ ] **Step 2: Add repository types and methods**

Modify `FilesRepository` with:

```ts
export type ProjectFileManifestRow = Pick<
  FileRow,
  'id' | 'project_id' | 'session_id' | 'original_name' | 'kind' | 'status' | 'size_bytes' | 'created_at'
> & {
  readonly indexed_chunk_count: number;
};

export type ListIndexedChunksByFileIdsInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly fileIds: readonly string[];
  readonly limitPerFile: number;
};
```

Add methods:

```ts
listProjectFileManifest(projectId: string): Promise<ProjectFileManifestRow[]>;
listIndexedChunksByFileIds(input: ListIndexedChunksByFileIdsInput): Promise<RetrievedFileChunkRow[]>;
```

- [ ] **Step 3: Implement manifest query**

Implementation shape:

```ts
listProjectFileManifest(projectId) {
  return db
    .selectFrom('files')
    .leftJoin('file_chunks', 'file_chunks.file_id', 'files.id')
    .select([
      'files.id',
      'files.project_id',
      'files.session_id',
      'files.original_name',
      'files.kind',
      'files.status',
      'files.size_bytes',
      'files.created_at',
      sql<number>`count(file_chunks.id)`.as('indexed_chunk_count'),
    ])
    .where('files.project_id', '=', projectId)
    .groupBy([
      'files.id',
      'files.project_id',
      'files.session_id',
      'files.original_name',
      'files.kind',
      'files.status',
      'files.size_bytes',
      'files.created_at',
    ])
    .orderBy('files.created_at', 'desc')
    .execute();
}
```

- [ ] **Step 4: Implement explicit file chunk lookup**

Implementation shape:

```ts
async listIndexedChunksByFileIds(input) {
  if (input.fileIds.length === 0) {
    return [];
  }

  const rows = await db
    .selectFrom('file_chunks')
    .innerJoin('files', 'files.id', 'file_chunks.file_id')
    .selectAll('file_chunks')
    .select([
      'files.original_name as original_name',
      'files.kind as file_kind',
      'files.status as file_status',
    ])
    .where('files.project_id', '=', input.projectId)
    .where('files.id', 'in', [...input.fileIds])
    .where('files.kind', '=', 'rag-text')
    .where('files.status', '=', 'indexed')
    .where('file_chunks.embedding_status', '=', 'embedded')
    .where((eb) =>
      eb.or([
        eb('file_chunks.session_id', 'is', null),
        eb('file_chunks.session_id', '=', input.sessionId),
      ]),
    )
    .orderBy('files.original_name', 'asc')
    .orderBy('file_chunks.chunk_index', 'asc')
    .execute();

  return rows.filter(
    (row, index, allRows) =>
      allRows.filter((candidate) => candidate.file_id === row.file_id).indexOf(row) <
      input.limitPerFile,
  );
}
```

- [ ] **Step 5: Run repository tests**

Run:

```powershell
npm run test -- tests/main/db/repositories.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit repository helpers**

Run:

```powershell
git add src/main/db/repositories/files.ts tests/main/db/repositories.test.ts
git commit -m "feat: add safe file manifest repository helpers"
```

Expected: commit succeeds.

## Task 4: Runtime File Manifest And Mention-Aware Retrieval

**Files:**

- Modify: `src/main/chat/file-context-retriever.ts`
- Modify: `src/main/chat/context-assembler.ts`
- Modify: `src/main/services/chat-runtime-service.ts`
- Modify: `tests/main/chat/file-context-retriever.test.ts`
- Modify: `tests/main/services/chat-runtime-service.test.ts`

- [ ] **Step 1: Extend file context retriever tests**

Add a test where `referencedFileIds: ['file-1']` causes explicit chunks from `filesRepository.listIndexedChunksByFileIds` to be used and unrelated files ignored:

```ts
const result = await retriever.retrieve({
  projectId: 'project-1',
  sessionId: 'session-1',
  query: '@test-file.md кратко перескажи файл',
  referencedFileIds: ['file-1'],
});

expect(filesRepository.listIndexedChunksByFileIds).toHaveBeenCalledWith({
  projectId: 'project-1',
  sessionId: 'session-1',
  fileIds: ['file-1'],
  limitPerFile: 5,
});
expect(result.message?.content).toContain('test-file.md');
```

- [ ] **Step 2: Extend retriever API**

Modify `RetrieveFileContextInput`:

```ts
export type RetrieveFileContextInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly query: string;
  readonly referencedFileIds?: readonly string[];
  readonly limit?: number;
};
```

Update dependencies to include:

```ts
readonly filesRepository: Pick<
  FilesRepository,
  'listChunksByVectorIds' | 'listIndexedChunksByFileIds'
>;
```

If `referencedFileIds` is non-empty, retrieve explicit chunks by file ids first. If those chunks exist, build a file context message from them and skip broad semantic search. If no explicit chunks exist, return `{ chunks: [], message: null }` and let file manifest context explain file status.

- [ ] **Step 3: Add context assembler manifest slot**

Modify `AssembleChatContextInput`:

```ts
readonly fileManifestContextMessage?: ProviderChatMessage | null;
```

Place order:

1. system rules;
2. pinned memory;
3. project/session settings;
4. relevant memory;
5. active summary;
6. file manifest context;
7. semantic file chunk context;
8. recent messages.

- [ ] **Step 4: Add chat runtime tests for inventory questions**

In `tests/main/services/chat-runtime-service.test.ts`, add a test:

- user sends `Какие файлы у тебя есть?`;
- runtime calls `repositories.files.listProjectFileManifest(project.id)`;
- provider request includes a system message containing `Доступные файлы проекта` and safe `originalName`;
- provider request does not include local paths or storage keys;
- journal receives `chat.file_manifest.included`.

- [ ] **Step 5: Add chat runtime tests for referenced file ids**

Add a test:

- send message content `@test-file.md расскажи о чем файл`;
- input includes `referencedFileIds: ['file-1']`;
- runtime passes `referencedFileIds` into file context retriever;
- provider request includes explicit file context for `test-file.md`;
- journal details include safe referenced file ids/counts.

- [ ] **Step 6: Implement runtime integration**

In `chat-runtime-service.ts`:

- parse `parsed.referencedFileIds`;
- use `detectFileInventoryIntent(parsed.content)`;
- fetch safe file manifest when inventory intent is true or referenced files are present;
- build `fileManifestContextMessage`;
- call file retriever with `referencedFileIds: parsed.referencedFileIds`;
- record journal:

```ts
await recordJournalSafely(journal, {
  level: 'debug',
  source: 'app',
  area: 'chat',
  event: 'chat.file_manifest.included',
  message: 'Included safe file manifest for chat request.',
  projectId: project.id,
  sessionId: session.id,
  runId,
  details: {
    fileCount: manifest.length,
    referencedFileIds: parsed.referencedFileIds,
    inventoryIntent,
  },
});
```

- [ ] **Step 7: Run runtime tests**

Run:

```powershell
npm run test -- tests/main/chat/file-context-retriever.test.ts tests/main/services/chat-runtime-service.test.ts
```

Expected: PASS.

- [ ] **Step 8: Commit runtime integration**

Run:

```powershell
git add src/main/chat src/main/services/chat-runtime-service.ts tests/main/chat/file-context-retriever.test.ts tests/main/services/chat-runtime-service.test.ts
git commit -m "feat: add file-aware chat runtime context"
```

Expected: commit succeeds.

## Task 5: Composer @ File Mention UX

**Files:**

- Modify: `src/features/chat/ChatComposer.tsx`
- Modify: `src/features/chat/ChatScreen.tsx`
- Modify: `src/features/chat/ChatScreen.module.css`
- Modify: `src/features/chat/state/chat-ui-store.ts`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/chat-file-mentions.test.tsx`
- Modify: `tests/app/chat-screen.test.tsx`
- Modify: `tests/app/chat-ui-store.test.ts`

- [ ] **Step 1: Write composer mention tests**

Create `tests/app/chat-file-mentions.test.tsx` covering:

- typing `@tes` opens suggestions for `test-file.md`;
- selecting a suggestion inserts `@test-file.md` into the composer;
- sending calls `chatRuntime.sendMessage` with `referencedFileIds: ['file-1']`;
- selecting two files sends both ids in insertion order;
- local paths, storage keys and vector ids are not rendered.

- [ ] **Step 2: Add transient mention state**

If `chat-ui-store.ts` already owns composer draft state, extend it with:

```ts
type SelectedFileMention = {
  readonly fileId: string;
  readonly label: string;
};
```

Only store selected mention ids/labels. Do not store full `FileDto[]`, hashes, sizes or job rows in Zustand.

- [ ] **Step 3: Fetch files through TanStack Query in ChatScreen**

Use the existing `window.infinity.files.listProjectFiles({ projectId })` query. Pass safe file DTOs into `ChatComposer` as props:

```ts
<ChatComposer
  availableFiles={filesQuery.data ?? []}
  onSend={(content, referencedFileIds) => sendMessage({ content, referencedFileIds })}
/>
```

- [ ] **Step 4: Implement mention suggestion model in ChatComposer**

Rules:

- trigger suggestions when the caret is after `@` plus zero or more non-space characters;
- filter by `originalName` case-insensitively;
- show at most 6 suggestions;
- selecting a suggestion inserts `@${originalName}`;
- preserve selected `fileId` for send;
- if text is cleared, remove selected mentions whose labels are no longer present.

- [ ] **Step 5: Style suggestions**

Use a compact popover anchored near composer actions or under the textarea. Keep stable dimensions:

- max-height around 180px;
- no nested cards;
- keyboard focus state;
- mobile width `100%`.

- [ ] **Step 6: Add i18n copy**

Add:

```ts
chat: {
  fileMentions: {
    label: 'Файлы',
    empty: 'Файлы не найдены',
    indexed: 'Индекс готов',
    notIndexed: 'Еще не индексирован',
  },
}
```

- [ ] **Step 7: Run app tests**

Run:

```powershell
npm run test -- tests/app/chat-file-mentions.test.tsx tests/app/chat-screen.test.tsx tests/app/chat-ui-store.test.ts
```

Expected: PASS.

- [ ] **Step 8: Commit composer mentions**

Run:

```powershell
git add src/features/chat src/shared/i18n/resources.ts tests/app/chat-file-mentions.test.tsx tests/app/chat-screen.test.tsx tests/app/chat-ui-store.test.ts
git commit -m "feat: add chat file mention macro"
```

Expected: commit succeeds.

## Task 6: End-To-End Verification

**Files:**

- Verify: `src/main/chat`
- Verify: `src/main/db/repositories`
- Verify: `src/features/chat`
- Verify: `src/shared/ipc`
- Verify: `tests`

- [ ] **Step 1: Run targeted file-aware chat tests**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/main/chat/file-intent-model.test.ts tests/main/chat/file-manifest-context.test.ts tests/main/chat/file-context-retriever.test.ts tests/main/services/chat-runtime-service.test.ts tests/app/chat-file-mentions.test.tsx tests/app/chat-screen.test.tsx
```

Expected: PASS.

- [ ] **Step 2: Run typecheck and lint**

Run:

```powershell
npm run typecheck
npm run lint
```

Expected: PASS.

- [ ] **Step 3: Run full tests and build**

Run:

```powershell
npm run test
npm run build
```

Expected: PASS.

- [ ] **Step 4: Scan renderer boundaries**

Run:

```powershell
$files = Get-ChildItem -Path src\app,src\features,src\shared -Recurse -File -Include *.ts,*.tsx
foreach ($file in $files) {
  $content = Get-Content -Raw -Encoding UTF8 $file.FullName
  if ($content -match "from 'electron'|from `"electron`"|ipcRenderer|from 'node:|from `"node:|@main/|kysely|pg|qdrant|file_path|storage_key|localPath") {
    $file.FullName
  }
}
```

Expected: no production renderer/preload/shared file exposes backend imports, local paths or storage internals. Test fixtures may contain negative sentinel strings only in test files.

- [ ] **Step 5: Manual dev verification**

Run:

```powershell
npm run dev
```

Manual checks:

- Upload or reuse at least two indexed text files with distinct names.
- Ask `Какие файлы у тебя есть?`.
- Expected: assistant answers with the available safe filenames and statuses, not with a hallucinated list.
- Type `@` in composer.
- Expected: compact file suggestions appear.
- Select `@test-file.md` and send `@test-file.md расскажи о чем этот файл`.
- Expected: provider request includes referenced file context for that file, not unrelated file chunks.
- Ask `найди в @test-file.md слово <distinctive phrase>`.
- Expected: answer is grounded in the selected file or says it was not found in the indexed text.
- Confirm journal has `chat.file_manifest.included` and `chat.file_context.retrieved`.
- Confirm no local path, storage key, Qdrant vector id or file-vault token appears in the UI.

- [ ] **Step 6: Commit verification fixes**

Run:

```powershell
git status --short
git add src tests 00plans/v1-rough-implementation-plan.md 00plans/v1-stage-9-5-file-aware-chat-and-at-mentions-plan.md
git commit -m "test: verify file-aware chat mentions"
```

Expected: commit succeeds if verification produced fixes or documentation updates. If there are no changes, `git status --short` is clean.

## Acceptance Checklist

- [ ] Chat can answer `Какие файлы у тебя есть?` from a safe file manifest.
- [ ] Chat does not invent files when the manifest is empty.
- [ ] File manifest context never includes local paths, storage keys, file-vault tokens or Qdrant vector ids.
- [ ] Composer supports `@` suggestions for project files.
- [ ] Selecting `@file` sends canonical `referencedFileIds` to `chatRuntime:sendMessage`.
- [ ] Raw ambiguous `@filename` text does not silently bind to the wrong file.
- [ ] Explicit file mentions constrain RAG to selected files.
- [ ] Referenced unindexed files produce a clear safe status note instead of fake content.
- [ ] Normal semantic RAG without `@file` still works.
- [ ] UI uses TanStack Query for file rows and Zustand only for transient composer mention state.
- [ ] Renderer still has no Node/Electron/main/DB/Qdrant imports.
- [ ] `npm run typecheck` passes.
- [ ] `npm run lint` passes.
- [ ] `npm run test` passes.
- [ ] `npm run build` passes.

## Risks And Mitigations

- Risk: model hallucinates file inventory from recent conversation.
  Mitigation: inventory questions receive a deterministic manifest system message and explicit instruction not to invent files.

- Risk: raw `@filename` resolves to the wrong file.
  Mitigation: selected suggestions send file ids. Raw text resolution only works for a unique exact safe name match.

- Risk: mentioned file is not indexed.
  Mitigation: runtime includes a safe status note and does not pretend file content is available.

- Risk: mention suggestions leak local file paths.
  Mitigation: suggestions use public file DTO fields only and tests include path/vector sentinels.

- Risk: explicit file context becomes too large.
  Mitigation: cap referenced files to 8, chunks per file to 5, and reuse existing file context character budgeting.

## Self-Review

- Spec coverage: this plan covers file inventory questions, `@file` suggestions, explicit file ids in chat runtime, constrained file RAG retrieval, safe manifest context, journal instrumentation and boundary tests.
- Current-state fit: it builds on existing Stage 9 file ingestion, public file DTOs, TanStack Query, file context retriever, chat runtime and context assembler.
- Scope check: it does not implement file deletion, file preview, citations UI, drag-and-drop, PDF/DOCX parsing or provider tool calling. Those remain separate features.
- Placeholder scan: file paths, channel names, helper names, commands, tests and expected outputs are concrete.
- Type consistency: referenced files consistently use `referencedFileIds`; manifest helpers use safe file fields; explicit file chunks stay behind main-process repository methods.

## Execution Handoff

Plan complete and saved to `00plans/v1-stage-9-5-file-aware-chat-and-at-mentions-plan.md`.

Two execution options:

1. Subagent-Driven - dispatch a fresh subagent per task, review between tasks, fast iteration.
2. Inline Execution - execute tasks in this session using batch checkpoints.
