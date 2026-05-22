# Infinity Chat v1.1 Stage 1 Memory Context Debug UX Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Follow TDD: write or update the failing test first, run it red, implement, then run it green.

**Goal:** add a read-only memory context debug surface in the existing right-side memory drawer so a developer or advanced user can inspect which memory, summary, file context, and retrieval failures affected a recent chat request.

**Architecture:** reuse Stage 0 journal instrumentation instead of adding a new backend endpoint. The renderer reads `journal:list` through the existing typed preload bridge, derives a safe debug view in `memory-review-model.ts`, and joins memory refs with the already loaded memory drawer data only for short current previews. No canonical memory/debug state is stored in Zustand.

**Tech Stack:** Electron, React, TypeScript, typed IPC/Zod, TanStack Query, CSS Modules, shared UI primitives, Vitest, React Testing Library.

---

## Product Decisions

- Add a fourth memory drawer tab: `Контекст`.
- Use existing `window.infinity.journal.list()` with `areas: ['chat']`, `projectId`, optional `sessionId`, and `limit: 30`.
- Do not add `memory:getContextDebug`, new database tables, or new preload methods in this stage.
- Show only journal events from this allow-list:
  - `chat.memory_context.retrieved`;
  - `chat.memory_context.failed`;
  - `chat.file_context.retrieved`;
  - `chat.file_context.failed`.
- The "last run" is the newest run id among the allowed journal entries by `createdAt`.
- Show memory ids, scope, type, source type, pinned flag, priority, confidence, active summary id, file context count, and failures.
- Show short memory previews only when the memory id exists in the current `memory:listProjectMemory` result. Never derive previews from journal payload content.
- Never render provider settings, tokens, local paths, storage keys, hashes, Qdrant ids, raw journal payload objects, raw memory-context system messages, or raw file chunk content.
- Keep the drawer as a right-side global surface. Nested dialogs for create/edit/details remain modals; the debug view itself is not a modal.

## Preconditions

- Stage 0 is implemented and verified.
- `chat.memory_context.retrieved` journal entries contain `details.debugVersion: 1` and safe `payload.memoryContext` refs.
- `chat.memory_context.failed`, `chat.file_context.retrieved`, and `chat.file_context.failed` are written by `src/main/services/chat-runtime-service.ts`.
- The existing `journal:list` IPC path redacts secrets in renderer DTOs through `mapJournalEntryDto()`.

## Current Baseline

- `src/features/memory/MemoryReviewDrawer.tsx` has tabs for records, candidates, and events.
- `src/features/memory/memory-review-model.ts` owns labels, sorting, filtering, source descriptions, and small renderer-only data transforms.
- `src/features/memory/memory-query-keys.ts` owns TanStack Query keys for memory drawer queries.
- `src/shared/lib/electron-api.ts` and `src/preload/index.ts` already expose `journal.list()`.
- `src/shared/ipc/contracts.ts` already defines `journal:list`, `journalEntryDtoSchema`, and safe JSON DTOs.
- `tests/app/memory-review-overlay.test.tsx` already verifies drawer layout, redaction, tab behavior, and memory row actions.
- `tests/app/memory-review-model.test.ts` already verifies memory model helpers.

## Debug View Data Shape

Add renderer-only types to `src/features/memory/memory-review-model.ts`:

```ts
export type MemoryDebugMemoryRef = {
  readonly id: string;
  readonly scopeType: MemoryScope | null;
  readonly type: MemoryType | null;
  readonly sourceType: MemorySourceType | null;
  readonly pinned: boolean | null;
  readonly priority: number | null;
  readonly confidence: number | null;
  readonly preview: string | null;
};

export type MemoryDebugFailure = {
  readonly area: 'memory' | 'files';
  readonly message: string;
};

export type MemoryContextDebugRun = {
  readonly runId: string;
  readonly createdAt: string;
  readonly memoryEnabled: boolean | null;
  readonly pinnedMemory: readonly MemoryDebugMemoryRef[];
  readonly relevantMemory: readonly MemoryDebugMemoryRef[];
  readonly activeSummaryId: string | null;
  readonly fileContextCount: number | null;
  readonly retrievalFailures: readonly MemoryDebugFailure[];
};

export type MemoryContextDebugState = {
  readonly latest: MemoryContextDebugRun | null;
};
```

## File Structure

- Modify: `src/features/memory/memory-review-model.ts`
  - Owns safe journal-to-debug projection, short preview creation, event allow-listing, and formatting helpers.
- Modify: `src/features/memory/index.ts`
  - Exports the new debug model helpers and types used by tests and the drawer.
- Modify: `src/features/memory/memory-query-keys.ts`
  - Adds a stable query key for context debug journal reads.
- Modify: `src/features/memory/MemoryReviewDrawer.tsx`
  - Adds the `Контекст` tab, journal query, safe debug state derivation, and read-only panel.
- Modify: `src/features/memory/MemoryReviewOverlay.module.css`
  - Adds bounded, responsive debug panel styles.
- Modify: `src/shared/i18n/resources.ts`
  - Adds Russian labels for the new tab and panel.
- Modify: `tests/app/memory-review-model.test.ts`
  - Adds unit tests for safe journal parsing and preview behavior.
- Modify: `tests/app/memory-review-overlay.test.tsx`
  - Adds component tests for the tab, journal query, redaction, empty state, and layout.

## Task 1: Debug Model Tests

**Files:**
- Modify: `tests/app/memory-review-model.test.ts`

- [ ] **Step 1: Import the new helpers**

Update the import from `@features/memory`:

```ts
import {
  buildMemoryContextDebugState,
  buildMemorySourceLabel,
  describeCandidateStatus,
  describeMemoryDebugFailureArea,
  describeMemoryDebugRunStatus,
  describeMemoryScope,
  describeMemoryScopeDetails,
  describeMemoryType,
  describePriority,
  filterMemoryCandidatesForReview,
  filterMemoryItemsForReview,
  formatConfidence,
  getMemoryTypesForScope,
  sortMemoryItemsForReview,
} from '@features/memory';
```

- [ ] **Step 2: Add a journal entry helper**

Add this helper below `candidate()`:

```ts
type JournalEntry = IpcResponse<'journal:list'>['entries'][number];

function journalEntry(overrides: Partial<JournalEntry> = {}): JournalEntry {
  return {
    id: 'journal-1',
    createdAt: '2026-05-20T08:02:00.000Z',
    level: 'debug',
    source: 'qdrant',
    area: 'chat',
    event: 'chat.memory_context.retrieved',
    message: 'Retrieved memory context for chat request.',
    projectId: 'project-1',
    sessionId: 'session-1',
    fileId: null,
    jobId: null,
    providerId: null,
    runId: 'run-1',
    correlationId: null,
    durationMs: null,
    details: {},
    payload: null,
    error: null,
    ...overrides,
  };
}
```

- [ ] **Step 3: Add failing test for latest run projection**

Add this test inside `describe('memory review model', ...)`:

```ts
it('builds the latest context debug run from safe chat journal entries', () => {
  const pinned = memoryItem({
    id: 'memory-pinned',
    content: 'Пользователь предпочитает короткие ответы с Markdown.',
    pinned: true,
    priority: 5,
    scopeType: 'user',
    type: 'preference',
  });
  const relevant = memoryItem({
    id: 'memory-relevant',
    content: 'Проект называется Infinity Chat.',
    sourceType: 'message',
  });

  const state = buildMemoryContextDebugState({
    entries: [
      journalEntry({
        id: 'old-file',
        createdAt: '2026-05-20T08:00:00.000Z',
        event: 'chat.file_context.retrieved',
        runId: 'run-old',
        details: { chunkCount: 4 },
      }),
      journalEntry({
        id: 'new-memory',
        createdAt: '2026-05-20T08:02:00.000Z',
        event: 'chat.memory_context.retrieved',
        runId: 'run-new',
        details: {
          enabled: true,
          pinnedCount: 1,
          relevantCount: 1,
          summaryId: 'summary-active',
          debugVersion: 1,
        },
        payload: {
          memoryContext: {
            pinned: [
              {
                id: 'memory-pinned',
                scopeType: 'user',
                type: 'preference',
                sourceType: 'manual',
                pinned: true,
                priority: 5,
                confidence: null,
              },
            ],
            relevant: [
              {
                id: 'memory-relevant',
                scopeType: 'project',
                type: 'fact',
                sourceType: 'message',
                pinned: false,
                priority: 0,
                confidence: 0.82,
              },
            ],
            summary: {
              id: 'summary-active',
              kind: 'session',
              status: 'active',
            },
          },
        },
      }),
      journalEntry({
        id: 'new-file',
        createdAt: '2026-05-20T08:03:00.000Z',
        event: 'chat.file_context.retrieved',
        runId: 'run-new',
        details: { chunkCount: 2 },
      }),
    ],
    memoryItems: [pinned, relevant],
  });

  expect(state.latest).toMatchObject({
    runId: 'run-new',
    memoryEnabled: true,
    activeSummaryId: 'summary-active',
    fileContextCount: 2,
  });
  expect(state.latest?.pinnedMemory).toEqual([
    expect.objectContaining({
      id: 'memory-pinned',
      scopeType: 'user',
      type: 'preference',
      sourceType: 'manual',
      pinned: true,
      priority: 5,
      confidence: null,
      preview: 'Пользователь предпочитает короткие ответы с Markdown.',
    }),
  ]);
  expect(state.latest?.relevantMemory).toEqual([
    expect.objectContaining({
      id: 'memory-relevant',
      scopeType: 'project',
      type: 'fact',
      sourceType: 'message',
      pinned: false,
      priority: 0,
      confidence: 0.82,
      preview: 'Проект называется Infinity Chat.',
    }),
  ]);
});
```

- [ ] **Step 4: Add failing test for failures and redaction**

Add this test:

```ts
it('keeps debug state free of raw journal payload content and internal backend fields', () => {
  const state = buildMemoryContextDebugState({
    entries: [
      journalEntry({
        id: 'unsafe-memory',
        event: 'chat.memory_context.retrieved',
        runId: 'run-unsafe',
        details: {
          enabled: true,
          summaryId: 'summary-unsafe',
          debugVersion: 1,
        },
        payload: {
          memoryContext: {
            pinned: [
              {
                id: 'memory-missing',
                scopeType: 'project',
                type: 'fact',
                sourceType: 'message',
                content: 'DISTINCTIVE_RAW_MEMORY_CONTENT',
                localPath: 'F:\\secret\\notes.md',
                qdrantPointId: 'qdrant-secret',
                providerSettings: { apiKey: 'secret-key' },
              },
            ],
            relevant: [],
            summary: {
              id: 'summary-unsafe',
              content: 'DISTINCTIVE_RAW_SUMMARY_CONTENT',
            },
          },
        },
      }),
      journalEntry({
        id: 'file-failure',
        createdAt: '2026-05-20T08:04:00.000Z',
        level: 'warn',
        event: 'chat.file_context.failed',
        message: 'File context retrieval failed; continuing without file context.',
        runId: 'run-unsafe',
        error: {
          name: 'Error',
          message: 'qdrant timeout',
          localPath: 'F:\\secret\\notes.md',
        },
      }),
    ],
    memoryItems: [],
  });
  const serialized = JSON.stringify(state);

  expect(state.latest?.retrievalFailures).toEqual([
    { area: 'files', message: 'qdrant timeout' },
  ]);
  expect(state.latest?.pinnedMemory[0]?.preview).toBeNull();
  expect(serialized).toContain('memory-missing');
  expect(serialized).toContain('summary-unsafe');
  expect(serialized).not.toContain('DISTINCTIVE_RAW_MEMORY_CONTENT');
  expect(serialized).not.toContain('DISTINCTIVE_RAW_SUMMARY_CONTENT');
  expect(serialized).not.toContain('F:\\secret\\notes.md');
  expect(serialized).not.toContain('qdrant-secret');
  expect(serialized).not.toContain('secret-key');
});
```

- [ ] **Step 5: Add failing test for labels and preview truncation**

Add this test:

```ts
it('formats debug labels and truncates long current memory previews', () => {
  const state = buildMemoryContextDebugState({
    entries: [
      journalEntry({
        event: 'chat.memory_context.retrieved',
        runId: 'run-preview',
        details: { enabled: false, debugVersion: 1 },
        payload: {
          memoryContext: {
            pinned: [{ id: 'memory-long', scopeType: 'project', type: 'note', sourceType: 'manual' }],
            relevant: [],
            summary: null,
          },
        },
      }),
    ],
    memoryItems: [
      memoryItem({
        id: 'memory-long',
        content: `${'Длинная запись памяти '.repeat(8)}конец.`,
      }),
    ],
  });

  expect(describeMemoryDebugRunStatus(false)).toBe('Память отключена');
  expect(describeMemoryDebugFailureArea('memory')).toBe('Память');
  expect(state.latest?.pinnedMemory[0]?.preview?.endsWith('...')).toBe(true);
  expect((state.latest?.pinnedMemory[0]?.preview ?? '').length).toBeLessThanOrEqual(123);
});
```

- [ ] **Step 6: Run red**

Run:

```powershell
npm test -- tests/app/memory-review-model.test.ts
```

Expected: FAIL because the debug helpers are not implemented or exported.

## Task 2: Implement Debug Model

**Files:**
- Modify: `src/features/memory/memory-review-model.ts`
- Modify: `src/features/memory/index.ts`
- Modify: `tests/app/memory-review-model.test.ts`

- [ ] **Step 1: Add debug model types and constants**

Add this block after the existing local type aliases:

```ts
type JournalEntry = IpcResponse<'journal:list'>['entries'][number];
type JsonRecord = Readonly<Record<string, unknown>>;

export type MemoryDebugMemoryRef = {
  readonly id: string;
  readonly scopeType: MemoryScope | null;
  readonly type: MemoryType | null;
  readonly sourceType: MemorySourceType | null;
  readonly pinned: boolean | null;
  readonly priority: number | null;
  readonly confidence: number | null;
  readonly preview: string | null;
};

export type MemoryDebugFailure = {
  readonly area: 'memory' | 'files';
  readonly message: string;
};

export type MemoryContextDebugRun = {
  readonly runId: string;
  readonly createdAt: string;
  readonly memoryEnabled: boolean | null;
  readonly pinnedMemory: readonly MemoryDebugMemoryRef[];
  readonly relevantMemory: readonly MemoryDebugMemoryRef[];
  readonly activeSummaryId: string | null;
  readonly fileContextCount: number | null;
  readonly retrievalFailures: readonly MemoryDebugFailure[];
};

export type MemoryContextDebugState = {
  readonly latest: MemoryContextDebugRun | null;
};

const memoryContextDebugEvents = new Set([
  'chat.memory_context.retrieved',
  'chat.memory_context.failed',
  'chat.file_context.retrieved',
  'chat.file_context.failed',
]);
const memoryPreviewMaxLength = 120;
```

- [ ] **Step 2: Add public debug helpers**

Add these exported functions after `formatConfidence()`:

```ts
export function buildMemoryContextDebugState(input: {
  readonly entries: readonly JournalEntry[];
  readonly memoryItems: readonly MemoryItem[];
}): MemoryContextDebugState {
  const previewsById = new Map(
    input.memoryItems.map((item) => [item.id, toMemoryDebugPreview(item.content)]),
  );
  const runs = new Map<string, MutableMemoryContextDebugRun>();

  for (const entry of input.entries) {
    if (!entry.runId || !memoryContextDebugEvents.has(entry.event)) {
      continue;
    }

    const run = getOrCreateMutableDebugRun(runs, entry);

    if (entry.createdAt.localeCompare(run.createdAt) > 0) {
      run.createdAt = entry.createdAt;
    }

    if (entry.event === 'chat.memory_context.retrieved') {
      applyMemoryContextDebugEntry(run, entry, previewsById);
      continue;
    }

    if (entry.event === 'chat.file_context.retrieved') {
      run.fileContextCount = readNumber(readRecord(entry.details), 'chunkCount');
      continue;
    }

    if (entry.event === 'chat.memory_context.failed') {
      run.retrievalFailures.push({ area: 'memory', message: readFailureMessage(entry) });
      continue;
    }

    if (entry.event === 'chat.file_context.failed') {
      run.retrievalFailures.push({ area: 'files', message: readFailureMessage(entry) });
    }
  }

  const latest = [...runs.values()].sort((left, right) =>
    right.createdAt.localeCompare(left.createdAt),
  )[0];

  return {
    latest:
      latest === undefined
        ? null
        : {
            runId: latest.runId,
            createdAt: latest.createdAt,
            memoryEnabled: latest.memoryEnabled,
            pinnedMemory: latest.pinnedMemory,
            relevantMemory: latest.relevantMemory,
            activeSummaryId: latest.activeSummaryId,
            fileContextCount: latest.fileContextCount,
            retrievalFailures: latest.retrievalFailures,
          },
  };
}

export function describeMemoryDebugRunStatus(enabled: boolean | null): string {
  if (enabled === true) {
    return 'Память включена';
  }

  if (enabled === false) {
    return 'Память отключена';
  }

  return 'Статус памяти неизвестен';
}

export function describeMemoryDebugFailureArea(area: MemoryDebugFailure['area']): string {
  return area === 'memory' ? 'Память' : 'Файлы';
}
```

- [ ] **Step 3: Add private parsing helpers**

Add these helpers near the bottom of `memory-review-model.ts`, before `normalizeSearch()`:

```ts
type MutableMemoryContextDebugRun = {
  runId: string;
  createdAt: string;
  memoryEnabled: boolean | null;
  pinnedMemory: MemoryDebugMemoryRef[];
  relevantMemory: MemoryDebugMemoryRef[];
  activeSummaryId: string | null;
  fileContextCount: number | null;
  retrievalFailures: MemoryDebugFailure[];
};

function getOrCreateMutableDebugRun(
  runs: Map<string, MutableMemoryContextDebugRun>,
  entry: JournalEntry,
): MutableMemoryContextDebugRun {
  const existing = runs.get(entry.runId ?? '');

  if (existing !== undefined) {
    return existing;
  }

  const created: MutableMemoryContextDebugRun = {
    runId: entry.runId ?? '',
    createdAt: entry.createdAt,
    memoryEnabled: null,
    pinnedMemory: [],
    relevantMemory: [],
    activeSummaryId: null,
    fileContextCount: null,
    retrievalFailures: [],
  };

  runs.set(created.runId, created);

  return created;
}

function applyMemoryContextDebugEntry(
  run: MutableMemoryContextDebugRun,
  entry: JournalEntry,
  previewsById: ReadonlyMap<string, string>,
): void {
  const details = readRecord(entry.details);
  const payload = readRecord(entry.payload);
  const memoryContext = readRecord(payload?.memoryContext);
  const summary = readRecord(memoryContext?.summary);

  run.memoryEnabled = readBoolean(details, 'enabled');
  run.activeSummaryId =
    readString(summary, 'id') ?? readString(details, 'summaryId') ?? run.activeSummaryId;
  run.pinnedMemory = readMemoryRefArray(memoryContext?.pinned, previewsById);
  run.relevantMemory = readMemoryRefArray(memoryContext?.relevant, previewsById);
}

function readMemoryRefArray(
  value: unknown,
  previewsById: ReadonlyMap<string, string>,
): MemoryDebugMemoryRef[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((entry) => {
    const ref = readRecord(entry);
    const id = readString(ref, 'id');

    if (id === null) {
      return [];
    }

    return [
      {
        id,
        scopeType: readMemoryScope(ref, 'scopeType'),
        type: readMemoryType(ref, 'type'),
        sourceType: readMemorySourceType(ref, 'sourceType'),
        pinned: readBoolean(ref, 'pinned'),
        priority: readNumber(ref, 'priority'),
        confidence: readNumber(ref, 'confidence'),
        preview: previewsById.get(id) ?? null,
      },
    ];
  });
}

function readFailureMessage(entry: JournalEntry): string {
  const error = readRecord(entry.error);
  const message = readString(error, 'message') ?? entry.message;

  return toMemoryDebugPreview(message);
}

function toMemoryDebugPreview(value: string): string {
  const normalized = value.replace(/\s+/gu, ' ').trim();

  if (normalized.length <= memoryPreviewMaxLength) {
    return normalized;
  }

  return `${normalized.slice(0, memoryPreviewMaxLength)}...`;
}

function readRecord(value: unknown): JsonRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function readString(record: JsonRecord | null, key: string): string | null {
  const value = record?.[key];

  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function readNumber(record: JsonRecord | null, key: string): number | null {
  const value = record?.[key];

  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readBoolean(record: JsonRecord | null, key: string): boolean | null {
  const value = record?.[key];

  return typeof value === 'boolean' ? value : null;
}

function readMemoryScope(record: JsonRecord | null, key: string): MemoryScope | null {
  const value = readString(record, key);

  return value === 'user' || value === 'project' || value === 'session' || value === 'file'
    ? value
    : null;
}

function readMemoryType(record: JsonRecord | null, key: string): MemoryType | null {
  const value = readString(record, key);

  return value === 'fact' ||
    value === 'preference' ||
    value === 'rule' ||
    value === 'note' ||
    value === 'project-state' ||
    value === 'session-state'
    ? value
    : null;
}

function readMemorySourceType(record: JsonRecord | null, key: string): MemorySourceType | null {
  const value = readString(record, key);

  return value === 'manual' || value === 'message' || value === 'file' || value === 'summary'
    ? value
    : null;
}
```

- [ ] **Step 4: Export the new helpers**

Update `src/features/memory/index.ts`:

```ts
export {
  buildMemoryContextDebugState,
  buildMemorySourceLabel,
  describeCandidateStatus,
  describeMemoryCombination,
  describeMemoryDebugFailureArea,
  describeMemoryDebugRunStatus,
  describeMemoryEventType,
  describeMemoryScope,
  describeMemoryScopeDetails,
  describeMemoryType,
  describePriority,
  filterMemoryCandidatesForReview,
  filterMemoryItemsForReview,
  formatConfidence,
  getMemoryTypesForScope,
  sortMemoryItems,
  sortMemoryItemsForReview,
} from './memory-review-model';
export type {
  MemoryContextDebugRun,
  MemoryContextDebugState,
  MemoryDebugFailure,
  MemoryDebugMemoryRef,
} from './memory-review-model';
```

- [ ] **Step 5: Run green**

Run:

```powershell
npm test -- tests/app/memory-review-model.test.ts
```

Expected: PASS.

## Task 3: Drawer Debug UX Tests

**Files:**
- Modify: `tests/app/memory-review-overlay.test.tsx`

- [ ] **Step 1: Add journal entry type and helper**

Add these near the existing type aliases and helpers:

```ts
type JournalEntry = IpcResponse<'journal:list'>['entries'][number];

function journalEntry(overrides: Partial<JournalEntry> = {}): JournalEntry {
  return {
    id: 'journal-1',
    createdAt: '2026-05-20T08:04:00.000Z',
    level: 'debug',
    source: 'qdrant',
    area: 'chat',
    event: 'chat.memory_context.retrieved',
    message: 'Retrieved memory context for chat request.',
    projectId: 'project-1',
    sessionId: 'session-1',
    fileId: null,
    jobId: null,
    providerId: null,
    runId: 'run-debug-1',
    correlationId: null,
    durationMs: null,
    details: {},
    payload: null,
    error: null,
    ...overrides,
  };
}
```

- [ ] **Step 2: Extend `installInfinityMock()` with journal data**

Change its signature:

```ts
function installInfinityMock({
  candidates = [candidate()],
  configuration = projectConfiguration(),
  events = [memoryEvent()],
  jobs = [],
  journalEntries = [],
  memory = [memoryItem()],
}: {
  readonly candidates?: readonly MemoryCandidate[];
  readonly configuration?: ProjectConfiguration;
  readonly events?: readonly MemoryEvent[];
  readonly jobs?: readonly BackgroundJob[];
  readonly journalEntries?: readonly JournalEntry[];
  readonly memory?: readonly MemoryItem[];
} = {}): void {
```

Add the journal bridge into the mocked `window.infinity` value:

```ts
journal: {
  list: vi.fn(async () => ({ entries: [...journalEntries], nextCursor: null })),
  clear: vi.fn(async () => ({ deletedCount: 0 })),
},
```

- [ ] **Step 3: Add failing test for tab rendering and lazy journal query**

Add this test:

```ts
it('adds a read-only context debug tab and loads journal data lazily', async () => {
  installInfinityMock({
    journalEntries: [
      journalEntry({
        runId: 'run-debug-2',
        details: { enabled: true, summaryId: null, debugVersion: 1 },
        payload: {
          memoryContext: {
            pinned: [],
            relevant: [],
            summary: null,
          },
        },
      }),
    ],
  });
  renderDrawer();

  expect(await screen.findByRole('tab', { name: 'Контекст' })).toBeInTheDocument();
  expect(window.infinity.journal.list).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('tab', { name: 'Контекст' }));

  expect(await screen.findByText('run-debug-2')).toBeInTheDocument();
  expect(window.infinity.journal.list).toHaveBeenCalledWith({
    projectId: 'project-1',
    sessionId: 'session-1',
    areas: ['chat'],
    limit: 30,
  });
});
```

- [ ] **Step 4: Add failing test for visible debug contents**

Add this test:

```ts
it('shows last run memory ids, summary id, file count, and retrieval failures', async () => {
  installInfinityMock({
    memory: [
      memoryItem({
        id: 'memory-pinned',
        content: 'Пользователь любит краткость и Markdown.',
        scopeType: 'user',
        type: 'preference',
        pinned: true,
      }),
      memoryItem({
        id: 'memory-relevant',
        content: 'Проект называется Infinity Chat.',
        sourceType: 'message',
      }),
    ],
    journalEntries: [
      journalEntry({
        id: 'memory-context',
        createdAt: '2026-05-20T08:04:00.000Z',
        runId: 'run-debug-visible',
        details: {
          enabled: true,
          pinnedCount: 1,
          relevantCount: 1,
          summaryId: 'summary-1',
          debugVersion: 1,
        },
        payload: {
          memoryContext: {
            pinned: [
              {
                id: 'memory-pinned',
                scopeType: 'user',
                type: 'preference',
                sourceType: 'manual',
                pinned: true,
                priority: 5,
                confidence: null,
              },
            ],
            relevant: [
              {
                id: 'memory-relevant',
                scopeType: 'project',
                type: 'fact',
                sourceType: 'message',
                pinned: false,
                priority: 0,
                confidence: 0.82,
              },
            ],
            summary: {
              id: 'summary-1',
              kind: 'session',
              status: 'active',
            },
          },
        },
      }),
      journalEntry({
        id: 'file-context',
        createdAt: '2026-05-20T08:05:00.000Z',
        event: 'chat.file_context.retrieved',
        runId: 'run-debug-visible',
        details: { chunkCount: 2 },
      }),
      journalEntry({
        id: 'memory-failure',
        createdAt: '2026-05-20T08:06:00.000Z',
        level: 'warn',
        event: 'chat.memory_context.failed',
        message: 'Memory context retrieval failed; continuing without memory context.',
        runId: 'run-debug-visible',
        error: { name: 'Error', message: 'memory qdrant down' },
      }),
    ],
  });
  renderDrawer();

  fireEvent.click(await screen.findByRole('tab', { name: 'Контекст' }));

  expect(await screen.findByText('run-debug-visible')).toBeInTheDocument();
  expect(screen.getByText('Память включена')).toBeInTheDocument();
  expect(screen.getByText('memory-pinned')).toBeInTheDocument();
  expect(screen.getByText('Пользователь любит краткость и Markdown.')).toBeInTheDocument();
  expect(screen.getByText('memory-relevant')).toBeInTheDocument();
  expect(screen.getByText('Проект называется Infinity Chat.')).toBeInTheDocument();
  expect(screen.getByText('summary-1')).toBeInTheDocument();
  expect(screen.getByText('2 фрагм.')).toBeInTheDocument();
  expect(screen.getByText('memory qdrant down')).toBeInTheDocument();
});
```

- [ ] **Step 5: Add failing test for redaction**

Add this test:

```ts
it('does not render raw journal payload content or internal backend fields in context debug view', async () => {
  installInfinityMock({
    memory: [],
    journalEntries: [
      journalEntry({
        runId: 'run-redacted',
        details: {
          enabled: true,
          summaryId: 'summary-redacted',
          debugVersion: 1,
          providerSettings: { apiKey: 'secret-key' },
        },
        payload: {
          memoryContext: {
            pinned: [
              {
                id: 'memory-secret',
                scopeType: 'project',
                type: 'fact',
                sourceType: 'message',
                content: 'DISTINCTIVE_RAW_MEMORY_CONTENT',
                localPath: localPathSentinel,
                qdrantPointId: 'qdrant-secret',
              },
            ],
            relevant: [],
            summary: {
              id: 'summary-redacted',
              content: 'DISTINCTIVE_RAW_SUMMARY_CONTENT',
            },
          },
        },
      }),
      journalEntry({
        id: 'file-context',
        event: 'chat.file_context.retrieved',
        runId: 'run-redacted',
        details: {
          chunkCount: 1,
          files: [
            {
              fileId: 'file-1',
              originalName: 'notes.md',
              localPath: localPathSentinel,
              storageKey: 'storage-secret',
              sha256: 'hash-secret',
            },
          ],
        },
        payload: [
          {
            content: 'DISTINCTIVE_RAW_FILE_CHUNK_CONTENT',
            localPath: localPathSentinel,
          },
        ],
      }),
    ],
  });
  renderDrawer();

  fireEvent.click(await screen.findByRole('tab', { name: 'Контекст' }));

  expect(await screen.findByText('memory-secret')).toBeInTheDocument();
  expect(screen.getByText('Текущий текст записи недоступен')).toBeInTheDocument();
  expect(screen.queryByText('DISTINCTIVE_RAW_MEMORY_CONTENT')).not.toBeInTheDocument();
  expect(screen.queryByText('DISTINCTIVE_RAW_SUMMARY_CONTENT')).not.toBeInTheDocument();
  expect(screen.queryByText('DISTINCTIVE_RAW_FILE_CHUNK_CONTENT')).not.toBeInTheDocument();
  expect(screen.queryByText(localPathSentinel)).not.toBeInTheDocument();
  expect(screen.queryByText('qdrant-secret')).not.toBeInTheDocument();
  expect(screen.queryByText('storage-secret')).not.toBeInTheDocument();
  expect(screen.queryByText('hash-secret')).not.toBeInTheDocument();
  expect(screen.queryByText('secret-key')).not.toBeInTheDocument();
});
```

- [ ] **Step 6: Add failing test for empty state**

Add this test:

```ts
it('shows an empty context debug state when no allowed journal entries exist', async () => {
  installInfinityMock({
    journalEntries: [
      journalEntry({
        event: 'provider.chat.request',
        runId: 'run-provider-only',
        payload: { settings: { apiKey: 'secret-key' } },
      }),
    ],
  });
  renderDrawer();

  fireEvent.click(await screen.findByRole('tab', { name: 'Контекст' }));

  expect(
    await screen.findByText('Контекст последнего запроса пока не найден'),
  ).toBeInTheDocument();
  expect(screen.queryByText('run-provider-only')).not.toBeInTheDocument();
  expect(screen.queryByText('secret-key')).not.toBeInTheDocument();
});
```

- [ ] **Step 7: Run red**

Run:

```powershell
npm test -- tests/app/memory-review-overlay.test.tsx
```

Expected: FAIL because the drawer does not have the context tab and the window mock does not yet expose `journal`.

## Task 4: Add Drawer Query And Context Tab

**Files:**
- Modify: `src/features/memory/memory-query-keys.ts`
- Modify: `src/features/memory/MemoryReviewDrawer.tsx`
- Modify: `tests/app/memory-review-overlay.test.tsx`

- [ ] **Step 1: Add query key**

Update `memoryQueryKeys`:

```ts
export const memoryQueryKeys = {
  projectMemory: (projectId: string, sessionId: string | null) =>
    ['memory', 'project', projectId, sessionId] as const,
  projectConfiguration: (projectId: string) =>
    ['memory', 'project-configuration', projectId] as const,
  candidates: (projectId: string, sessionId: string | null) =>
    ['memory', 'candidates', projectId, sessionId] as const,
  events: (projectId: string, sessionId: string | null) =>
    ['memory', 'events', projectId, sessionId] as const,
  contextDebug: (projectId: string, sessionId: string | null) =>
    ['memory', 'context-debug', projectId, sessionId] as const,
  activeJobs: () => ['jobs', 'active'] as const,
};
```

- [ ] **Step 2: Update imports and active tab type**

In `MemoryReviewDrawer.tsx`, add `Bug` to the lucide import only if the panel needs an icon. Add model imports:

```ts
import {
  buildMemoryContextDebugState,
  buildMemorySourceLabel,
  describeCandidateStatus,
  describeMemoryCombination,
  describeMemoryDebugFailureArea,
  describeMemoryDebugRunStatus,
  describeMemoryEventType,
  describeMemoryScope,
  describeMemoryScopeDetails,
  describeMemoryType,
  filterMemoryCandidatesForReview,
  filterMemoryItemsForReview,
  formatConfidence,
  getMemoryTypesForScope,
  sortMemoryItemsForReview,
  type MemoryContextDebugState,
  type MemoryDebugMemoryRef,
} from './memory-review-model';
```

Change:

```ts
type ActiveTab = 'items' | 'candidates' | 'events' | 'context';
```

- [ ] **Step 3: Add the journal query**

Add this query after `eventsQuery`:

```ts
const contextDebugQuery = useQuery({
  queryKey: memoryQueryKeys.contextDebug(projectId, sessionId),
  queryFn: () =>
    window.infinity.journal.list({
      projectId,
      ...(sessionId === null ? {} : { sessionId }),
      areas: ['chat'],
      limit: 30,
    }),
  enabled: activeTab === 'context',
  refetchInterval: activeTab === 'context' ? 3000 : false,
});
```

Add derived state:

```ts
const contextDebugState = useMemo(
  () =>
    buildMemoryContextDebugState({
      entries: contextDebugQuery.data?.entries ?? [],
      memoryItems: projectMemoryQuery.data ?? [],
    }),
  [contextDebugQuery.data, projectMemoryQuery.data],
);
```

Update load error aggregation:

```ts
const hasLoadError =
  projectMemoryQuery.isError ||
  candidatesQuery.isError ||
  eventsQuery.isError ||
  (activeTab === 'context' && contextDebugQuery.isError);
```

- [ ] **Step 4: Add the tab segment**

Update `segments`:

```ts
segments={[
  { id: 'items', label: t('memory.tabs.items') },
  { id: 'candidates', label: t('memory.tabs.candidates') },
  { id: 'events', label: t('memory.tabs.events') },
  { id: 'context', label: t('memory.tabs.context') },
]}
```

- [ ] **Step 5: Render the context panel**

Add this render branch after the events branch:

```tsx
{activeTab === 'context' ? (
  <MemoryContextDebugPanel
    isLoading={contextDebugQuery.isLoading}
    state={contextDebugState}
  />
) : null}
```

- [ ] **Step 6: Add the panel component**

Add this component below `EventList()`:

```tsx
function MemoryContextDebugPanel({
  isLoading,
  state,
}: {
  readonly isLoading: boolean;
  readonly state: MemoryContextDebugState;
}): JSX.Element {
  const { t } = useTranslation();
  const latest = state.latest;

  if (isLoading) {
    return (
      <div className={styles.debugPanel}>
        <p className={styles.quietState}>{t('memory.debug.loading')}</p>
      </div>
    );
  }

  if (latest === null) {
    return (
      <div className={styles.debugPanel}>
        <p className={styles.quietState}>{t('memory.debug.empty')}</p>
      </div>
    );
  }

  return (
    <div className={styles.debugPanel}>
      <section className={styles.debugSection} aria-label={t('memory.debug.lastRun')}>
        <div className={styles.debugHeader}>
          <span>{t('memory.debug.lastRun')}</span>
          <time dateTime={latest.createdAt}>{formatDateTime(latest.createdAt)}</time>
        </div>
        <code className={styles.debugCode}>{latest.runId}</code>
        <span className={styles.detail}>{describeMemoryDebugRunStatus(latest.memoryEnabled)}</span>
      </section>

      <section className={styles.debugSection} aria-label={t('memory.debug.summary')}>
        <div className={styles.debugHeader}>
          <span>{t('memory.debug.summary')}</span>
        </div>
        <code className={styles.debugCode}>
          {latest.activeSummaryId ?? t('memory.debug.none')}
        </code>
      </section>

      <section className={styles.debugSection} aria-label={t('memory.debug.files')}>
        <div className={styles.debugHeader}>
          <span>{t('memory.debug.files')}</span>
        </div>
        <strong className={styles.debugMetric}>
          {latest.fileContextCount === null
            ? t('memory.debug.unknown')
            : t('memory.debug.fileChunks', { count: latest.fileContextCount })}
        </strong>
      </section>

      <DebugMemoryRefList
        emptyLabel={t('memory.debug.noItems')}
        items={latest.pinnedMemory}
        title={t('memory.debug.pinned')}
      />
      <DebugMemoryRefList
        emptyLabel={t('memory.debug.noItems')}
        items={latest.relevantMemory}
        title={t('memory.debug.relevant')}
      />

      <section className={styles.debugSection} aria-label={t('memory.debug.failures')}>
        <div className={styles.debugHeader}>
          <span>{t('memory.debug.failures')}</span>
        </div>
        {latest.retrievalFailures.length === 0 ? (
          <p className={styles.detail}>{t('memory.debug.noFailures')}</p>
        ) : (
          <ol className={styles.debugList}>
            {latest.retrievalFailures.map((failure, index) => (
              <li className={styles.debugFailure} key={`${failure.area}-${index}`}>
                <span>{describeMemoryDebugFailureArea(failure.area)}</span>
                <p>{failure.message}</p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
```

- [ ] **Step 7: Add memory ref list component**

Add this component below `MemoryContextDebugPanel()`:

```tsx
function DebugMemoryRefList({
  emptyLabel,
  items,
  title,
}: {
  readonly emptyLabel: string;
  readonly items: readonly MemoryDebugMemoryRef[];
  readonly title: string;
}): JSX.Element {
  const { t } = useTranslation();

  return (
    <section className={styles.debugSection} aria-label={title}>
      <div className={styles.debugHeader}>
        <span>{title}</span>
        <span>{items.length}</span>
      </div>
      {items.length === 0 ? (
        <p className={styles.detail}>{emptyLabel}</p>
      ) : (
        <ol className={styles.debugList}>
          {items.map((item) => (
            <li className={styles.debugMemoryRef} key={item.id}>
              <code className={styles.debugCode}>{item.id}</code>
              <span className={styles.detail}>
                {[item.scopeType === null ? null : describeMemoryScope(item.scopeType),
                  item.type === null ? null : describeMemoryType(item.type),
                  item.sourceType === null ? null : buildMemorySourceLabel({ sourceType: item.sourceType }),
                  item.priority === null ? null : t('memory.priority', { value: item.priority }),
                  item.confidence === null ? null : t('memory.confidence', { value: formatConfidence(item.confidence) }),
                ]
                  .filter((value): value is string => value !== null)
                  .join(' / ')}
              </span>
              <p className={styles.debugPreview}>
                {item.preview ?? t('memory.debug.previewUnavailable')}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
```

If the formatter line is too dense after implementation, split the metadata array into a local `const metadata = [...]` inside the map callback before returning JSX.

- [ ] **Step 8: Run component tests**

Run:

```powershell
npm test -- tests/app/memory-review-overlay.test.tsx
```

Expected: FAIL only on missing translations or missing CSS classes before Tasks 5 and 6 are done. If TypeScript fails on the inline metadata array, refactor that map callback as described in Step 7.

## Task 5: Debug Panel Styling

**Files:**
- Modify: `src/features/memory/MemoryReviewOverlay.module.css`
- Modify: `tests/app/memory-review-overlay.test.tsx`

- [ ] **Step 1: Add CSS assertions**

Add this test near the existing layout CSS tests:

```ts
it('keeps context debug content in a bounded drawer panel', () => {
  const debugPanelRule =
    memoryReviewCss.match(/\.debugPanel\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
  const debugListRule =
    memoryReviewCss.match(/\.debugList\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
  const debugCodeRule =
    memoryReviewCss.match(/\.debugCode\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
  const debugPreviewRule =
    memoryReviewCss.match(/\.debugPreview\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';

  expect(debugPanelRule).toMatch(/(?:^|\n)\s*min-height:\s*0;/);
  expect(debugPanelRule).toMatch(/(?:^|\n)\s*overflow-y:\s*auto;/);
  expect(debugListRule).toMatch(/(?:^|\n)\s*min-width:\s*0;/);
  expect(debugCodeRule).toMatch(/(?:^|\n)\s*overflow-wrap:\s*anywhere;/);
  expect(debugPreviewRule).toMatch(/(?:^|\n)\s*overflow-wrap:\s*anywhere;/);
});
```

- [ ] **Step 2: Run red**

Run:

```powershell
npm test -- tests/app/memory-review-overlay.test.tsx
```

Expected: FAIL because the CSS classes do not exist.

- [ ] **Step 3: Add CSS classes**

Append these rules before `@keyframes spin`:

```css
.debugPanel {
  display: grid;
  align-content: start;
  min-height: 0;
  overflow-y: auto;
  gap: 10px;
  padding-right: 2px;
}

.debugSection {
  display: grid;
  min-width: 0;
  gap: 8px;
  border-top: 1px solid color-mix(in srgb, var(--color-border) 72%, transparent);
  padding-top: 10px;
}

.debugSection:first-child {
  border-top: 0;
  padding-top: 0;
}

.debugHeader {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-width: 0;
  gap: 10px;
  color: var(--color-text-muted);
  font-size: 12px;
  line-height: 1.35;
}

.debugHeader span:first-child {
  color: var(--color-text);
  font-weight: 650;
}

.debugCode {
  min-width: 0;
  overflow-wrap: anywhere;
  border-radius: var(--radius-sm);
  padding: 4px 6px;
  background: var(--color-surface-muted);
  color: var(--color-text);
  font-size: 12px;
  line-height: 1.35;
}

.debugMetric {
  color: var(--color-text);
  font-size: 18px;
  line-height: 1.25;
}

.debugList {
  display: grid;
  min-width: 0;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.debugMemoryRef,
.debugFailure {
  display: grid;
  min-width: 0;
  gap: 5px;
  border-radius: var(--radius-sm);
  padding: 9px;
  background: color-mix(in srgb, var(--color-surface-muted) 72%, transparent);
}

.debugFailure span {
  color: var(--color-warning);
  font-size: 12px;
  font-weight: 650;
}

.debugFailure p,
.debugPreview {
  margin: 0;
  overflow-wrap: anywhere;
  color: var(--color-text);
  font-size: 13px;
  line-height: 1.45;
}
```

- [ ] **Step 4: Run green**

Run:

```powershell
npm test -- tests/app/memory-review-overlay.test.tsx
```

Expected: PASS after translations are added in Task 6.

## Task 6: Russian Labels

**Files:**
- Modify: `src/shared/i18n/resources.ts`
- Modify: `tests/app/memory-review-overlay.test.tsx`

- [ ] **Step 1: Add tab label**

Update `memory.tabs`:

```ts
tabs: {
  items: 'Записи',
  candidates: 'Кандидаты',
  events: 'События',
  context: 'Контекст',
},
```

- [ ] **Step 2: Add debug labels**

Add this object under `memory` after `priority`:

```ts
debug: {
  loading: 'Загружаем контекст...',
  empty: 'Контекст последнего запроса пока не найден',
  lastRun: 'Последний run',
  summary: 'Активное summary',
  files: 'Файловый контекст',
  pinned: 'Закрепленная память',
  relevant: 'Релевантная память',
  failures: 'Ошибки извлечения',
  noItems: 'Нет записей',
  noFailures: 'Ошибок нет',
  none: 'Нет',
  unknown: 'Нет данных',
  fileChunks: '{{count}} фрагм.',
  previewUnavailable: 'Текущий текст записи недоступен',
},
```

- [ ] **Step 3: Run drawer tests**

Run:

```powershell
npm test -- tests/app/memory-review-overlay.test.tsx tests/app/memory-review-model.test.ts
```

Expected: PASS.

## Task 7: IPC Boundary Regression Check

**Files:**
- Inspect only: `src/shared/ipc/contracts.ts`
- Inspect only: `src/preload/index.ts`
- Inspect only: `src/main/ipc/register-ipc-handlers.ts`
- Inspect only: `tests/shared/ipc-contracts.test.ts`
- Inspect only: `tests/preload/domain-api.test.ts`
- Inspect only: `tests/main/ipc/register-ipc-handlers.test.ts`

- [ ] **Step 1: Confirm no new IPC channel was added**

Run:

```powershell
git diff -- src/shared/ipc/contracts.ts src/preload/index.ts src/main/ipc/register-ipc-handlers.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: no diff for these files.

- [ ] **Step 2: Run existing IPC contract and bridge tests**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: PASS. This proves the Stage 1 UX reused existing typed IPC safely.

## Task 8: Targeted Verification

**Files:**
- Modify: `00plans/v1-1-stage-1-memory-context-debug-ux-plan.md` only if execution reveals a missing acceptance rule.

- [ ] **Step 1: Run targeted Stage 1 tests**

Run:

```powershell
npm test -- tests/app/memory-review-model.test.ts tests/app/memory-review-overlay.test.tsx tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: PASS.

- [ ] **Step 2: Run project-required verification**

Run:

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
git diff --check
```

Expected: all commands exit with code 0 and `git diff --check` prints nothing.

- [ ] **Step 3: Inspect final diff**

Run:

```powershell
git diff -- src/features/memory/memory-review-model.ts src/features/memory/index.ts src/features/memory/memory-query-keys.ts src/features/memory/MemoryReviewDrawer.tsx src/features/memory/MemoryReviewOverlay.module.css src/shared/i18n/resources.ts tests/app/memory-review-model.test.ts tests/app/memory-review-overlay.test.tsx
```

Expected: diff is limited to the memory drawer context debug tab, safe debug model projection, labels, styles, and tests.

## Acceptance Checklist

- [ ] The memory drawer has a `Контекст` tab.
- [ ] The tab reads from `journal:list` only when opened.
- [ ] The journal query is scoped by `projectId`, current `sessionId` when present, `areas: ['chat']`, and `limit: 30`.
- [ ] The UI displays the latest run id.
- [ ] The UI displays pinned memory ids.
- [ ] The UI displays relevant memory ids.
- [ ] The UI displays active summary id when present.
- [ ] The UI displays file context count when a file context retrieval journal entry exists.
- [ ] The UI displays memory and file retrieval failures when they exist.
- [ ] Short previews come from current `memory:listProjectMemory` rows, not from journal payload content.
- [ ] Missing current memory rows show `Текущий текст записи недоступен`.
- [ ] No provider settings, tokens, local paths, storage keys, hashes, Qdrant ids, raw memory content from journal payloads, summary content, or file chunk content is rendered.
- [ ] No canonical state is added to Zustand.
- [ ] No new IPC channel is added.
- [ ] The drawer remains a right-side `role="complementary"` surface.
- [ ] Existing records, candidates, events, create/edit/delete/pin, approve/reject, extraction, and Escape behavior keep passing tests.

## Not In This Stage

- New backend memory debug service.
- Full journal browser redesign.
- Raw provider request payload rendering.
- Raw memory context system message rendering.
- Qdrant vector ids, token budgets, or model provider settings in UI.
- Automatic summary refresh.
- Automatic candidate extraction.
- Candidate editing improvements.
- File memory creation from ingestion.
- End-to-end Playwright Electron smoke.

## Self-Review Notes

- Spec coverage: this plan covers every Stage 1 rough-plan item: read-only context view, last run id, pinned memory ids, relevant memory ids, active summary id, file context count, retrieval failures, safe previews, backend/journal source data, and no Zustand canonical state.
- Placeholder scan: all tasks name exact files, test snippets, implementation snippets, commands, and expected outcomes.
- Type consistency: renderer debug types use existing IPC response types; `MemoryScope`, `MemoryType`, and `MemorySourceType` match current DTO schemas; no new shared IPC type is introduced.
- Risk: the debug tab depends on Stage 0 journal entries. If a user opens the drawer before any chat request, the empty state is expected behavior.
