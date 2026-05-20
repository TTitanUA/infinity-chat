# Stage 9: Files v1 And RAG Ingestion Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** реализовать пользовательский Files v1 flow: выбор локального файла через безопасный Electron main boundary, сохранение bytes в file-vault, регистрацию metadata в Postgres, тихий UI статусов и фоновую индексацию `txt/md` в Qdrant через durable Postgres jobs.

**Architecture:** Stage 9 строится поверх текущего Docker/Postgres/Qdrant/file-vault baseline. Renderer не получает локальные пути и не импортирует Node/Electron API; файл выбирается в main process через native dialog, затем `FilesService` сохраняет bytes в file-vault и создает canonical rows/jobs в Postgres. Ingestion runner claims `file.ingest` jobs, парсит текст из file-vault, chunk-ит, строит embeddings через внутренний local runtime v0, пишет semantic points в Qdrant и обновляет Postgres status/metadata.

**Tech Stack:** Electron main/preload IPC, React, TypeScript, TanStack Query, Zustand UI-only overlays, CSS Modules, i18next/react-i18next, lucide-react, Zod, Postgres, Kysely, durable Postgres jobs, custom file-vault, Qdrant, Vitest, React Testing Library, npm.

---

## Sources And Current State

- Stage source: `00plans/v1-rough-implementation-plan.md`, раздел `Stage 9: Files v1 и RAG ingestion pipeline`.
- Required rules: `00docs/development-rules-v1.md`.
- Technical source: `00docs/technical-spec-v1.md`, разделы `Файлы и RAG`, `Семантический поиск`, `Background jobs`, `IPC`, `State management`.
- Backend stack source: `00docs/docker-backend-stack-v1.md`.
- Design source: `00docs/design-v1.md`, разделы `Главный чат-экран`, `Модалки и overlays`, `Фидбек и состояния`.
- Current backend files baseline:
  - `src/main/services/files-service.ts` already has `registerLocalFile()` but it is not exposed to renderer IPC.
  - `src/shared/ipc/contracts.ts`, `src/preload/index.ts` and `src/shared/lib/electron-api.ts` currently expose only `files:listProjectFiles`.
  - `src/main/files/file-ingestion-pipeline.ts` parses/chunks/embeds/upserts but does not update job progress and is not started by the app.
  - `src/main/files/file-ingestion-worker.ts` can claim one `file.ingest` job when called.
  - `src/main/rag/qdrant-client.ts`, `src/main/rag/qdrant-collections.ts` and `src/main/rag/semantic-index.ts` exist.
  - `src/features/chat/ChatComposer.tsx` has a paperclip affordance but only shows `Вложения появятся в Stage 9.`.
  - `src/app/state/ui-store.ts` already includes the `files` overlay key.
- Context7 planning note: `npx ctx7@latest library "Electron" "Stage 9 native file picker dialog.showOpenDialog Electron main process typed IPC file upload local files"` failed during plan writing with monthly quota exceeded. Execution must retry the Electron docs lookup after `npx ctx7@latest login` or with `CONTEXT7_API_KEY`.

## Stage Decisions

- Native file selection belongs to Electron main process. Renderer calls `files:selectAndRegister`; renderer never passes or receives `localPath`, `file_path`, `storage_key`, service tokens or connection strings.
- Public file DTO exposes a safe `kind` value: `rag-text`, `image-attachment` or `unknown`. This is domain state, not a storage secret.
- `txt` and `md` become `rag-text`, enqueue `file.ingest` and progress through `registered -> parsing -> chunking -> embedding -> indexed` or `error`.
- `jpg`, `jpeg`, `png`, `webp` and `gif` become `image-attachment`, store bytes and metadata, but do not enqueue RAG ingestion.
- Image registration checks the active project chat model for vision support. If vision is unavailable, the image is still registered with metadata `{ vision: { available: false, reason: 'model-unavailable' } }` and the UI shows a calm warning.
- Stage 9 uses an internal deterministic local embedding runtime `local-hash-v1` with 64 dimensions. It is local, provider-independent and good enough to exercise the durable pipeline. A real bundled/downloaded local model is a later runtime upgrade, not a reason to block this stage.
- Qdrant collection creation uses the embedding runtime dimensions before claiming file jobs.
- The first ingestion runner is main-managed and reusable: it claims one queued job at a time on a timer and calls existing worker-facing code. The file boundaries stay compatible with a future worker container or utility process.
- File status UI lives in an overlay/modal and composer affordance, not in a permanent sidebar, dashboard or right panel.
- Stage 9 must not stop at "indexed but invisible to chat". Text files that reach `indexed` must be available to the next chat request through a minimal Files context v0 retrieval path. Stage 10 may improve ranking, memory interplay, citations and context budgeting, but the first usable file-to-chat loop belongs to this stage.

## File Structure

- Modify: `00plans/v1-rough-implementation-plan.md` - link this detailed Stage 9 plan.
- Modify: `src/shared/ipc/contracts.ts` - add safe file kind schema, `files:selectAndRegister` input/result schemas and expose `kind` on `fileDtoSchema`.
- Modify: `src/shared/lib/electron-api.ts` - add `files.selectAndRegister`.
- Modify: `src/preload/index.ts` - wire `files:selectAndRegister`.
- Modify: `src/main/ipc/register-ipc-handlers.ts` - add optional native dialog adapter and register the new files channel.
- Modify: `src/main/index.ts` - pass Electron native file dialog adapter into domain IPC registration.
- Modify: `src/main/services/mappers.ts` - map safe `kind`.
- Modify: `src/main/services/files-service.ts` - add multi-file registration result, safe rejection messages, vision metadata and no-provider leakage.
- Modify: `src/main/db/repositories/files.ts` - add metadata merge/status update for ingestion status and errors.
- Create: `src/main/files/vision-attachment.ts` - pure helper for project/model vision capability metadata.
- Create: `src/main/rag/local-embedding-runtime.ts` - provider-independent local embedding runtime v0.
- Create: `src/main/files/file-ingestion-runner.ts` - start/stop/run-once polling runner for queued file ingestion jobs.
- Modify: `src/main/files/file-ingestion-pipeline.ts` - add job progress updates and ingestion error metadata.
- Modify: `src/main/files/file-ingestion-worker.ts` - accept job queue progress-capable dependency.
- Modify: `src/main/services/index.ts` - construct file-vault, Qdrant semantic index, local embedding runtime and file ingestion runner.
- Modify: `src/main/backend.ts` - start/stop the ingestion runner with backend lifecycle.
- Create: `src/main/chat/file-context-retriever.ts` - retrieve indexed file chunks for the current user message.
- Modify: `src/main/chat/context-assembler.ts` - accept optional file context system message.
- Modify: `src/main/services/chat-runtime-service.ts` - retrieve file context before provider request and journal the selected chunks.
- Modify: `src/main/db/repositories/files.ts` - add vector-id chunk lookup for retrieved Qdrant hits.
- Create: `src/features/files/files-query-keys.ts` - query keys for project files and active jobs.
- Create: `src/features/files/file-status-model.ts` - pure status/progress/label helpers.
- Create: `src/features/files/FileUploadOverlay.tsx` - upload/status overlay.
- Create: `src/features/files/FileUploadOverlay.module.css` - overlay styles.
- Create: `src/features/files/index.ts` - feature exports.
- Modify: `src/features/chat/ChatComposer.tsx` - paperclip opens files flow instead of Stage 9 placeholder.
- Modify: `src/features/chat/ChatScreen.tsx` - render files overlay for active session.
- Modify: `src/features/chat/ChatScreen.module.css` - remove unused Stage 9 placeholder styling only if the new flow no longer uses it.
- Modify: `src/shared/i18n/resources.ts` - Russian copy for files upload/status/errors.
- Test: `tests/shared/ipc-contracts.test.ts`.
- Test: `tests/preload/domain-api.test.ts`.
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`.
- Test: `tests/main/services/files-service.test.ts`.
- Test: `tests/main/files/vision-attachment.test.ts`.
- Test: `tests/main/rag/local-embedding-runtime.test.ts`.
- Test: `tests/main/files/file-ingestion-runner.test.ts`.
- Modify: `tests/main/files/file-ingestion-pipeline.test.ts`.
- Test: `tests/main/chat/file-context-retriever.test.ts`.
- Modify: `tests/main/services/chat-runtime-service.test.ts`.
- Modify: `tests/main/db/repositories.test.ts` for vector-id chunk lookup.
- Test: `tests/app/file-status-model.test.ts`.
- Test: `tests/app/file-upload-overlay.test.tsx`.
- Modify: `tests/app/chat-screen.test.tsx`.
- Modify: `tests/app/chat-ui-store.test.ts`.

## IPC Surface

Add these schemas in `src/shared/ipc/contracts.ts`:

```ts
export const fileKindSchema = z.enum(['unknown', 'rag-text', 'image-attachment']);

export const selectAndRegisterFilesInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema.nullable().optional(),
  })
  .strict();

export const rejectedFileDtoSchema = z
  .object({
    originalName: nonEmptyTextSchema,
    message: nonEmptyTextSchema,
  })
  .strict();

export const selectAndRegisterFilesResultSchema = z
  .object({
    cancelled: z.boolean(),
    files: z.array(fileDtoSchema),
    rejected: z.array(rejectedFileDtoSchema),
  })
  .strict();
```

Extend `fileDtoSchema`:

```ts
export const fileDtoSchema = z
  .object({
    id: entityIdSchema,
    projectId: entityIdSchema,
    sessionId: entityIdSchema.nullable(),
    originalName: nonEmptyTextSchema,
    mimeType: nonEmptyTextSchema,
    kind: fileKindSchema,
    sha256: nonEmptyTextSchema,
    sizeBytes: z.number().int().nonnegative(),
    status: fileStatusSchema,
    metadata: jsonValueSchema,
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict();
```

Add the channel:

```ts
'files:selectAndRegister': {
  input: selectAndRegisterFilesInputSchema,
  output: selectAndRegisterFilesResultSchema,
},
```

Renderer usage:

```ts
const result = await window.infinity.files.selectAndRegister({
  projectId,
  sessionId,
});
```

Expected public result never contains local paths:

```ts
{
  cancelled: false,
  files: [
    {
      id: 'file-1',
      projectId: 'project-1',
      sessionId: 'session-1',
      originalName: 'notes.md',
      mimeType: 'text/markdown',
      kind: 'rag-text',
      sha256: 'aaaaaaaa...',
      sizeBytes: 42,
      status: 'registered',
      metadata: {},
      createdAt: '2026-05-19T10:00:00.000Z',
      updatedAt: '2026-05-19T10:00:00.000Z',
    },
  ],
  rejected: [],
}
```

## Task 1: Preflight And Current Docs

**Files:**

- Read: `AGENTS.md`
- Read: `00docs/development-rules-v1.md`
- Read: `00docs/technical-spec-v1.md`
- Read: `00docs/docker-backend-stack-v1.md`
- Read: `00docs/design-v1.md`
- Read: `00plans/v1-rough-implementation-plan.md`
- Read: `00plans/v1-stage-9-files-rag-ingestion-plan.md`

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

Expected: preserve unrelated user edits. Do not format or revert files outside Stage 9 scope.

- [ ] **Step 3: Create implementation branch**

Run:

```powershell
git checkout -b codex/v1-stage-9-files-rag-ingestion
```

If the branch exists, run:

```powershell
git switch codex/v1-stage-9-files-rag-ingestion
```

- [ ] **Step 4: Read required project instructions**

Run each command separately:

```powershell
Get-Content -Raw -Encoding UTF8 AGENTS.md
Get-Content -Raw -Encoding UTF8 00docs\development-rules-v1.md
Get-Content -Raw -Encoding UTF8 00docs\technical-spec-v1.md
Get-Content -Raw -Encoding UTF8 00docs\docker-backend-stack-v1.md
Get-Content -Raw -Encoding UTF8 00docs\design-v1.md
Get-Content -Raw -Encoding UTF8 00plans\v1-rough-implementation-plan.md
Get-Content -Raw -Encoding UTF8 00plans\v1-stage-9-files-rag-ingestion-plan.md
```

Expected: instructions confirm `00plans`, typed IPC, renderer no Node access, Postgres/Qdrant/file-vault baseline, internal local embeddings, modal/overlay UI and verification with `typecheck`, `lint`, `test`, `build`.

- [ ] **Step 5: Check current Electron file dialog docs through Context7**

Run:

```powershell
npx ctx7@latest library "Electron" "Stage 9 native file picker dialog.showOpenDialog Electron main process typed IPC file upload local files"
```

Pick the best Electron library ID from the output, then run:

```powershell
npx ctx7@latest docs "<libraryId>" "Electron TypeScript dialog.showOpenDialog BrowserWindow file filters openFile multiSelections security main process"
```

Expected: docs confirm `dialog.showOpenDialog` usage from main process. If quota is exhausted, stop and tell the user to run `npx ctx7@latest login` or set `CONTEXT7_API_KEY`; do not silently implement from memory.

- [ ] **Step 6: Run baseline checks**

Run:

```powershell
npm run typecheck
npm run test
```

Expected: current post-Stage-8 code passes before Stage 9 edits. If tests requiring Docker services fail because services are down, start the dev stack with `npm run docker:dev:up`, rerun the failing tests, then continue.

- [ ] **Step 7: Commit preflight-only changes**

Run:

```powershell
git status --short
```

Expected: no preflight file changes. If execution notes were added to the plan during preflight, commit only those notes:

```powershell
git add 00plans/v1-stage-9-files-rag-ingestion-plan.md
git commit -m "docs: record stage 9 preflight notes"
```

## Task 2: Safe File IPC And Native Dialog Boundary

**Files:**

- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Modify: `src/main/index.ts`
- Modify: `src/main/services/mappers.ts`
- Test: `tests/shared/ipc-contracts.test.ts`
- Test: `tests/preload/domain-api.test.ts`
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`

- [ ] **Step 1: Write IPC contract tests**

Modify `tests/shared/ipc-contracts.test.ts` to cover:

```ts
it('validates safe file selection contracts without local paths', () => {
  expect(isIpcChannel('files:selectAndRegister')).toBe(true);

  const timestamp = '2026-05-19T10:00:00.000Z';
  const output = ipcContracts['files:selectAndRegister'].output.parse({
    cancelled: false,
    files: [
      {
        id: 'file-1',
        projectId: 'project-1',
        sessionId: 'session-1',
        originalName: 'notes.md',
        mimeType: 'text/markdown',
        kind: 'rag-text',
        sha256: 'a'.repeat(64),
        sizeBytes: 42,
        status: 'registered',
        metadata: {},
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    ],
    rejected: [],
  });

  expect(output.files[0]).not.toHaveProperty('filePath');
  expect(output.files[0]).not.toHaveProperty('storageKey');
});
```

Update the existing file DTO test so `kind` is accepted and only `filePath`/`storageKey` stay forbidden.

- [ ] **Step 2: Run IPC contract tests to verify failure**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts
```

Expected: FAIL because the new channel and `kind` are missing.

- [ ] **Step 3: Add shared contracts**

Modify `src/shared/ipc/contracts.ts` according to the `IPC Surface` section. Add `kind: fileKindSchema` to `fileDtoSchema`.

- [ ] **Step 4: Update public bridge types and preload**

Modify `src/shared/lib/electron-api.ts`:

```ts
export type FilesBridge = {
  readonly listProjectFiles: (
    input: IpcRequest<'files:listProjectFiles'>,
  ) => Promise<IpcResponse<'files:listProjectFiles'>>;
  readonly selectAndRegister: (
    input: IpcRequest<'files:selectAndRegister'>,
  ) => Promise<IpcResponse<'files:selectAndRegister'>>;
};
```

Modify `src/preload/index.ts`:

```ts
files: {
  listProjectFiles: (input) => invokeDomain('files:listProjectFiles', input),
  selectAndRegister: (input) => invokeDomain('files:selectAndRegister', input),
},
```

- [ ] **Step 5: Write preload mapping test**

Modify `tests/preload/domain-api.test.ts`:

```ts
await bridge.files.selectAndRegister({
  projectId: 'project-1',
  sessionId: 'session-1',
});

expect(electronMock.invoke).toHaveBeenCalledWith('files:selectAndRegister', {
  projectId: 'project-1',
  sessionId: 'session-1',
});
```

- [ ] **Step 6: Add native dialog adapter to IPC handlers**

Modify `src/main/ipc/register-ipc-handlers.ts` to accept a third optional argument:

```ts
export type NativeFileDialogAdapter = {
  readonly showOpenFileDialog: (
    event: IpcEventLike,
  ) => Promise<{ readonly canceled: boolean; readonly filePaths: readonly string[] }>;
};

export type IpcHandlerAdapters = {
  readonly nativeFiles?: NativeFileDialogAdapter;
};
```

Add handler:

```ts
'files:selectAndRegister': async (payload, event) => {
  const parsed = ipcContracts['files:selectAndRegister'].input.parse(payload);

  if (adapters.nativeFiles === undefined) {
    throw new Error('Native file dialog is unavailable.');
  }

  const selection = await adapters.nativeFiles.showOpenFileDialog(event);

  if (selection.canceled || selection.filePaths.length === 0) {
    return ok({ cancelled: true, files: [], rejected: [] });
  }

  return ok(
    await services.files.registerLocalFiles({
      projectId: parsed.projectId,
      sessionId: parsed.sessionId ?? null,
      localPaths: selection.filePaths,
    }),
  );
},
```

- [ ] **Step 7: Wire Electron dialog in main**

Modify `src/main/index.ts` to import `dialog`:

```ts
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
```

Pass adapter:

```ts
disposeDomainIpcHandlers = registerIpcHandlers(ipcMain, mainBackend.services, {
  nativeFiles: {
    showOpenFileDialog: (event) =>
      dialog.showOpenDialog(windowFromEvent(event as Electron.IpcMainInvokeEvent), {
        title: 'Выберите файл',
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: 'Поддерживаемые файлы', extensions: ['txt', 'md', 'jpg', 'jpeg', 'png', 'webp', 'gif'] },
          { name: 'Текст для RAG', extensions: ['txt', 'md'] },
          { name: 'Изображения', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] },
        ],
      }),
  },
});
```

Keep all native path handling inside main and service code.

- [ ] **Step 8: Map file kind**

Modify `src/main/services/mappers.ts`:

```ts
kind: row.kind,
```

- [ ] **Step 9: Write IPC handler tests**

Modify `tests/main/ipc/register-ipc-handlers.test.ts`:

```ts
it('opens native file dialog before registering local files', async () => {
  const mock = createIpcMainMock();
  const services = createServicesMock();
  const nativeFiles = {
    showOpenFileDialog: vi.fn(async () => ({
      canceled: false,
      filePaths: ['F:\\notes.md'],
    })),
  };

  registerIpcHandlers(mock.ipcMain, services, { nativeFiles });

  const envelope = await mock.handlers.get('files:selectAndRegister')?.(
    { sender: { id: 1 } },
    { projectId: 'project-1', sessionId: 'session-1' },
  );

  expect(nativeFiles.showOpenFileDialog).toHaveBeenCalled();
  expect(services.files.registerLocalFiles).toHaveBeenCalledWith({
    projectId: 'project-1',
    sessionId: 'session-1',
    localPaths: ['F:\\notes.md'],
  });
  expect(envelope).toEqual({
    ok: true,
    data: expect.objectContaining({ cancelled: false }),
  });
});
```

Update `createServicesMock().files` with `registerLocalFiles: vi.fn().mockResolvedValue({ cancelled: false, files: [], rejected: [] })`.

- [ ] **Step 10: Run boundary tests**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: PASS.

- [ ] **Step 11: Commit IPC boundary**

Run:

```powershell
git add src/shared/ipc/contracts.ts src/shared/lib/electron-api.ts src/preload/index.ts src/main/ipc/register-ipc-handlers.ts src/main/index.ts src/main/services/mappers.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
git commit -m "feat: add safe file selection ipc"
```

Expected: commit succeeds.

## Task 3: File Registration Hardening And Vision Metadata

**Files:**

- Modify: `src/main/services/files-service.ts`
- Modify: `src/main/db/repositories/files.ts`
- Create: `src/main/files/vision-attachment.ts`
- Test: `tests/main/services/files-service.test.ts`
- Test: `tests/main/files/vision-attachment.test.ts`
- Modify: `tests/shared/ipc-contracts.test.ts`

- [ ] **Step 1: Write vision helper tests**

Create `tests/main/files/vision-attachment.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { resolveVisionAttachmentMetadata } from '@main/files/vision-attachment';

describe('vision attachment metadata', () => {
  it('marks images available when the selected chat model supports vision', () => {
    expect(
      resolveVisionAttachmentMetadata({
        project: { chat_model_id: 'model-1' },
        models: [
          {
            id: 'model-1',
            model_type: 'chat',
            supports_vision: true,
          },
        ],
      }),
    ).toEqual({ available: true });
  });

  it('keeps image attachments local but explains missing vision support', () => {
    expect(
      resolveVisionAttachmentMetadata({
        project: { chat_model_id: 'model-1' },
        models: [{ id: 'model-1', model_type: 'chat', supports_vision: false }],
      }),
    ).toEqual({ available: false, reason: 'model-unavailable' });
  });

  it('explains missing chat model selection', () => {
    expect(resolveVisionAttachmentMetadata({ project: { chat_model_id: null }, models: [] })).toEqual(
      { available: false, reason: 'chat-model-missing' },
    );
  });
});
```

- [ ] **Step 2: Run helper test to verify failure**

Run:

```powershell
npm run test -- tests/main/files/vision-attachment.test.ts
```

Expected: FAIL because the helper does not exist.

- [ ] **Step 3: Add vision helper**

Create `src/main/files/vision-attachment.ts`:

```ts
export type VisionAttachmentReason = 'chat-model-missing' | 'model-unavailable';

export type VisionAttachmentMetadata =
  | { readonly available: true }
  | { readonly available: false; readonly reason: VisionAttachmentReason };

type ProjectLike = {
  readonly chat_model_id: string | null;
};

type ModelLike = {
  readonly id: string;
  readonly model_type: string;
  readonly supports_vision: boolean | number;
};

function isDbTrue(value: boolean | number): boolean {
  return value === true || value === 1;
}

export function resolveVisionAttachmentMetadata(input: {
  readonly project: ProjectLike;
  readonly models: readonly ModelLike[];
}): VisionAttachmentMetadata {
  if (input.project.chat_model_id === null) {
    return { available: false, reason: 'chat-model-missing' };
  }

  const model = input.models.find((candidate) => candidate.id === input.project.chat_model_id);

  if (model === undefined || (model.model_type !== 'vision' && !isDbTrue(model.supports_vision))) {
    return { available: false, reason: 'model-unavailable' };
  }

  return { available: true };
}
```

- [ ] **Step 4: Add repository metadata merge**

Modify `src/main/db/repositories/files.ts`:

```ts
updateFileIngestionState(input: {
  readonly id: string;
  readonly status: FileRow['status'];
  readonly metadataPatch?: Readonly<Record<string, unknown>>;
}): Promise<FileRow>;
```

Implementation:

```ts
async updateFileIngestionState(input) {
  let updateQuery = db
    .updateTable('files')
    .set({
      status: input.status,
      updated_at: nowIso(),
    })
    .where('id', '=', input.id);

  if (input.metadataPatch !== undefined) {
    updateQuery = updateQuery.set({
      metadata_json: sql`metadata_json || ${jsonb(input.metadataPatch)}`,
    });
  }

  return updateQuery.returningAll().executeTakeFirstOrThrow();
}
```

Keep existing `updateFileStatus(id, status)` as a wrapper calling `updateFileIngestionState({ id, status })`.

- [ ] **Step 5: Write file service tests for multi-registration and vision metadata**

Modify `tests/main/services/files-service.test.ts`:

```ts
it('registers multiple selected files and returns safe partial results', async () => {
  const fixture = await createFilesFixture();

  try {
    const notesPath = join(fixture.tempDir, 'notes.md');
    const unsupportedPath = join(fixture.tempDir, 'archive.zip');
    await writeFile(notesPath, '# Notes', 'utf8');
    await writeFile(unsupportedPath, Buffer.from('zip-ish'));

    const result = await fixture.service.registerLocalFiles({
      projectId: fixture.project.id,
      sessionId: fixture.session.id,
      localPaths: [notesPath, unsupportedPath],
    });

    expect(result.cancelled).toBe(false);
    expect(result.files).toEqual([
      expect.objectContaining({
        originalName: 'notes.md',
        kind: 'rag-text',
      }),
    ]);
    expect(result.rejected).toEqual([
      {
        originalName: 'archive.zip',
        message: 'Этот тип файла пока не поддерживается.',
      },
    ]);
  } finally {
    await fixture.cleanup();
  }
});
```

Add image metadata test:

```ts
it('registers image attachments with vision availability metadata', async () => {
  const fixture = await createFilesFixture();

  try {
    const imagePath = join(fixture.tempDir, 'image.png');
    await writeFile(imagePath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    const dto = await fixture.service.registerLocalFile({
      projectId: fixture.project.id,
      sessionId: fixture.session.id,
      localPath: imagePath,
      mimeType: 'image/png',
    });

    expect(dto.kind).toBe('image-attachment');
    expect(dto.metadata).toEqual({
      vision: { available: false, reason: 'chat-model-missing' },
    });
    expect(await fixture.jobQueue.listActive()).toEqual([]);
  } finally {
    await fixture.cleanup();
  }
});
```

- [ ] **Step 6: Run file service tests to verify failure**

Run:

```powershell
npm run test -- tests/main/services/files-service.test.ts tests/main/files/vision-attachment.test.ts
```

Expected: FAIL because `registerLocalFiles`, `kind` in DTO and vision metadata are incomplete.

- [ ] **Step 7: Implement service changes**

Modify `src/main/services/files-service.ts`:

- Add `registerLocalFiles(input)` to `FilesService`.
- Add `localPaths: readonly string[]` input type.
- Convert unsupported file errors to `{ originalName, message: 'Этот тип файла пока не поддерживается.' }`.
- Keep service-unavailable errors throwing so the UI receives a single unavailable error when file-vault/job queue is not configured.
- For image attachments, load project via `repositories.projects.getProject(input.projectId)`, load provider models only if `project.provider_id` exists, call `resolveVisionAttachmentMetadata()`, and write metadata `{ vision: metadata }`.
- For `rag-text`, keep enqueueing `file.ingest`.
- Return `IpcResponse<'files:selectAndRegister'>`.

Implementation shape:

```ts
async registerLocalFiles(input) {
  const files = [];
  const rejected = [];

  for (const localPath of input.localPaths) {
    try {
      files.push(
        await this.registerLocalFile({
          projectId: input.projectId,
          sessionId: input.sessionId,
          localPath,
        }),
      );
    } catch (error) {
      if (error instanceof RangeError) {
        rejected.push({
          originalName: basename(localPath),
          message: 'Этот тип файла пока не поддерживается.',
        });
        continue;
      }

      throw error;
    }
  }

  return { cancelled: false, files, rejected };
}
```

Use a private helper instead of `this.registerLocalFile` if object method binding makes TypeScript unhappy.

- [ ] **Step 8: Run service tests**

Run:

```powershell
npm run test -- tests/main/services/files-service.test.ts tests/main/files/vision-attachment.test.ts tests/shared/ipc-contracts.test.ts
```

Expected: PASS.

- [ ] **Step 9: Commit file registration hardening**

Run:

```powershell
git add src/main/services/files-service.ts src/main/db/repositories/files.ts src/main/files/vision-attachment.ts tests/main/services/files-service.test.ts tests/main/files/vision-attachment.test.ts tests/shared/ipc-contracts.test.ts
git commit -m "feat: harden file registration metadata"
```

Expected: commit succeeds.

## Task 4: Internal Embedding Runtime And Ingestion Runner

**Files:**

- Create: `src/main/rag/local-embedding-runtime.ts`
- Create: `src/main/files/file-ingestion-runner.ts`
- Modify: `src/main/files/file-ingestion-pipeline.ts`
- Modify: `src/main/files/file-ingestion-worker.ts`
- Modify: `src/main/services/index.ts`
- Modify: `src/main/backend.ts`
- Test: `tests/main/rag/local-embedding-runtime.test.ts`
- Test: `tests/main/files/file-ingestion-runner.test.ts`
- Modify: `tests/main/files/file-ingestion-pipeline.test.ts`
- Modify: `tests/main/files/file-ingestion-worker.test.ts`
- Modify: `tests/main/services/backend-services.test.ts`
- Modify: `tests/main/backend.test.ts`

- [ ] **Step 1: Write local embedding runtime tests**

Create `tests/main/rag/local-embedding-runtime.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createLocalHashEmbeddingRuntime } from '@main/rag/local-embedding-runtime';

describe('local hash embedding runtime', () => {
  it('creates deterministic normalized vectors without provider access', async () => {
    const runtime = createLocalHashEmbeddingRuntime();
    const first = await runtime.embed(['same text']);
    const second = await runtime.embed(['same text']);

    expect(runtime).toMatchObject({
      name: 'local-hash-v1',
      version: '1',
      dimensions: 64,
    });
    expect(first).toEqual(second);
    expect(first[0]).toHaveLength(64);
    expect(first[0]?.some((value) => value !== 0)).toBe(true);
  });
});
```

- [ ] **Step 2: Add local embedding runtime**

Create `src/main/rag/local-embedding-runtime.ts`:

```ts
import { createHash } from 'node:crypto';
import type { EmbeddingRuntime } from '@main/files/file-ingestion-pipeline';

const dimensions = 64;

function embedOne(text: string): number[] {
  const vector = Array.from({ length: dimensions }, () => 0);
  const normalized = text.normalize('NFKC').toLowerCase();
  const tokens = normalized.match(/[\p{L}\p{N}_]+/gu) ?? [normalized];

  for (const token of tokens) {
    const digest = createHash('sha256').update(token).digest();

    for (let index = 0; index < digest.length; index += 2) {
      const bucket = digest[index] % dimensions;
      const sign = (digest[index + 1] ?? 0) % 2 === 0 ? 1 : -1;
      vector[bucket] += sign;
    }
  }

  const magnitude = Math.hypot(...vector);

  if (magnitude === 0) {
    return vector;
  }

  return vector.map((value) => value / magnitude);
}

export function createLocalHashEmbeddingRuntime(): EmbeddingRuntime {
  return {
    name: 'local-hash-v1',
    version: '1',
    dimensions,
    embed: async (texts) => texts.map(embedOne),
  };
}
```

- [ ] **Step 3: Write pipeline progress test**

Modify `tests/main/files/file-ingestion-pipeline.test.ts`:

```ts
it('updates job progress through parsing, chunking and embedding phases', async () => {
  const fixture = createFixture();
  const jobQueue = {
    updateProgress: vi.fn(),
    complete: vi.fn(),
    fail: vi.fn(),
  };

  await runFileIngestionPipeline({
    fileId: 'fixture-file',
    text: 'Progress updates are visible.',
    embeddingRuntime: {
      name: 'local-hash-v1',
      version: '1',
      dimensions: 2,
      embed: async (texts) => texts.map(() => [0.2, 0.8]),
    },
    repositories: fixture.repositories,
    semanticIndex: fixture.semanticIndex,
    collectionName: 'knowledge_chunks',
    jobQueue,
    jobId: 'job-1',
  });

  expect(jobQueue.updateProgress).toHaveBeenCalledWith('job-1', {
    progress: 0.2,
    userStatus: 'Читаем файл',
    detailsPatch: { phase: 'parsing' },
  });
  expect(jobQueue.updateProgress).toHaveBeenCalledWith('job-1', {
    progress: 0.45,
    userStatus: 'Разбиваем файл на фрагменты',
    detailsPatch: expect.objectContaining({ phase: 'chunking' }),
  });
  expect(jobQueue.updateProgress).toHaveBeenCalledWith('job-1', {
    progress: 0.7,
    userStatus: 'Строим локальные embeddings',
    detailsPatch: expect.objectContaining({ phase: 'embedding' }),
  });
});
```

- [ ] **Step 4: Add job progress and metadata errors to pipeline**

Modify `src/main/files/file-ingestion-pipeline.ts`:

- Extend `jobQueue` type with `updateProgress`.
- Before each status change, call a helper:

```ts
async function updateJobProgress(
  input: RunFileIngestionPipelineInput,
  progress: number,
  userStatus: string,
  phase: string,
  detailsPatch: Readonly<Record<string, unknown>> = {},
): Promise<void> {
  if (input.jobQueue === undefined || input.jobId === undefined) {
    return;
  }

  await input.jobQueue.updateProgress(input.jobId, {
    progress,
    userStatus,
    detailsPatch: { phase, ...detailsPatch },
  });
}
```

- Use exact phases:
  - `parsing`, progress `0.2`, user status `Читаем файл`;
  - `chunking`, progress `0.45`, user status `Разбиваем файл на фрагменты`, details `chunkCount`;
  - `embedding`, progress `0.7`, user status `Строим локальные embeddings`, details `chunkCount`;
  - `indexing`, progress `0.9`, user status `Записываем индекс`, details `vectorCount`.
- On catch, update file metadata with:

```ts
{
  ingestion: {
    errorMessage: serializeError(error).message,
    failedAt: new Date().toISOString(),
  },
}
```

Use `updateFileIngestionState` when available; keep compatibility with `updateFileStatus` for tests that pass the narrower fake repository.

- [ ] **Step 5: Write ingestion runner tests**

Create `tests/main/files/file-ingestion-runner.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createFileIngestionRunner } from '@main/files/file-ingestion-runner';

describe('file ingestion runner', () => {
  it('ensures collections once and runs at most one claim loop at a time', async () => {
    const ensureCollections = vi.fn();
    const claimAndRun = vi.fn().mockResolvedValueOnce({ fileId: 'file-1' }).mockResolvedValue(null);
    const runner = createFileIngestionRunner({
      ensureCollections,
      claimAndRun,
      intervalMs: 1000,
      onError: vi.fn(),
    });

    await Promise.all([runner.runOnce(), runner.runOnce()]);

    expect(ensureCollections).toHaveBeenCalledTimes(1);
    expect(claimAndRun).toHaveBeenCalledTimes(1);
  });

  it('starts and stops a polling timer', () => {
    vi.useFakeTimers();
    const runner = createFileIngestionRunner({
      ensureCollections: vi.fn(),
      claimAndRun: vi.fn(async () => null),
      intervalMs: 1000,
      onError: vi.fn(),
    });

    runner.start();
    runner.start();
    vi.advanceTimersByTime(2500);
    runner.stop();
    vi.advanceTimersByTime(2500);

    expect(runner.isRunning()).toBe(false);
    vi.useRealTimers();
  });
});
```

- [ ] **Step 6: Add ingestion runner**

Create `src/main/files/file-ingestion-runner.ts`:

```ts
export type FileIngestionRunner = {
  readonly start: () => void;
  readonly stop: () => void;
  readonly runOnce: () => Promise<void>;
  readonly isRunning: () => boolean;
};

export function createFileIngestionRunner(input: {
  readonly ensureCollections: () => Promise<void>;
  readonly claimAndRun: () => Promise<unknown>;
  readonly intervalMs?: number;
  readonly onError?: (error: unknown) => void;
}): FileIngestionRunner {
  const intervalMs = input.intervalMs ?? 1500;
  let timer: ReturnType<typeof setInterval> | null = null;
  let activeRun: Promise<void> | null = null;
  let collectionsReady: Promise<void> | null = null;

  async function runOnce(): Promise<void> {
    if (activeRun !== null) {
      return activeRun;
    }

    activeRun = (async () => {
      collectionsReady ??= input.ensureCollections();
      await collectionsReady;
      await input.claimAndRun();
    })()
      .catch((error) => {
        input.onError?.(error);
      })
      .finally(() => {
        activeRun = null;
      });

    return activeRun;
  }

  return {
    start() {
      if (timer !== null) {
        return;
      }

      void runOnce();
      timer = setInterval(() => {
        void runOnce();
      }, intervalMs);
    },
    stop() {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    },
    runOnce,
    isRunning: () => timer !== null,
  };
}
```

- [ ] **Step 7: Wire runtime into backend services**

Modify `src/main/services/index.ts`:

- Import `createQdrantClient`, `createQdrantSemanticIndex`, `ensureInfinityCollections`, `qdrantCollections`, `createLocalHashEmbeddingRuntime`, `claimAndRunFileIngestionJob`, `createFileIngestionRunner`.
- Create one `jobQueue` and reuse it for files service, jobs service and runner.
- If `options.localServicesConfig` exists, create:

```ts
const embeddingRuntime = createLocalHashEmbeddingRuntime();
const qdrantClient = createQdrantClient(options.localServicesConfig.qdrant);
const semanticIndex = createQdrantSemanticIndex(qdrantClient);
const fileVault = createFileVaultClient(options.localServicesConfig.fileVault);
const fileIngestionRunner = createFileIngestionRunner({
  ensureCollections: () => ensureInfinityCollections(qdrantClient, { vectorSize: embeddingRuntime.dimensions }),
  claimAndRun: () =>
    claimAndRunFileIngestionJob({
      repositories,
      jobQueue,
      fileVault,
      semanticIndex,
      embeddingRuntime,
      collectionName: qdrantCollections.knowledgeChunks,
    }),
  onError: (error) => {
    console.error('File ingestion runner failed.', error);
  },
});
```

- Return `fileIngestionRunner` as a non-IPC service property.
- Keep renderer DTOs secret-free.

Modify `src/main/backend.ts`:

- After services are created, call `services.fileIngestionRunner?.start()`.
- In `dispose`, call `services.fileIngestionRunner?.stop()` before `db.destroy()`.

- [ ] **Step 8: Run runner and pipeline tests**

Run:

```powershell
npm run test -- tests/main/rag/local-embedding-runtime.test.ts tests/main/files/file-ingestion-runner.test.ts tests/main/files/file-ingestion-pipeline.test.ts tests/main/files/file-ingestion-worker.test.ts tests/main/services/backend-services.test.ts tests/main/backend.test.ts
```

Expected: PASS.

- [ ] **Step 9: Commit ingestion runtime**

Run:

```powershell
git add src/main/rag/local-embedding-runtime.ts src/main/files/file-ingestion-runner.ts src/main/files/file-ingestion-pipeline.ts src/main/files/file-ingestion-worker.ts src/main/services/index.ts src/main/backend.ts tests/main/rag/local-embedding-runtime.test.ts tests/main/files/file-ingestion-runner.test.ts tests/main/files/file-ingestion-pipeline.test.ts tests/main/files/file-ingestion-worker.test.ts tests/main/services/backend-services.test.ts tests/main/backend.test.ts
git commit -m "feat: run local file ingestion jobs"
```

Expected: commit succeeds.

## Task 5: Files Overlay UI And Composer Integration

**Files:**

- Create: `src/features/files/files-query-keys.ts`
- Create: `src/features/files/file-status-model.ts`
- Create: `src/features/files/FileUploadOverlay.tsx`
- Create: `src/features/files/FileUploadOverlay.module.css`
- Create: `src/features/files/index.ts`
- Modify: `src/features/chat/ChatComposer.tsx`
- Modify: `src/features/chat/ChatScreen.tsx`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/file-status-model.test.ts`
- Test: `tests/app/file-upload-overlay.test.tsx`
- Modify: `tests/app/chat-screen.test.tsx`
- Modify: `tests/app/chat-ui-store.test.ts`

- [ ] **Step 1: Write file status model tests**

Create `tests/app/file-status-model.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { describeFileStatus, formatFileSize } from '@features/files/file-status-model';

describe('file status model', () => {
  it('formats file sizes for compact status rows', () => {
    expect(formatFileSize(42)).toBe('42 B');
    expect(formatFileSize(1536)).toBe('1.5 KB');
    expect(formatFileSize(2 * 1024 * 1024)).toBe('2.0 MB');
  });

  it('maps file status and active job progress to calm labels', () => {
    expect(
      describeFileStatus({
        file: {
          id: 'file-1',
          status: 'embedding',
          metadata: {},
        },
        activeJob: {
          progress: 0.7,
          userStatus: 'Строим локальные embeddings',
        },
      }),
    ).toEqual({
      label: 'Строим локальные embeddings',
      detail: '70%',
      tone: 'info',
    });
  });

  it('uses ingestion error metadata for understandable failures', () => {
    expect(
      describeFileStatus({
        file: {
          id: 'file-1',
          status: 'error',
          metadata: {
            ingestion: { errorMessage: 'Text file must be valid UTF-8.' },
          },
        },
      }),
    ).toMatchObject({
      label: 'Ошибка индексации',
      detail: 'Text file must be valid UTF-8.',
      tone: 'warning',
    });
  });
});
```

- [ ] **Step 2: Add file status model**

Create `src/features/files/file-status-model.ts`:

```ts
import type { IpcResponse, JsonValue } from '@shared/ipc';
import type { BadgeTone } from '@shared/ui';

type FileDto = IpcResponse<'files:listProjectFiles'>[number];
type ActiveJob = IpcResponse<'jobs:listActive'>[number];

export type FileStatusDescription = {
  readonly label: string;
  readonly detail: string | null;
  readonly tone: BadgeTone;
};

export function formatFileSize(sizeBytes: number): string {
  if (sizeBytes < 1024) {
    return `${sizeBytes} B`;
  }

  if (sizeBytes < 1024 * 1024) {
    return `${(sizeBytes / 1024).toFixed(1)} KB`;
  }

  return `${(sizeBytes / 1024 / 1024).toFixed(1)} MB`;
}

function getIngestionError(metadata: JsonValue): string | null {
  if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) {
    return null;
  }

  const ingestion = metadata.ingestion;

  if (typeof ingestion !== 'object' || ingestion === null || Array.isArray(ingestion)) {
    return null;
  }

  return typeof ingestion.errorMessage === 'string' ? ingestion.errorMessage : null;
}

export function describeFileStatus(input: {
  readonly file: Pick<FileDto, 'id' | 'metadata' | 'status'>;
  readonly activeJob?: Pick<ActiveJob, 'progress' | 'userStatus'>;
}): FileStatusDescription {
  if (input.activeJob !== undefined) {
    return {
      label: input.activeJob.userStatus,
      detail: `${Math.round(input.activeJob.progress * 100)}%`,
      tone: 'info',
    };
  }

  switch (input.file.status) {
    case 'registered':
      return { label: 'Ожидает обработки', detail: null, tone: 'default' };
    case 'parsing':
      return { label: 'Читаем файл', detail: null, tone: 'info' };
    case 'chunking':
      return { label: 'Разбиваем на фрагменты', detail: null, tone: 'info' };
    case 'embedding':
      return { label: 'Строим embeddings', detail: null, tone: 'info' };
    case 'indexed':
      return { label: 'Индекс готов', detail: null, tone: 'success' };
    case 'error':
      return {
        label: 'Ошибка индексации',
        detail: getIngestionError(input.file.metadata),
        tone: 'warning',
      };
  }
}
```

- [ ] **Step 3: Add query keys**

Create `src/features/files/files-query-keys.ts`:

```ts
export const filesQueryKeys = {
  projectFiles: (projectId: string) => ['files', 'project', projectId] as const,
  activeJobs: () => ['jobs', 'active'] as const,
};
```

- [ ] **Step 4: Write overlay tests**

Create `tests/app/file-upload-overlay.test.tsx`:

```tsx
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { FileUploadOverlay } from '@features/files';
import type { IpcResponse } from '@shared/ipc';

function file(overrides: Partial<IpcResponse<'files:listProjectFiles'>[number]> = {}) {
  return {
    id: 'file-1',
    projectId: 'project-1',
    sessionId: 'session-1',
    originalName: 'notes.md',
    mimeType: 'text/markdown',
    kind: 'rag-text',
    sha256: 'a'.repeat(64),
    sizeBytes: 1536,
    status: 'indexed',
    metadata: {},
    createdAt: '2026-05-19T10:00:00.000Z',
    updatedAt: '2026-05-19T10:00:00.000Z',
    ...overrides,
  } satisfies IpcResponse<'files:listProjectFiles'>[number];
}

function renderOverlay() {
  const queryClient = createInfinityQueryClient();

  return render(
    <QueryClientProvider client={queryClient}>
      <FileUploadOverlay onClose={vi.fn()} projectId="project-1" sessionId="session-1" />
    </QueryClientProvider>,
  );
}

describe('FileUploadOverlay', () => {
  it('lists project files and starts native selection registration', async () => {
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        files: {
          listProjectFiles: vi.fn(async () => [file()]),
          selectAndRegister: vi.fn(async () => ({ cancelled: false, files: [file()], rejected: [] })),
        },
        jobs: {
          listActive: vi.fn(async () => []),
        },
      },
    });

    renderOverlay();

    expect(await screen.findByText('notes.md')).toBeInTheDocument();
    expect(screen.getByText('1.5 KB')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Добавить файл' }));

    await waitFor(() => {
      expect(window.infinity.files.selectAndRegister).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
      });
    });
  });

  it('shows rejected file messages without closing the overlay', async () => {
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        files: {
          listProjectFiles: vi.fn(async () => []),
          selectAndRegister: vi.fn(async () => ({
            cancelled: false,
            files: [],
            rejected: [{ originalName: 'archive.zip', message: 'Этот тип файла пока не поддерживается.' }],
          })),
        },
        jobs: {
          listActive: vi.fn(async () => []),
        },
      },
    });

    renderOverlay();
    fireEvent.click(await screen.findByRole('button', { name: 'Добавить файл' }));

    expect(await screen.findByText('archive.zip')).toBeInTheDocument();
    expect(screen.getByText('Этот тип файла пока не поддерживается.')).toBeInTheDocument();
  });
});
```

- [ ] **Step 5: Add i18n copy**

Modify `src/shared/i18n/resources.ts`:

```ts
files: {
  title: 'Файлы проекта',
  description: 'Текстовые файлы индексируются локально. Изображения сохраняются как вложения.',
  add: 'Добавить файл',
  close: 'Закрыть файлы',
  loading: 'Загружаем файлы...',
  loadError: 'Не удалось загрузить файлы.',
  uploadError: 'Не удалось добавить файл.',
  empty: 'Файлы пока не добавлены',
  supported: 'Поддерживаются txt, md, jpg, png, webp и gif.',
  rejectedTitle: 'Файл не добавлен',
  kind: {
    ragText: 'RAG текст',
    imageAttachment: 'Изображение',
    unknown: 'Файл',
  },
  visionUnavailable: 'Текущая модель не поддерживает vision.',
}
```

Keep all user-facing copy in Russian.

- [ ] **Step 6: Implement overlay**

Create `src/features/files/FileUploadOverlay.tsx`:

- Use `useQuery` for `window.infinity.files.listProjectFiles({ projectId })`.
- Use `useQuery` for `window.infinity.jobs.listActive()`.
- Filter active jobs by `projectId` and `fileId`.
- Use `useMutation` for `window.infinity.files.selectAndRegister({ projectId, sessionId })`.
- Invalidate project files and active jobs after successful registration.
- Render a centered `ModalSurface` with:
  - title;
  - icon-only close button with `aria-label`;
  - primary `Добавить файл` button with `Paperclip` or `Upload`;
  - supported types note;
  - quiet loading/empty/error states;
  - file rows with name, kind badge, size, status chip, optional error detail;
  - rejected file messages after a selection.
- Do not render local paths, storage keys, tokens, Qdrant URLs or Postgres URLs.

- [ ] **Step 7: Add overlay CSS**

Create `src/features/files/FileUploadOverlay.module.css` with:

```css
.backdrop {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: grid;
  place-items: start center;
  padding: 76px 24px 24px;
  background: color-mix(in srgb, var(--color-app-bg) 68%, transparent);
}

.surface {
  display: grid;
  width: min(760px, 100%);
  max-height: min(700px, calc(100vh - 120px));
  gap: 18px;
  overflow: hidden;
  padding: 22px;
}

.header {
  display: flex;
  align-items: start;
  justify-content: space-between;
  gap: 18px;
}

.titleBlock {
  display: grid;
  gap: 4px;
}

.titleBlock h2 {
  margin: 0;
  color: var(--color-text);
  font-size: 20px;
  font-weight: 640;
  letter-spacing: 0;
}

.titleBlock p,
.note,
.meta,
.detail {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 13px;
  line-height: 1.45;
}

.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.list {
  display: grid;
  gap: 8px;
  min-height: 0;
  overflow-y: auto;
  margin: 0;
  padding: 0 2px 0 0;
  list-style: none;
}

.row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px 14px;
  border-top: 1px solid color-mix(in srgb, var(--color-border) 72%, transparent);
  padding: 12px 0 0;
}

.name {
  overflow-wrap: anywhere;
  color: var(--color-text);
  font-weight: 600;
}

.badges {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
}
```

Use existing theme tokens only.

- [ ] **Step 8: Export feature**

Create `src/features/files/index.ts`:

```ts
export { FileUploadOverlay } from './FileUploadOverlay';
export { describeFileStatus, formatFileSize } from './file-status-model';
export { filesQueryKeys } from './files-query-keys';
```

- [ ] **Step 9: Wire composer and chat screen**

Modify `src/features/chat/ChatComposer.tsx`:

- Replace attachment tray placeholder toggle with an `onOpenFiles` prop.
- Keep macros and suggestions local UI state.
- Paperclip button calls `onOpenFiles`.

Implementation shape:

```tsx
type ChatComposerProps = {
  readonly sessionId: string;
  readonly disabled: boolean;
  readonly onOpenFiles: () => void;
  readonly onSend: (content: string) => void;
};
```

Modify `src/features/chat/ChatScreen.tsx`:

- Import `FileUploadOverlay`.
- Pass `onOpenFiles={() => openOverlay('files')}` to `ChatComposer`.
- Render:

```tsx
{activeOverlay === 'files' ? (
  <FileUploadOverlay
    onClose={closeOverlay}
    projectId={projectId}
    sessionId={sessionId}
  />
) : null}
```

- Keep `activeOverlay === 'search'` behavior unchanged.

- [ ] **Step 10: Update chat tests**

Modify `tests/app/chat-screen.test.tsx`:

- Extend `installInfinityMock` with `files` and `jobs` bridge methods.
- Replace the attachment placeholder expectation with:

```ts
fireEvent.click(screen.getByRole('button', { name: 'Прикрепить' }));

expect(await screen.findByRole('dialog', { name: 'Файлы проекта' })).toBeInTheDocument();
expect(window.infinity.files.listProjectFiles).toHaveBeenCalledWith({ projectId: 'project-1' });
```

Modify `tests/app/chat-ui-store.test.ts` so it no longer expects attachment tray state if `attachmentTrayOpenBySessionId` is removed. If the store keeps the field for compatibility, assert that files overlay is app-level state and no canonical files are stored in chat UI state.

- [ ] **Step 11: Run UI tests**

Run:

```powershell
npm run test -- tests/app/file-status-model.test.ts tests/app/file-upload-overlay.test.tsx tests/app/chat-screen.test.tsx tests/app/chat-ui-store.test.ts
```

Expected: PASS.

- [ ] **Step 12: Commit files UI**

Run:

```powershell
git add src/features/files src/features/chat/ChatComposer.tsx src/features/chat/ChatScreen.tsx src/features/chat/ChatScreen.module.css src/shared/i18n/resources.ts tests/app/file-status-model.test.ts tests/app/file-upload-overlay.test.tsx tests/app/chat-screen.test.tsx tests/app/chat-ui-store.test.ts
git commit -m "feat: add files upload overlay"
```

Expected: commit succeeds.

## Task 6: Files Context v0 For Chat Runtime

**Files:**

- Modify: `src/main/db/repositories/files.ts`
- Create: `src/main/chat/file-context-retriever.ts`
- Modify: `src/main/chat/context-assembler.ts`
- Modify: `src/main/services/chat-runtime-service.ts`
- Modify: `src/main/services/index.ts`
- Test: `tests/main/chat/file-context-retriever.test.ts`
- Modify: `tests/main/services/chat-runtime-service.test.ts`
- Modify: `tests/main/db/repositories.test.ts`

- [x] **Step 1: Write repository test for vector-id chunk lookup**

Add a test that registers an indexed `rag-text` file, inserts chunks with `vector_id`, then asks the repository for chunks by vector id.

Expected behavior:

- only chunks whose `vector_id` is in the requested list are returned;
- file metadata needed for prompt rendering is included: `fileId`, `projectId`, `sessionId`, `originalName`, `status`, `kind`;
- returned rows preserve Qdrant hit order, not database insertion order.

Test shape:

```ts
const rows = await repos.files.listChunksByVectorIds(['vector-b', 'vector-a']);

expect(rows.map((row) => row.vector_id)).toEqual(['vector-b', 'vector-a']);
expect(rows[0]).toEqual(
  expect.objectContaining({
    original_name: 'deep-research-briefs.md',
    file_status: 'indexed',
    file_kind: 'rag-text',
  }),
);
```

- [x] **Step 2: Run repository test to verify failure**

Run:

```powershell
npm run test -- tests/main/db/repositories.test.ts
```

Expected: FAIL because `listChunksByVectorIds` does not exist.

- [x] **Step 3: Add vector-id chunk lookup**

Modify `src/main/db/repositories/files.ts`:

```ts
export type RetrievedFileChunkRow = FileChunkRow & {
  readonly original_name: string;
  readonly file_status: FileRow['status'];
  readonly file_kind: FileRow['kind'];
};

export type FilesRepository = {
  registerFile(input: RegisterFileInput): Promise<FileRow>;
  getFile(id: string): Promise<FileRow | null>;
  updateFileStatus(id: string, status: FileRow['status']): Promise<FileRow>;
  updateFileIngestionState(input: UpdateFileIngestionStateInput): Promise<FileRow>;
  replaceFileChunks(input: {
    readonly fileId: string;
    readonly chunks: readonly ReplaceFileChunkInput[];
  }): Promise<FileChunkRow[]>;
  listProjectFiles(projectId: string): Promise<FileRow[]>;
  listChunksByVectorIds(vectorIds: readonly string[]): Promise<RetrievedFileChunkRow[]>;
};
```

Implementation shape:

```ts
async listChunksByVectorIds(vectorIds) {
  if (vectorIds.length === 0) {
    return [];
  }

  const order = new Map(vectorIds.map((id, index) => [id, index]));
  const rows = await db
    .selectFrom('file_chunks')
    .innerJoin('files', 'files.id', 'file_chunks.file_id')
    .select([
      'file_chunks.id',
      'file_chunks.file_id',
      'file_chunks.project_id',
      'file_chunks.session_id',
      'file_chunks.chunk_index',
      'file_chunks.content',
      'file_chunks.token_estimate',
      'file_chunks.char_start',
      'file_chunks.char_end',
      'file_chunks.embedding_status',
      'file_chunks.vector_id',
      'file_chunks.metadata_json',
      'file_chunks.created_at',
      'file_chunks.updated_at',
      'files.original_name',
      'files.status as file_status',
      'files.kind as file_kind',
    ])
    .where('file_chunks.vector_id', 'in', vectorIds)
    .where('files.status', '=', 'indexed')
    .where('files.kind', '=', 'rag-text')
    .execute();

  return rows.sort(
    (left, right) =>
      (order.get(left.vector_id ?? '') ?? Number.MAX_SAFE_INTEGER) -
      (order.get(right.vector_id ?? '') ?? Number.MAX_SAFE_INTEGER),
  );
}
```

- [x] **Step 4: Write file context retriever tests**

Create `tests/main/chat/file-context-retriever.test.ts`.

Cover:

1. It embeds the user question, searches `knowledge_chunks` with `projectId` and `sourceType: 'file'`, fetches chunks by vector ids and returns a system message containing file names and excerpts.
2. It filters out chunks from a different session when the file chunk has a non-null `session_id`.
3. It returns no message when there are no hits or no matching indexed chunks.

Test shape:

```ts
const retriever = createFileContextRetriever({
  collectionName: 'knowledge_chunks',
  embeddingRuntime: {
    name: 'test',
    version: '1',
    dimensions: 2,
    embed: vi.fn(async () => [[1, 0]]),
  },
  filesRepository: {
    listChunksByVectorIds: vi.fn(async () => [
      {
        vector_id: 'vector-1',
        file_id: 'file-1',
        project_id: 'project-1',
        session_id: 'session-1',
        chunk_index: 0,
        content: 'Файл описывает доступные deep research briefs.',
        original_name: 'deep-research-briefs.md',
        file_status: 'indexed',
        file_kind: 'rag-text',
      },
    ]),
  },
  semanticIndex: {
    search: vi.fn(async () => [{ id: 'vector-1', score: 0.88 }]),
  },
});

const result = await retriever.retrieve({
  projectId: 'project-1',
  sessionId: 'session-1',
  query: 'Какие файлы доступны в проекте?',
});

expect(result.message?.content).toContain('deep-research-briefs.md');
expect(result.message?.content).toContain('Файл описывает доступные deep research briefs.');
```

- [x] **Step 5: Run retriever tests to verify failure**

Run:

```powershell
npm run test -- tests/main/chat/file-context-retriever.test.ts
```

Expected: FAIL because `file-context-retriever.ts` does not exist.

- [x] **Step 6: Implement file context retriever**

Create `src/main/chat/file-context-retriever.ts`.

Implementation requirements:

- use the same `EmbeddingRuntime` interface as ingestion;
- use `SemanticIndex.search()` against `qdrantCollections.knowledgeChunks`;
- filter Qdrant by `{ projectId, sourceType: 'file' }`;
- fetch chunk rows from Postgres by returned vector ids;
- keep only chunks where `session_id` is `null` or matches the active session;
- cap first version to 5 chunks and about 6000 characters total;
- return both the provider system message and structured chunk metadata for journal logging.

Core shape:

```ts
export type RetrievedFileContext = {
  readonly chunks: readonly RetrievedFileContextChunk[];
  readonly message: ProviderChatMessage | null;
};

export function createFileContextRetriever(dependencies: FileContextRetrieverDependencies) {
  return {
    async retrieve(input: RetrieveFileContextInput): Promise<RetrievedFileContext> {
      const [vector] = await dependencies.embeddingRuntime.embed([input.query]);

      if (vector === undefined) {
        return { chunks: [], message: null };
      }

      const hits = await dependencies.semanticIndex.search(dependencies.collectionName, {
        vector,
        limit: input.limit ?? 8,
        filter: { projectId: input.projectId, sourceType: 'file' },
      });
      const rows = await dependencies.filesRepository.listChunksByVectorIds(
        hits.map((hit) => hit.id),
      );
      const hitScoreById = new Map(hits.map((hit) => [hit.id, hit.score]));
      const chunks = rows
        .filter((row) => row.session_id === null || row.session_id === input.sessionId)
        .slice(0, 5)
        .map((row) => ({
          fileId: row.file_id,
          originalName: row.original_name,
          chunkIndex: row.chunk_index,
          content: row.content,
          score: hitScoreById.get(row.vector_id ?? '') ?? 0,
        }));

      return {
        chunks,
        message: buildFilesContextMessage(chunks),
      };
    },
  };
}
```

The message content must be explicit:

```ts
[
  'Контекст из индексированных файлов проекта.',
  'Используй эти выдержки только если они помогают ответить на вопрос. Если ответа в них нет, скажи, что в доступных файлах этого не найдено.',
  '',
  chunks.map((chunk) => `Файл: ${chunk.originalName}, фрагмент ${chunk.chunkIndex + 1}\n${chunk.content}`).join('\n\n---\n\n'),
].join('\n');
```

- [x] **Step 7: Extend context assembler**

Modify `src/main/chat/context-assembler.ts`:

```ts
type AssembleChatContextInput = {
  readonly fileContextMessage?: ProviderChatMessage | null;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly recentMessages: readonly MessageRow[];
  readonly maxRecentMessages?: number;
};
```

Place `fileContextMessage` after project settings and before recent messages:

```ts
return [
  { role: 'system', content: buildProjectSystemPrompt(project, session) },
  { role: 'system', content: buildProjectSettingsPrompt(project) },
  ...(fileContextMessage === null || fileContextMessage === undefined
    ? []
    : [fileContextMessage]),
  ...toProviderChatMessages(recentWindow),
];
```

- [x] **Step 8: Wire retriever into chat runtime**

Modify `src/main/services/chat-runtime-service.ts` so `createChatRuntimeService()` accepts optional runtime context dependencies without breaking existing tests:

```ts
export type ChatRuntimeContextDependencies = {
  readonly fileContextRetriever?: {
    readonly retrieve: (input: {
      readonly projectId: string;
      readonly sessionId: string;
      readonly query: string;
    }) => Promise<RetrievedFileContext>;
  };
};
```

Before `assembleChatContextV0()`, call the retriever:

```ts
let fileContext: RetrievedFileContext = { chunks: [], message: null };

try {
  fileContext =
    (await contextDependencies.fileContextRetriever?.retrieve({
      projectId: project.id,
      sessionId: session.id,
      query: parsed.content,
    })) ?? fileContext;
} catch (error) {
  await recordJournalSafely(journal, {
    level: 'warn',
    source: 'qdrant',
    area: 'chat',
    event: 'chat.file_context.failed',
    message: 'File context retrieval failed; continuing without file context.',
    projectId: project.id,
    sessionId: session.id,
    runId,
    error: errorToJournalError(error),
  });
}
```

Pass `fileContext.message` into the assembler and record selected chunks:

```ts
await recordJournalSafely(journal, {
  level: 'debug',
  source: 'qdrant',
  area: 'chat',
  event: 'chat.file_context.retrieved',
  message: 'Retrieved indexed file chunks for chat context.',
  projectId: project.id,
  sessionId: session.id,
  runId,
  details: {
    chunkCount: fileContext.chunks.length,
    files: fileContext.chunks.map((chunk) => ({
      fileId: chunk.fileId,
      originalName: chunk.originalName,
      chunkIndex: chunk.chunkIndex,
      score: chunk.score,
    })),
  },
  payload: fileContext.chunks,
});
```

- [x] **Step 9: Construct retriever in backend services**

Modify `src/main/services/index.ts`:

- import `createFileContextRetriever`;
- when `semanticIndex` and `embeddingRuntime` exist, create a retriever with `repositories.files`, `semanticIndex`, `embeddingRuntime` and `qdrantCollections.knowledgeChunks`;
- pass it to `createChatRuntimeService()`.

Implementation shape:

```ts
const fileContextRetriever =
  semanticIndex === undefined || embeddingRuntime === undefined
    ? undefined
    : createFileContextRetriever({
        collectionName: qdrantCollections.knowledgeChunks,
        embeddingRuntime,
        filesRepository: repositories.files,
        semanticIndex,
      });

chatRuntime: createChatRuntimeService(repositories, providerAdapters, journal, {
  ...(fileContextRetriever === undefined ? {} : { fileContextRetriever }),
}),
```

- [x] **Step 10: Add chat runtime integration tests**

Modify `tests/main/services/chat-runtime-service.test.ts`.

Add a test where `fileContextRetriever.retrieve()` returns a system message:

```ts
const fileContextRetriever = {
  retrieve: vi.fn(async () => ({
    chunks: [
      {
        fileId: 'file-1',
        originalName: 'deep-research-briefs.md',
        chunkIndex: 0,
        content: 'В проекте есть deep research briefs.',
        score: 0.91,
      },
    ],
    message: {
      role: 'system',
      content: 'Контекст из индексированных файлов проекта.\nФайл: deep-research-briefs.md\nВ проекте есть deep research briefs.',
    },
  })),
};

const runtime = createChatRuntimeService(fixture.backend.repositories, fakeRegistry, journal, {
  fileContextRetriever,
});
```

Assert:

- provider messages contain the file context system message before the user message;
- retriever receives the current `projectId`, `sessionId` and user query;
- journal receives `chat.file_context.retrieved`;
- the provider can answer using that context.

Add a second test where retriever throws and chat still streams, with a `chat.file_context.failed` journal entry.

- [x] **Step 11: Run targeted Files context tests**

Run:

```powershell
npm run test -- tests/main/chat/file-context-retriever.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/db/repositories.test.ts
```

Expected: PASS.

- [ ] **Step 12: Manual verification for file-to-chat loop**

Run:

```powershell
npm run dev
```

Manual checks:

- Open a Chat project with files enabled.
- Add a `.md` or `.txt` file that contains a distinctive fact.
- Wait until the file row says `Индекс готов`.
- Ask a direct question whose answer is only in that file.
- Expected: assistant answers using the file content.
- Open Journal and filter by area `chat` or `qdrant`.
- Expected: `chat.file_context.retrieved` shows selected file chunks and the provider request payload contains the file context system message.
- Ask an unrelated question.
- Expected: assistant does not pretend the file contains an unrelated answer.

- [x] **Step 13: Commit Files context v0**

Run:

```powershell
git add src/main/chat src/main/services/chat-runtime-service.ts src/main/services/index.ts src/main/db/repositories/files.ts tests/main/chat/file-context-retriever.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/db/repositories.test.ts
git commit -m "feat: add file context retrieval to chat"
```

Expected: commit succeeds.

## Task 7: End-To-End File Ingestion Verification

**Files:**

- Verify: `src/main/files`
- Verify: `src/main/rag`
- Verify: `src/main/services`
- Verify: `src/features/files`
- Verify: `src/features/chat`
- Verify: `tests`

- [x] **Step 1: Run targeted Stage 9 tests**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/files-service.test.ts tests/main/files/vision-attachment.test.ts tests/main/rag/local-embedding-runtime.test.ts tests/main/files/file-ingestion-runner.test.ts tests/main/files/file-ingestion-pipeline.test.ts tests/main/files/file-ingestion-worker.test.ts tests/main/chat/file-context-retriever.test.ts tests/main/services/chat-runtime-service.test.ts tests/app/file-status-model.test.ts tests/app/file-upload-overlay.test.tsx tests/app/chat-screen.test.tsx
```

Expected: PASS.

- [ ] **Step 2: Start local Docker backend if needed**

Run:

```powershell
npm run docker:dev:up
```

Expected: Postgres, Qdrant and file-vault are healthy on approved localhost ports.

Check:

```powershell
npm run docker:dev:ps
```

Expected: services show running/healthy status.

- [ ] **Step 3: Run Qdrant and file pipeline integration tests**

Run:

```powershell
npm run test -- tests/main/rag/qdrant-collections.test.ts tests/main/rag/semantic-index.test.ts tests/main/files/file-vault-client.test.ts tests/main/services/files-service.test.ts
```

Expected: PASS with Docker services available.

- [x] **Step 4: Run TypeScript**

Run:

```powershell
npm run typecheck
```

Expected: PASS.

- [x] **Step 5: Run lint**

Run:

```powershell
npm run lint
```

Expected: PASS with zero warnings.

- [x] **Step 6: Run all tests**

Run:

```powershell
npm run test
```

Expected: PASS.

- [x] **Step 7: Run production build**

Run:

```powershell
npm run build
```

Expected: PASS.

- [ ] **Step 8: Scan renderer for forbidden backend imports**

Run:

```powershell
$files = Get-ChildItem -Path src\app,src\features,src\shared -Recurse -File -Include *.ts,*.tsx
foreach ($file in $files) {
  $content = Get-Content -Raw -Encoding UTF8 $file.FullName
  if ($content -match "from 'electron'|from `"electron`"|ipcRenderer|from 'node:|from `"node:|@main/|kysely|pg|qdrant") {
    $file.FullName
  }
}
```

Expected: no output.

- [ ] **Step 9: Scan public DTOs for storage secrets**

Run:

```powershell
$files = Get-ChildItem -Path src\shared,src\preload,src\features -Recurse -File -Include *.ts,*.tsx
foreach ($file in $files) {
  $content = Get-Content -Raw -Encoding UTF8 $file.FullName
  if ($content -match "storageKey|file_path|filePath|localPath|INFINITY_FILE_VAULT_TOKEN|postgres://") {
    $file.FullName
  }
}
```

Expected: no production renderer/preload/shared file exposes storage secrets or local file paths. `src/shared/ipc/contracts.ts` may contain negative tests in comments only if added; production schemas must not expose these fields.

- [ ] **Step 10: Scan Zustand boundary**

Run:

```powershell
$stores = Get-ChildItem -Path src\app\state,src\features -Recurse -File -Include *store*.ts,*state*.ts
foreach ($file in $stores) {
  $content = Get-Content -Raw -Encoding UTF8 $file.FullName
  if ($content -match "FileDto|files:|filePath|storageKey|sha256|sizeBytes|backgroundJobs") {
    $file.FullName
  }
}
```

Expected: no canonical file rows or job rows are stored in Zustand. App-level `activeOverlay: 'files'` is allowed.

- [ ] **Step 11: Manual dev verification**

Run:

```powershell
npm run dev
```

Expected manual checks:

- Open or create a `Chat` project.
- Click the paperclip icon.
- The files overlay opens as a centered surface over chat.
- Add a `.md` or `.txt` file.
- The UI shows the file row without a local path.
- File status moves from queued/registered through parsing/chunking/embedding to indexed.
- Active job progress is visible as quiet status text.
- Qdrant `knowledge_chunks` receives points with payload containing `fileId`, `projectId`, `sessionId`, `chunkIndex`, `sourceType`, `originalName`.
- Ask a question whose answer is present only in the indexed text file.
- Assistant answers from the file content instead of saying there are no attached files.
- Journal includes `chat.file_context.retrieved` for that run and provider request payload contains a file context system message.
- Add `.jpg`/`.png`/`.webp`/`.gif`.
- Image is registered as an attachment and does not enqueue `file.ingest`.
- If the selected model lacks vision support, UI shows calm vision unavailable text.
- Try an unsupported file such as `.zip`.
- UI shows `Этот тип файла пока не поддерживается.` and does not crash.
- No permanent sidebar, right panel or dashboard panel appears.

- [ ] **Step 12: Commit verification fixes**

Run:

```powershell
git status --short
git add src tests 00plans/v1-rough-implementation-plan.md 00plans/v1-stage-9-files-rag-ingestion-plan.md
git commit -m "test: verify stage 9 files ingestion"
```

Expected: commit succeeds if verification produced fixes or documentation updates. If there are no changes, `git status --short` is clean.

## Acceptance Checklist

- [ ] Renderer never receives or sends local file paths.
- [ ] Renderer never imports `electron`, `node:*`, `fs`, `path`, `@main`, Kysely, Postgres, Qdrant or file-vault clients.
- [ ] `files:selectAndRegister` validates input and output through Zod.
- [ ] `files:selectAndRegister` opens the native file picker only from Electron main.
- [ ] Public file DTOs include safe `kind` and exclude `filePath`, `storageKey`, local paths and tokens.
- [ ] `txt` and `md` files are stored in file-vault, registered in Postgres and enqueue `file.ingest`.
- [ ] `jpg`, `jpeg`, `png`, `webp` and `gif` files are stored as image attachments and do not enqueue text ingestion.
- [ ] Image attachments record vision availability metadata based on the selected project chat model.
- [ ] Unsupported files are rejected with a clear Russian message.
- [ ] Ingestion runner starts with backend lifecycle and stops on backend dispose.
- [ ] Ingestion runner ensures Qdrant collections with the local embedding runtime dimension before claiming jobs.
- [ ] Ingestion runner does not run overlapping claim loops.
- [ ] Pipeline reads bytes from file-vault, parses UTF-8 text, chunks text and writes chunks to Postgres.
- [ ] Pipeline uses internal local embedding runtime, not selected chat provider embeddings.
- [ ] Pipeline writes semantic points to Qdrant `knowledge_chunks`.
- [ ] Pipeline updates file status through `parsing`, `chunking`, `embedding`, `indexed` or `error`.
- [ ] Pipeline updates job progress/user status during each phase.
- [ ] Pipeline stores understandable ingestion error metadata for UI display.
- [ ] Qdrant rollback still protects against Postgres chunk replacement failures.
- [x] Indexed text file chunks are retrieved for the next chat request when files are enabled.
- [x] Chat provider request includes a bounded file context system message before recent chat messages.
- [x] File context retrieval failures are logged and do not break normal chat responses.
- [ ] File overlay lists project files, active status and rejected selection messages.
- [ ] Paperclip opens files overlay from chat composer.
- [ ] Files UI uses TanStack Query for canonical file/job state and Zustand only for overlay open state.
- [ ] Files UI does not add permanent sidebar, right panel, dashboard grid or decorative hero UI.
- [x] `npm run typecheck` passes.
- [x] `npm run lint` passes.
- [x] `npm run test` passes.
- [x] `npm run build` passes.

## Risks And Mitigations

- Risk: native file selection leaks local paths to renderer.
  Mitigation: renderer calls `files:selectAndRegister` with only project/session IDs; native dialog and local paths stay in main process and service code; contract tests reject path fields in public DTOs.

- Risk: file-vault stores bytes but Postgres/job creation fails.
  Mitigation: `FilesService.registerLocalFile()` deletes stored bytes on failure and marks metadata errored when a row already exists; tests cover queue failure cleanup.

- Risk: selected chat provider is accidentally used for embeddings.
  Mitigation: Stage 9 creates `local-hash-v1` runtime in `src/main/rag/local-embedding-runtime.ts`; no provider adapter is passed to ingestion pipeline.

- Risk: deterministic hash embeddings are not semantically rich.
  Mitigation: this stage proves the local durable pipeline and Qdrant integration; a real local embedding model can replace the runtime behind the same `EmbeddingRuntime` interface without changing UI, IPC or file metadata.

- Risk: UI says `Индекс готов` while chat cannot answer from the indexed file.
  Mitigation: Files context v0 is part of Stage 9 acceptance. `indexed` means chunks are stored and retrievable into chat context; manual verification asks a file-only question and checks the Journal retrieval payload.

- Risk: Qdrant collection vector size mismatches runtime dimensions.
  Mitigation: runner calls `ensureInfinityCollections(qdrantClient, { vectorSize: embeddingRuntime.dimensions })` before claiming jobs. If a future runtime changes dimensions, add a documented rebuild/migration step before switching runtime.

- Risk: polling runner duplicates work.
  Mitigation: durable queue claims jobs with `FOR UPDATE SKIP LOCKED`; runner also prevents overlapping local claim loops.

- Risk: file status UI becomes a permanent management panel.
  Mitigation: UI lives only in a centered overlay opened from paperclip or future command palette.

- Risk: large files make Electron main feel busy.
  Mitigation: Stage 9 keeps parser/chunker pure and async around I/O, uses small local runtime v0, and isolates orchestration in `file-ingestion-runner.ts` so the same worker function can move to utility process/container later.

## Self-Review

- Spec coverage: the plan covers file upload modal, `txt/md` RAG ingestion, image attachment registration, Postgres metadata/status, file-vault bytes, durable Postgres jobs, local embeddings, Qdrant semantic points, Files context v0 for chat, quiet file status UI and understandable errors.
- Current-state fit: it builds on existing `FilesService.registerLocalFile()`, `file-ingestion-pipeline`, `file-ingestion-worker`, Postgres repositories, Qdrant semantic index, active jobs service, app overlay state and chat composer affordance.
- Scope check: it implements minimal indexed file chunk retrieval for chat. It does not implement advanced ranking, citations UI, memory extraction from files, PDF/DOCX parsing, provider-backed embeddings, drag-and-drop, file deletion, file preview or Playwright smoke. Those are separate stages or later refinements.
- Placeholder scan: file paths, channel names, schemas, helper names, test names, commands, expected outputs, status labels and commit messages are concrete.
- Type consistency: channel names consistently use `files:listProjectFiles` and `files:selectAndRegister`; DTO names use `fileDtoSchema`, `fileKindSchema` and `selectAndRegisterFilesResultSchema`; backend file code consistently uses `registerLocalFile`, `registerLocalFiles`, `runFileIngestionPipeline`, `claimAndRunFileIngestionJob` and `createFileIngestionRunner`.

## Execution Handoff

Plan complete and saved to `00plans/v1-stage-9-files-rag-ingestion-plan.md`.

Two execution options:

1. Subagent-Driven - dispatch a fresh subagent per task, review between tasks, fast iteration.
2. Inline Execution - execute tasks in this session using batch checkpoints.
