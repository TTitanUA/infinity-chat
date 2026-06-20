import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { MemoryReviewDrawer } from '@features/memory';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

type MemoryItem = IpcResponse<'memory:listProjectMemory'>[number];
type MemoryCandidate = IpcResponse<'memory:listCandidates'>[number];
type MemoryEvent = IpcResponse<'memory:listEvents'>[number];
type BackgroundJob = IpcResponse<'jobs:listActive'>[number];
type ProjectConfiguration = IpcResponse<'projects:getConfiguration'>;
type JournalEntry = IpcResponse<'journal:list'>['entries'][number];

const memoryReviewCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/memory/MemoryReviewOverlay.module.css'),
  'utf8',
);

const localPathSentinel = 'C:\\Users\\xttit\\vault\\secret.txt';

function createDeferred<T>(): {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
} {
  let resolveDeferred: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    resolveDeferred = resolve;
  });

  return { promise, resolve: resolveDeferred };
}

function memoryItem(overrides: Partial<MemoryItem> = {}): MemoryItem {
  return {
    id: 'memory-1',
    scopeType: 'project',
    projectId: 'project-1',
    sessionId: null,
    type: 'fact',
    status: 'active',
    priority: 0,
    content: 'Пользователь предпочитает краткие ответы.',
    sourceType: 'message',
    sourceMessageId: 'message-internal-id',
    sourceFileId: null,
    pinned: false,
    confidence: 0.8,
    metadata: { localPath: localPathSentinel, qdrantPointId: 'qdrant-internal-id' },
    createdAt: '2026-05-20T08:00:00.000Z',
    updatedAt: '2026-05-20T08:00:00.000Z',
    ...overrides,
  };
}

function candidate(overrides: Partial<MemoryCandidate> = {}): MemoryCandidate {
  return {
    id: 'candidate-1',
    scopeType: 'project',
    projectId: 'project-1',
    sessionId: 'session-1',
    type: 'preference',
    content: 'Любит структурированные списки.',
    confidence: 0.7,
    sourceType: 'summary',
    sourceMessageId: null,
    sourceFileId: null,
    status: 'pending',
    metadata: { provider: 'internal-model' },
    createdAt: '2026-05-20T08:01:00.000Z',
    updatedAt: '2026-05-20T08:01:00.000Z',
    ...overrides,
  };
}

function memoryEvent(overrides: Partial<MemoryEvent> = {}): MemoryEvent {
  return {
    id: 'event-1',
    memoryItemId: 'memory-1',
    projectId: 'project-1',
    sessionId: 'session-1',
    eventType: 'memory.created',
    payload: { qdrantPointId: 'event-internal-id' },
    createdAt: '2026-05-20T08:02:00.000Z',
    ...overrides,
  };
}

function activeJob(overrides: Partial<BackgroundJob> = {}): BackgroundJob {
  return {
    id: 'job-1',
    type: 'memory.extract',
    status: 'running',
    scopeType: 'session',
    projectId: 'project-1',
    sessionId: 'session-1',
    fileId: null,
    progress: 0.25,
    userStatus: 'Ищем кандидаты памяти...',
    details: {},
    error: null,
    createdAt: '2026-05-20T08:03:00.000Z',
    updatedAt: '2026-05-20T08:03:00.000Z',
    startedAt: '2026-05-20T08:03:00.000Z',
    finishedAt: null,
    ...overrides,
  };
}

function journalEntry(overrides: Partial<JournalEntry> = {}): JournalEntry {
  return {
    id: 'journal-1',
    createdAt: '2026-05-20T08:00:00.000Z',
    level: 'debug',
    source: 'main',
    area: 'chat',
    event: 'chat.memory_context.retrieved',
    message: 'Memory context retrieved.',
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

function projectConfiguration(overrides: Partial<ProjectConfiguration> = {}): ProjectConfiguration {
  return {
    chatModelId: 'chat-model-1',
    embeddingModelId: null,
    memory: {
      enabled: true,
      scopes: ['user', 'project', 'session', 'file'],
      selectedMemoryIds: [],
      types: ['fact', 'preference', 'rule', 'note', 'project-state', 'session-state'],
    },
    projectId: 'project-1',
    prompts: {
      systemPrompt: '',
    },
    providerId: 'provider-1',
    rerankerModelId: null,
    ...overrides,
  };
}

function installInfinityMock({
  candidates = [candidate()],
  configuration = projectConfiguration(),
  events = [memoryEvent()],
  journalEntries = [],
  jobs = [],
  memory = [memoryItem()],
}: {
  readonly candidates?: readonly MemoryCandidate[];
  readonly configuration?: ProjectConfiguration;
  readonly events?: readonly MemoryEvent[];
  readonly journalEntries?: readonly JournalEntry[];
  readonly jobs?: readonly BackgroundJob[];
  readonly memory?: readonly MemoryItem[];
} = {}): void {
  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      memory: {
        listProjectMemory: vi.fn(async () => [...memory]),
        listCandidates: vi.fn(async () => [...candidates]),
        listEvents: vi.fn(async () => [...events]),
        createManual: vi.fn(async () => memoryItem({ id: 'created-memory' })),
        update: vi.fn(async (input: { id: string; pinned?: boolean }) =>
          memoryItem({ id: input.id, pinned: input.pinned ?? false }),
        ),
        delete: vi.fn(async (input: { id: string }) => memoryItem({ id: input.id })),
        approveCandidate: vi.fn(async () => memoryItem({ id: 'approved-memory' })),
        rejectCandidate: vi.fn(async () => candidate({ status: 'rejected' })),
        extractCandidates: vi.fn(async () => activeJob()),
      },
      jobs: {
        listActive: vi.fn(async () => [...jobs]),
      },
      journal: {
        list: vi.fn(async () => ({ entries: [...journalEntries], nextCursor: null })),
        clear: vi.fn(async () => ({ deletedCount: 0 })),
      },
      projects: {
        getConfiguration: vi.fn(async () => configuration),
        updateConfiguration: vi.fn(
          async (input: IpcRequest<'projects:updateConfiguration'>) => input,
        ),
      },
    } satisfies Partial<ElectronBridge>,
  });
}

function renderDrawer(
  input:
    | (() => void)
    | {
        readonly onClose?: () => void;
        readonly sessionId?: string | null;
      } = {},
): ReturnType<typeof render> {
  const queryClient = createInfinityQueryClient();
  const onClose = typeof input === 'function' ? input : (input.onClose ?? vi.fn());
  const sessionId =
    typeof input === 'function'
      ? 'session-1'
      : input.sessionId === undefined
        ? 'session-1'
        : input.sessionId;

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryReviewDrawer onClose={onClose} projectId="project-1" sessionId={sessionId} />
    </QueryClientProvider>,
  );
}

describe('MemoryReviewDrawer', () => {
  beforeEach(() => {
    installInfinityMock();
  });

  it('renders as a right complementary drawer without a centered modal backdrop', async () => {
    renderDrawer();

    const drawer = await screen.findByRole('complementary', { name: 'Память проекта' });
    expect(drawer).toHaveAttribute('aria-labelledby', 'memory-title');
    expect(drawer.className).toContain('drawer');
    expect(screen.queryByRole('dialog', { name: 'Память проекта' })).not.toBeInTheDocument();
    expect(document.querySelector('[class*="backdrop"]')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Записи' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Кандидаты' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'События' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Контекст' })).toBeInTheDocument();
  });

  it('keeps tab content in a bounded scroll panel', () => {
    const tabPanelRule =
      memoryReviewCss.match(/\.tabPanel\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const eventPanelRule =
      memoryReviewCss.match(/\.eventPanel\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const listRule = memoryReviewCss.match(/\.list\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const rowRule = memoryReviewCss.match(/\.row\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';

    expect(tabPanelRule).toMatch(/(?:^|\n)\s*display:\s*grid;/);
    expect(tabPanelRule).toMatch(/(?:^|\n)\s*min-height:\s*0;/);
    expect(tabPanelRule).toMatch(/(?:^|\n)\s*grid-template-rows:\s*auto minmax\(0,\s*1fr\);/);
    expect(eventPanelRule).toMatch(/(?:^|\n)\s*display:\s*grid;/);
    expect(eventPanelRule).toMatch(/(?:^|\n)\s*min-height:\s*0;/);
    expect(eventPanelRule).toMatch(/(?:^|\n)\s*grid-template-rows:\s*minmax\(0,\s*1fr\);/);
    expect(listRule).not.toMatch(/(?:^|\n)\s*display:\s*grid;/);
    expect(listRule).toMatch(/(?:^|\n)\s*overflow-y:\s*auto;/);
    expect(rowRule).toMatch(/(?:^|\n)\s*display:\s*grid;/);
  });

  it('crops long scope filter tab labels inside the drawer width', () => {
    const scopeFilterTabsRule =
      memoryReviewCss.match(/\.scopeFilterTabs\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const scopeFilterTabRule =
      memoryReviewCss.match(/\.scopeFilterTabs\s+\[role='tab'\]\s*{(?<body>[^}]*)}/s)?.groups
        ?.body ?? '';

    expect(scopeFilterTabsRule).toMatch(/(?:^|\n)\s*width:\s*100%;/);
    expect(scopeFilterTabsRule).toMatch(/(?:^|\n)\s*max-width:\s*100%;/);
    expect(scopeFilterTabRule).toMatch(/(?:^|\n)\s*min-width:\s*0;/);
    expect(scopeFilterTabRule).toMatch(/(?:^|\n)\s*overflow:\s*hidden;/);
    expect(scopeFilterTabRule).toMatch(/(?:^|\n)\s*text-overflow:\s*ellipsis;/);
    expect(scopeFilterTabRule).toMatch(/(?:^|\n)\s*white-space:\s*nowrap;/);
  });

  it('uses short text labels for scope filter tabs', async () => {
    renderDrawer();

    expect(await screen.findByRole('tab', { name: 'Все' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Пол...' })).toHaveAttribute('title', 'Пользователь');
    expect(screen.getByRole('tab', { name: 'Проект' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Сессия' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Файл' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Пользователь' })).not.toBeInTheDocument();
  });

  it('intercepts pointer events while nested memory dialogs are open', () => {
    const modalBackdropRule =
      memoryReviewCss.match(/\.modalBackdrop\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';

    expect(modalBackdropRule).toMatch(/(?:^|\n)\s*pointer-events:\s*auto;/);
    expect(memoryReviewCss).not.toMatch(/\.modalLayer\s*{/);
    expect(memoryReviewCss).not.toMatch(/\.modalSurface\s*{/);
    expect(memoryReviewCss).not.toMatch(/\.modalHeader\s*{/);
  });

  it('centers memory status text vertically beside its icon', () => {
    const memoryStatusRule =
      memoryReviewCss.match(/\.memoryStatus\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const spinnerRule = memoryReviewCss.match(/\.spinner\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';

    expect(memoryStatusRule).toMatch(/(?:^|\n)\s*display:\s*inline-flex;/);
    expect(memoryStatusRule).toMatch(/(?:^|\n)\s*align-items:\s*center;/);
    expect(spinnerRule).toMatch(/(?:^|\n)\s*animation:\s*spin/);
  });

  it('lays out memory type and priority controls in one row', () => {
    const fieldPairRule =
      memoryReviewCss.match(/\.fieldPair\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';

    expect(fieldPairRule).toMatch(/(?:^|\n)\s*display:\s*grid;/);
    expect(fieldPairRule).toMatch(
      /(?:^|\n)\s*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/,
    );
    expect(fieldPairRule).toMatch(/(?:^|\n)\s*gap:\s*12px;/);
  });

  it('loads memory records and candidates without rendering internal backend fields', async () => {
    renderDrawer();

    expect(
      await screen.findByText('Пользователь предпочитает краткие ответы.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Из сообщения')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Кандидаты' }));

    expect(await screen.findByText('Любит структурированные списки.')).toBeInTheDocument();
    expect(screen.queryByText('message-internal-id')).not.toBeInTheDocument();
    expect(screen.queryByText('qdrant-internal-id')).not.toBeInTheDocument();
    expect(screen.queryByText('internal-model')).not.toBeInTheDocument();
    expect(screen.queryByText(localPathSentinel)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'События' }));

    expect(await screen.findByText('Запись создана')).toBeInTheDocument();
    expect(screen.queryByText('event-internal-id')).not.toBeInTheDocument();
  });

  it('loads the Context tab lazily from the journal and displays the latest run id', async () => {
    installInfinityMock({
      journalEntries: [
        journalEntry({
          createdAt: '2026-05-20T08:05:00.000Z',
          runId: 'run-context-latest',
          details: { enabled: true },
          payload: { memoryContext: { pinned: [], relevant: [] } },
        }),
      ],
    });
    renderDrawer();

    expect(await screen.findByRole('tab', { name: 'Контекст' })).toBeInTheDocument();
    expect(window.infinity.journal.list).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('tab', { name: 'Контекст' }));

    await waitFor(() => {
      expect(window.infinity.journal.list).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
        areas: ['chat'],
        limit: 30,
      });
    });
    expect(await screen.findByText('run-context-latest')).toBeInTheDocument();
  });

  it('renders project-level memory without session-only context debug or extraction', async () => {
    renderDrawer({ sessionId: null });

    expect(
      await screen.findByRole('complementary', { name: 'Память проекта' }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(window.infinity.memory.listProjectMemory).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: null,
      });
    });
    expect(window.infinity.journal.list).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('tab', { name: 'Контекст' }));

    await act(async () => {
      await Promise.resolve();
    });

    expect(window.infinity.journal.list).not.toHaveBeenCalled();

    const extractButton = screen.getByRole('button', {
      name: 'Кандидаты ищутся из конкретной сессии',
    });

    expect(extractButton).toBeDisabled();
    expect(extractButton).toHaveAttribute('title', 'Кандидаты ищутся из конкретной сессии');

    fireEvent.click(await screen.findByRole('button', { name: 'Добавить запись памяти' }));

    expect(
      within(await screen.findByRole('dialog', { name: 'Новая запись памяти' })).getByRole('tab', {
        name: 'Сессия',
      }),
    ).toBeDisabled();
  });

  it('polls context debug data only while the Context tab is active', async () => {
    vi.useFakeTimers();
    installInfinityMock({
      journalEntries: [
        journalEntry({
          runId: 'run-polled',
          details: { enabled: true },
          payload: { memoryContext: { pinned: [], relevant: [] } },
        }),
      ],
    });

    try {
      const view = renderDrawer();

      fireEvent.click(screen.getByRole('tab', { name: 'Контекст' }));

      await act(async () => {
        await Promise.resolve();
      });
      expect(window.infinity.journal.list).toHaveBeenCalledTimes(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });

      expect(window.infinity.journal.list).toHaveBeenCalledTimes(2);

      fireEvent.click(screen.getByRole('tab', { name: 'Записи' }));
      const callsBeforeInactiveTimer = vi.mocked(window.infinity.journal.list).mock.calls.length;

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });

      expect(window.infinity.journal.list).toHaveBeenCalledTimes(callsBeforeInactiveTimer);
      view.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows context load errors only while the Context tab is active', async () => {
    renderDrawer();
    vi.mocked(window.infinity.journal.list).mockRejectedValue(new Error('context debug failed'));

    fireEvent.click(await screen.findByRole('tab', { name: 'Контекст' }));

    await waitFor(
      () => {
        expect(screen.getByText('Не удалось загрузить память.')).toBeInTheDocument();
      },
      { timeout: 3000 },
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Записи' }));

    await waitFor(() => {
      expect(screen.queryByText('Не удалось загрузить память.')).not.toBeInTheDocument();
    });
  });

  it('displays latest context memory refs, summary, file chunk count, and retrieval failures', async () => {
    installInfinityMock({
      memory: [
        memoryItem({
          id: 'memory-pinned',
          content: 'Pinned preview from current memory.',
          priority: 8,
          type: 'rule',
          pinned: true,
          confidence: 0.91,
          sourceType: 'manual',
        }),
        memoryItem({
          id: 'memory-relevant',
          content: 'Relevant preview from current memory.',
          priority: 2,
          scopeType: 'session',
          type: 'session-state',
          confidence: 0.62,
          sourceType: 'summary',
        }),
      ],
      journalEntries: [
        journalEntry({
          createdAt: '2026-05-20T08:10:00.000Z',
          runId: 'run-debug-rich',
          details: { enabled: true },
          payload: {
            memoryContext: {
              pinned: [
                {
                  id: 'memory-pinned',
                  scopeType: 'project',
                  type: 'rule',
                  sourceType: 'manual',
                  pinned: true,
                  priority: 8,
                  confidence: 0.91,
                },
              ],
              relevant: [
                {
                  id: 'memory-relevant',
                  scopeType: 'session',
                  type: 'session-state',
                  sourceType: 'summary',
                  pinned: false,
                  priority: 2,
                  confidence: 0.62,
                },
              ],
              summary: { id: 'summary-active' },
            },
          },
        }),
        journalEntry({
          id: 'files-debug-rich',
          createdAt: '2026-05-20T08:11:00.000Z',
          event: 'chat.file_context.retrieved',
          runId: 'run-debug-rich',
          details: { chunkCount: 4 },
        }),
        journalEntry({
          id: 'failure-debug-rich',
          createdAt: '2026-05-20T08:12:00.000Z',
          event: 'chat.memory_context.failed',
          level: 'error',
          runId: 'run-debug-rich',
          message: 'Safe memory retrieval failed.',
          error: { message: 'Safe memory retrieval failed.' },
        }),
      ],
    });
    renderDrawer();

    fireEvent.click(await screen.findByRole('tab', { name: 'Контекст' }));

    expect(await screen.findByText('run-debug-rich')).toBeInTheDocument();
    expect(screen.getByText('Память включена')).toBeInTheDocument();
    expect(screen.getByText('summary-active')).toBeInTheDocument();
    expect(screen.getByText('4 фрагм.')).toBeInTheDocument();
    expect(screen.getByText('memory-pinned')).toBeInTheDocument();
    expect(screen.getByText('Pinned preview from current memory.')).toBeInTheDocument();
    expect(screen.getByText('memory-relevant')).toBeInTheDocument();
    expect(screen.getByText('Relevant preview from current memory.')).toBeInTheDocument();
    expect(screen.getByText('Память: Safe memory retrieval failed.')).toBeInTheDocument();
    expect(screen.getByText('Приоритет 8')).toBeInTheDocument();
    expect(screen.getByText('Уверенность 91%')).toBeInTheDocument();
  });

  it('does not render raw context journal payload content or internal fields', async () => {
    installInfinityMock({
      memory: [memoryItem({ id: 'memory-safe', content: 'Current safe preview.' })],
      journalEntries: [
        journalEntry({
          runId: 'run-safe',
          details: {
            enabled: true,
            summaryId: 'summary-safe',
            localPath: localPathSentinel,
            storageKey: 'storage-secret',
            hash: 'hash-secret',
            apiKey: 'secret-key',
          },
          payload: {
            memoryContext: {
              pinned: [
                {
                  id: 'memory-safe',
                  scopeType: 'project',
                  type: 'fact',
                  sourceType: 'manual',
                  pinned: true,
                  priority: 1,
                  confidence: null,
                  content: 'DISTINCTIVE_RAW_MEMORY_CONTENT',
                  qdrantId: 'qdrant-secret',
                },
                {
                  id: 'memory-missing',
                  scopeType: 'project',
                  type: 'note',
                  sourceType: 'summary',
                  pinned: false,
                  priority: 0,
                  confidence: null,
                },
              ],
              relevant: [],
              summary: {
                id: 'summary-safe',
                content: 'DISTINCTIVE_RAW_SUMMARY_CONTENT',
              },
            },
            chunks: [
              {
                content: 'DISTINCTIVE_RAW_FILE_CHUNK_CONTENT',
                localPath: localPathSentinel,
                qdrantId: 'qdrant-secret',
                storageKey: 'storage-secret',
                hash: 'hash-secret',
              },
            ],
          },
        }),
      ],
    });
    renderDrawer();

    fireEvent.click(await screen.findByRole('tab', { name: 'Контекст' }));

    expect(await screen.findByText('run-safe')).toBeInTheDocument();
    expect(screen.getByText('Current safe preview.')).toBeInTheDocument();
    expect(screen.getByText('Текущий текст записи недоступен')).toBeInTheDocument();

    const bodyText = document.body.textContent ?? '';
    expect(bodyText).not.toContain('DISTINCTIVE_RAW_MEMORY_CONTENT');
    expect(bodyText).not.toContain('DISTINCTIVE_RAW_SUMMARY_CONTENT');
    expect(bodyText).not.toContain('DISTINCTIVE_RAW_FILE_CHUNK_CONTENT');
    expect(bodyText).not.toContain(localPathSentinel);
    expect(bodyText).not.toContain('qdrant-secret');
    expect(bodyText).not.toContain('storage-secret');
    expect(bodyText).not.toContain('hash-secret');
    expect(bodyText).not.toContain('secret-key');
  });

  it('shows an empty context state when no allowed journal entries exist', async () => {
    installInfinityMock({
      journalEntries: [
        journalEntry({
          event: 'provider.chat.completed',
          providerId: 'provider-1',
          runId: 'provider-only-run-secret',
          message: 'provider-only-secret',
          details: { apiKey: 'secret-key' },
          payload: { raw: 'provider-only-secret' },
        }),
      ],
    });
    renderDrawer();

    fireEvent.click(await screen.findByRole('tab', { name: 'Контекст' }));

    expect(
      await screen.findByText('Контекст последнего запроса пока не найден'),
    ).toBeInTheDocument();
    const bodyText = document.body.textContent ?? '';
    expect(bodyText).not.toContain('provider-only-run-secret');
    expect(bodyText).not.toContain('provider-only-secret');
    expect(bodyText).not.toContain('secret-key');
  });

  it('keeps context debug UI bounded and wraps long debug values', () => {
    const debugPanelRule =
      memoryReviewCss.match(/\.debugPanel\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const debugPanelScrollbarThumbRule =
      memoryReviewCss.match(/\.debugPanel::-webkit-scrollbar-thumb\s*{(?<body>[^}]*)}/s)?.groups
        ?.body ?? '';
    const debugListRule =
      memoryReviewCss.match(/\.debugList\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const debugCodeRule =
      memoryReviewCss.match(/\.debugCode\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const debugPreviewRule =
      memoryReviewCss.match(/\.debugPreview\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';

    expect(debugPanelRule).toMatch(/(?:^|\n)\s*min-height:\s*0;/);
    expect(debugPanelRule).toMatch(/(?:^|\n)\s*overflow-y:\s*auto;/);
    expect(debugPanelRule).toMatch(/(?:^|\n)\s*scrollbar-width:\s*thin;/);
    expect(debugPanelRule).toMatch(/(?:^|\n)\s*scrollbar-color:[^;]*transparent;/);
    expect(memoryReviewCss).toMatch(/\.debugPanel::-webkit-scrollbar\s*{[^}]*width:\s*12px;/s);
    expect(memoryReviewCss).toMatch(
      /\.debugPanel::-webkit-scrollbar-track\s*{[^}]*background:\s*transparent;/s,
    );
    expect(debugPanelScrollbarThumbRule).toMatch(/(?:^|\n)\s*background-color:\s*color-mix\(/);
    expect(debugPanelScrollbarThumbRule).toMatch(/transparent\);/);
    expect(debugPanelScrollbarThumbRule).toMatch(/(?:^|\n)\s*background-clip:\s*content-box;/);
    expect(debugListRule).toMatch(/(?:^|\n)\s*min-width:\s*0;/);
    expect(debugCodeRule).toMatch(/(?:^|\n)\s*overflow-wrap:\s*anywhere;/);
    expect(debugPreviewRule).toMatch(/(?:^|\n)\s*overflow-wrap:\s*anywhere;/);
  });

  it('filters records with debounced search, keeps pinned records first, and opens details', async () => {
    installInfinityMock({
      memory: [
        memoryItem({ id: 'regular-match', content: 'Обычная запись про лимиты.', priority: 9 }),
        memoryItem({
          id: 'pinned-match',
          content: 'Закрепленная запись про лимиты.',
          pinned: true,
          priority: 1,
        }),
        memoryItem({ id: 'other', content: 'Нерелевантная заметка.' }),
      ],
    });
    renderDrawer();

    fireEvent.change(await screen.findByLabelText('Поиск записей'), {
      target: { value: 'лимиты' },
    });

    await waitFor(() => {
      expect(screen.queryByText('Нерелевантная заметка.')).not.toBeInTheDocument();
    });

    const rows = screen.getAllByRole('listitem');
    expect(
      within(rows[0] as HTMLElement).getByText('Закрепленная запись про лимиты.'),
    ).toBeInTheDocument();
    expect(
      within(rows[1] as HTMLElement).getByText('Обычная запись про лимиты.'),
    ).toBeInTheDocument();
    expect(rows[0]?.querySelector('[class*="oneLine"]')).not.toBeNull();

    fireEvent.click(
      screen.getByRole('button', { name: 'Открыть запись: Закрепленная запись про лимиты.' }),
    );
    expect(await screen.findByRole('dialog', { name: 'Детали записи памяти' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('dialog', { name: 'Детали записи памяти' })).getByText(
        'Закрепленная запись про лимиты.',
      ),
    ).toBeInTheDocument();
  });

  it('filters records by scope and stores explicit project memory selection', async () => {
    installInfinityMock({
      configuration: projectConfiguration({
        memory: {
          enabled: true,
          scopes: ['user', 'project', 'session', 'file'],
          selectedMemoryIds: [],
          types: ['fact', 'preference', 'note'],
        },
      }),
      memory: [
        memoryItem({
          content: 'Проектная договоренность',
          id: 'memory-project',
          scopeType: 'project',
          type: 'fact',
        }),
        memoryItem({
          content: 'Пользователь любит краткость',
          id: 'memory-user',
          scopeType: 'user',
          type: 'preference',
        }),
        memoryItem({
          content: 'Сессионное ограничение',
          id: 'memory-session',
          scopeType: 'session',
          type: 'note',
        }),
      ],
    });
    renderDrawer();

    expect(await screen.findByText('Проектная договоренность')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Пол...' }));

    expect(await screen.findByText('Пользователь любит краткость')).toBeInTheDocument();
    expect(screen.queryByText('Проектная договоренность')).not.toBeInTheDocument();
    expect(screen.queryByText('Сессионное ограничение')).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('checkbox', { name: /Использовать запись: Пользователь любит краткость/ }),
    );

    await waitFor(() => {
      expect(window.infinity.projects.updateConfiguration).toHaveBeenCalledWith(
        expect.objectContaining({
          memory: expect.objectContaining({
            selectedMemoryIds: ['memory-project', 'memory-session'],
          }),
        }),
      );
    });
  });

  it('creates manual memory from the create modal', async () => {
    installInfinityMock({ memory: [] });
    renderDrawer();

    fireEvent.click(await screen.findByRole('button', { name: 'Добавить запись памяти' }));

    fireEvent.change(await screen.findByRole('textbox', { name: 'Новая запись памяти' }), {
      target: { value: 'Всегда уточнять ограничения задачи.' },
    });
    expect(screen.getByRole('dialog', { name: 'Новая запись памяти' })).toBeInTheDocument();
    expect(screen.getByRole('tablist', { name: 'Область' })).toBeInTheDocument();
    expect(screen.getByText(/Запись будет доступна всему проекту/i)).toBeInTheDocument();
    expect(screen.getByText(/Факт с обычным приоритетом/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Добавить' }));

    await waitFor(() => {
      expect(window.infinity.memory.createManual).toHaveBeenCalledWith({
        projectId: 'project-1',
        scopeType: 'project',
        type: 'fact',
        priority: 0,
        content: 'Всегда уточнять ограничения задачи.',
        pinned: false,
      });
    });
  });

  it('includes the current session id when creating session-scope manual memory', async () => {
    installInfinityMock({ memory: [] });
    renderDrawer();

    fireEvent.click(await screen.findByRole('button', { name: 'Добавить запись памяти' }));

    fireEvent.change(await screen.findByRole('textbox', { name: 'Новая запись памяти' }), {
      target: { value: 'Состояние этой сессии.' },
    });
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Новая запись памяти' })).getByRole('tab', {
        name: 'Сессия',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Добавить' }));

    await waitFor(() => {
      expect(window.infinity.memory.createManual).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
        scopeType: 'session',
        type: 'fact',
        priority: 0,
        content: 'Состояние этой сессии.',
        pinned: false,
      });
    });
  });

  it('keeps an unsaved manual draft after pinning another memory item', async () => {
    renderDrawer();

    fireEvent.click(await screen.findByRole('button', { name: 'Добавить запись памяти' }));

    fireEvent.change(await screen.findByRole('textbox', { name: 'Новая запись памяти' }), {
      target: { value: 'Черновик ручной памяти.' },
    });

    const row = await screen.findByText('Пользователь предпочитает краткие ответы.');
    const memoryRow = row.closest('li');
    expect(memoryRow).not.toBeNull();

    fireEvent.click(within(memoryRow as HTMLElement).getByRole('button', { name: 'Закрепить' }));

    await waitFor(() => {
      expect(window.infinity.memory.update).toHaveBeenCalledWith({
        id: 'memory-1',
        pinned: true,
      });
    });
    expect(screen.getByRole('textbox', { name: 'Новая запись памяти' })).toHaveValue(
      'Черновик ручной памяти.',
    );
  });

  it('does not offer a writable scope change while editing memory', async () => {
    renderDrawer();

    const row = await screen.findByText('Пользователь предпочитает краткие ответы.');
    const memoryRow = row.closest('li');
    expect(memoryRow).not.toBeNull();

    fireEvent.click(within(memoryRow as HTMLElement).getByRole('button', { name: 'Изменить' }));

    expect(screen.getByLabelText('Текст записи памяти')).toHaveValue(
      'Пользователь предпочитает краткие ответы.',
    );
    expect(screen.queryByLabelText('Новая запись памяти')).not.toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: 'Область' })).not.toBeInTheDocument();
  });

  it('keeps the edit draft pinned state in sync with row pin changes for the same item', async () => {
    renderDrawer();

    const row = await screen.findByText('Пользователь предпочитает краткие ответы.');
    const memoryRow = row.closest('li');
    expect(memoryRow).not.toBeNull();

    fireEvent.click(within(memoryRow as HTMLElement).getByRole('button', { name: 'Изменить' }));
    fireEvent.click(within(memoryRow as HTMLElement).getByRole('button', { name: 'Закрепить' }));

    await waitFor(() => {
      expect(window.infinity.memory.update).toHaveBeenCalledWith({
        id: 'memory-1',
        pinned: true,
      });
    });

    fireEvent.change(screen.getByLabelText('Текст записи памяти'), {
      target: { value: 'Пользователь предпочитает очень краткие ответы.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(window.infinity.memory.update).toHaveBeenCalledWith({
        id: 'memory-1',
        content: 'Пользователь предпочитает очень краткие ответы.',
        pinned: true,
        priority: 0,
        type: 'fact',
      });
    });
    expect(window.infinity.memory.update).not.toHaveBeenCalledWith(
      expect.objectContaining({
        content: 'Пользователь предпочитает очень краткие ответы.',
        id: 'memory-1',
        pinned: false,
      }),
    );
  });

  it('returns to create mode after deleting the memory being edited', async () => {
    renderDrawer();

    const row = await screen.findByText('Пользователь предпочитает краткие ответы.');
    const memoryRow = row.closest('li');
    expect(memoryRow).not.toBeNull();

    fireEvent.click(within(memoryRow as HTMLElement).getByRole('button', { name: 'Изменить' }));
    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeInTheDocument();

    fireEvent.click(within(memoryRow as HTMLElement).getByRole('button', { name: 'Удалить' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Удалить запись памяти?' })).getByRole(
        'button',
        {
          name: 'Удалить',
        },
      ),
    );

    await waitFor(() => {
      expect(window.infinity.memory.delete).toHaveBeenCalledWith({ id: 'memory-1' });
    });
    expect(screen.getByRole('button', { name: 'Добавить запись памяти' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Сохранить' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Добавить запись памяти' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Новая запись памяти' }), {
      target: { value: 'Новая запись после удаления.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Добавить' }));

    await waitFor(() => {
      expect(window.infinity.memory.createManual).toHaveBeenCalledWith({
        projectId: 'project-1',
        scopeType: 'project',
        type: 'fact',
        priority: 0,
        content: 'Новая запись после удаления.',
        pinned: false,
      });
    });
    expect(window.infinity.memory.update).not.toHaveBeenCalledWith(
      expect.objectContaining({ id: 'memory-1', content: 'Новая запись после удаления.' }),
    );
  });

  it('keeps a newer draft open when an older pending delete resolves', async () => {
    const deletion = createDeferred<MemoryItem>();
    installInfinityMock();
    vi.mocked(window.infinity.memory.delete).mockReturnValue(deletion.promise);
    renderDrawer();

    const row = await screen.findByText('Пользователь предпочитает краткие ответы.');
    const memoryRow = row.closest('li');
    expect(memoryRow).not.toBeNull();

    fireEvent.click(within(memoryRow as HTMLElement).getByRole('button', { name: 'Изменить' }));
    fireEvent.click(within(memoryRow as HTMLElement).getByRole('button', { name: 'Удалить' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Удалить запись памяти?' })).getByRole(
        'button',
        {
          name: 'Удалить',
        },
      ),
    );

    await waitFor(() => {
      expect(window.infinity.memory.delete).toHaveBeenCalledWith({ id: 'memory-1' });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    fireEvent.click(screen.getByRole('button', { name: 'Добавить запись памяти' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Новая запись памяти' }), {
      target: { value: 'Новый черновик после удаления.' },
    });

    deletion.resolve(memoryItem());

    await waitFor(() => {
      expect(vi.mocked(window.infinity.memory.listProjectMemory).mock.calls.length).toBeGreaterThan(
        1,
      );
    });
    expect(screen.getByRole('dialog', { name: 'Новая запись памяти' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Новая запись памяти' })).toHaveValue(
      'Новый черновик после удаления.',
    );
  });

  it('disables pin and delete for a memory row while its pin update is pending', async () => {
    const pinUpdate = createDeferred<MemoryItem>();
    installInfinityMock();
    vi.mocked(window.infinity.memory.update).mockReturnValue(pinUpdate.promise);
    renderDrawer();

    const row = await screen.findByText('Пользователь предпочитает краткие ответы.');
    const memoryRow = row.closest('li');
    expect(memoryRow).not.toBeNull();
    const rowControls = within(memoryRow as HTMLElement);
    const pinButton = rowControls.getByRole('button', { name: 'Закрепить' });
    const deleteButton = rowControls.getByRole('button', { name: 'Удалить' });

    fireEvent.click(pinButton);

    await waitFor(() => {
      expect(window.infinity.memory.update).toHaveBeenCalledTimes(1);
    });
    expect(pinButton).toBeDisabled();
    expect(deleteButton).toBeDisabled();

    fireEvent.click(pinButton);
    fireEvent.click(deleteButton);

    expect(window.infinity.memory.update).toHaveBeenCalledTimes(1);
    expect(window.infinity.memory.delete).not.toHaveBeenCalled();
    pinUpdate.resolve(memoryItem({ pinned: true }));
  });

  it('disables edit for a memory row while its pin update is pending', async () => {
    const pinUpdate = createDeferred<MemoryItem>();
    installInfinityMock();
    vi.mocked(window.infinity.memory.update).mockReturnValue(pinUpdate.promise);
    renderDrawer();

    const row = await screen.findByText('Пользователь предпочитает краткие ответы.');
    const memoryRow = row.closest('li');
    expect(memoryRow).not.toBeNull();
    const rowControls = within(memoryRow as HTMLElement);
    const editButton = rowControls.getByRole('button', { name: 'Изменить' });
    const pinButton = rowControls.getByRole('button', { name: 'Закрепить' });

    fireEvent.click(pinButton);

    await waitFor(() => {
      expect(window.infinity.memory.update).toHaveBeenCalledTimes(1);
    });
    expect(editButton).toBeDisabled();

    fireEvent.click(editButton);

    expect(screen.queryByLabelText('Текст записи памяти')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Новая запись памяти')).not.toBeInTheDocument();
    pinUpdate.resolve(memoryItem({ pinned: true }));
  });

  it('blocks edit form save while the edited memory row pin update is pending', async () => {
    const pinUpdate = createDeferred<MemoryItem>();
    installInfinityMock();
    vi.mocked(window.infinity.memory.update).mockReturnValue(pinUpdate.promise);
    renderDrawer();

    const row = await screen.findByText('Пользователь предпочитает краткие ответы.');
    const memoryRow = row.closest('li');
    expect(memoryRow).not.toBeNull();
    const rowControls = within(memoryRow as HTMLElement);

    fireEvent.click(rowControls.getByRole('button', { name: 'Изменить' }));
    fireEvent.change(screen.getByLabelText('Текст записи памяти'), {
      target: { value: 'Пользователь предпочитает предельно краткие ответы.' },
    });
    const saveButton = screen.getByRole('button', { name: 'Сохранить' });

    fireEvent.click(rowControls.getByRole('button', { name: 'Закрепить' }));

    await waitFor(() => {
      expect(window.infinity.memory.update).toHaveBeenCalledWith({
        id: 'memory-1',
        pinned: true,
      });
    });
    expect(saveButton).toBeDisabled();

    fireEvent.click(saveButton);

    expect(window.infinity.memory.update).toHaveBeenCalledTimes(1);
    expect(window.infinity.memory.update).not.toHaveBeenCalledWith(
      expect.objectContaining({
        content: 'Пользователь предпочитает предельно краткие ответы.',
        id: 'memory-1',
      }),
    );
    pinUpdate.resolve(memoryItem({ pinned: true }));
  });

  it('disables pin and delete for a memory row while its delete is pending', async () => {
    const deletion = createDeferred<MemoryItem>();
    installInfinityMock();
    vi.mocked(window.infinity.memory.delete).mockReturnValue(deletion.promise);
    renderDrawer();

    const row = await screen.findByText('Пользователь предпочитает краткие ответы.');
    const memoryRow = row.closest('li');
    expect(memoryRow).not.toBeNull();
    const rowControls = within(memoryRow as HTMLElement);
    const pinButton = rowControls.getByRole('button', { name: 'Закрепить' });
    const deleteButton = rowControls.getByRole('button', { name: 'Удалить' });

    fireEvent.click(deleteButton);

    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Удалить запись памяти?' })).getByRole(
        'button',
        {
          name: 'Удалить',
        },
      ),
    );

    await waitFor(() => {
      expect(window.infinity.memory.delete).toHaveBeenCalledTimes(1);
    });
    expect(pinButton).toBeDisabled();
    expect(deleteButton).toBeDisabled();

    fireEvent.click(pinButton);
    fireEvent.click(deleteButton);

    expect(window.infinity.memory.update).not.toHaveBeenCalled();
    expect(window.infinity.memory.delete).toHaveBeenCalledTimes(1);
    deletion.resolve(memoryItem());
  });

  it('approves a candidate and blocks conflicting reject while approval is pending', async () => {
    const approval = createDeferred<MemoryItem>();
    installInfinityMock();
    vi.mocked(window.infinity.memory.approveCandidate).mockReturnValue(approval.promise);
    renderDrawer();

    fireEvent.click(await screen.findByRole('tab', { name: 'Кандидаты' }));
    const row = await screen.findByText('Любит структурированные списки.');
    const candidateRow = row.closest('li');
    expect(candidateRow).not.toBeNull();

    const approveButton = within(candidateRow as HTMLElement).getByRole('button', {
      name: 'Подтвердить',
    });
    const rejectButton = within(candidateRow as HTMLElement).getByRole('button', {
      name: 'Отклонить',
    });

    fireEvent.click(approveButton);

    await waitFor(() => {
      expect(window.infinity.memory.approveCandidate).toHaveBeenCalledWith({
        candidateId: 'candidate-1',
        priority: 0,
        pinned: false,
      });
    });
    expect(rejectButton).toBeDisabled();

    fireEvent.click(rejectButton);

    expect(window.infinity.memory.rejectCandidate).not.toHaveBeenCalled();
    approval.resolve(memoryItem({ id: 'approved-memory' }));
  });

  it('rejects candidates', async () => {
    renderDrawer();

    fireEvent.click(await screen.findByRole('tab', { name: 'Кандидаты' }));
    const row = await screen.findByText('Любит структурированные списки.');
    const candidateRow = row.closest('li');
    expect(candidateRow).not.toBeNull();

    fireEvent.click(within(candidateRow as HTMLElement).getByRole('button', { name: 'Отклонить' }));

    await waitFor(() => {
      expect(window.infinity.memory.rejectCandidate).toHaveBeenCalledWith({
        candidateId: 'candidate-1',
      });
    });
  });

  it('filters candidates by source alone', async () => {
    installInfinityMock({
      candidates: [
        candidate({
          id: 'message-high',
          content: 'Любит короткие ответы.',
          confidence: 0.91,
          sourceMessageId: 'message-42',
          sourceType: 'message',
          type: 'preference',
          metadata: { extractor: 'explicit-marker-v0' },
        }),
        candidate({
          id: 'file-low',
          content: 'Файл содержит справку по API.',
          confidence: 0.92,
          sourceFileId: 'file-7',
          sourceType: 'file',
          type: 'preference',
          metadata: { extractor: 'file-candidate-v0' },
        }),
      ],
    });
    renderDrawer();

    fireEvent.click(await screen.findByRole('tab', { name: 'Кандидаты' }));
    fireEvent.change(await screen.findByLabelText('Источник кандидата'), {
      target: { value: 'message' },
    });

    expect(await screen.findByText('Любит короткие ответы.')).toBeInTheDocument();
    expect(screen.getByText('message-42')).toBeInTheDocument();
    expect(screen.queryByText('Файл содержит справку по API.')).not.toBeInTheDocument();
  });

  it('filters candidates by type alone', async () => {
    installInfinityMock({
      candidates: [
        candidate({
          id: 'preference-candidate',
          content: 'Предпочитает краткие ответы.',
          sourceType: 'message',
          type: 'preference',
        }),
        candidate({
          id: 'fact-candidate',
          content: 'Файл содержит справку по API.',
          sourceType: 'message',
          type: 'fact',
        }),
      ],
    });
    renderDrawer();

    fireEvent.click(await screen.findByRole('tab', { name: 'Кандидаты' }));
    fireEvent.change(await screen.findByLabelText('Тип кандидата'), {
      target: { value: 'fact' },
    });

    expect(await screen.findByText('Файл содержит справку по API.')).toBeInTheDocument();
    expect(screen.queryByText('Предпочитает краткие ответы.')).not.toBeInTheDocument();
  });

  it('filters candidates by confidence buckets alone', async () => {
    installInfinityMock({
      candidates: [
        candidate({
          id: 'confidence-high',
          content: 'Высокая уверенность.',
          confidence: 0.91,
          type: 'fact',
        }),
        candidate({
          id: 'confidence-low',
          content: 'Низкая уверенность.',
          confidence: 0.31,
          type: 'fact',
        }),
        candidate({
          id: 'confidence-unknown',
          content: 'Уверенность неизвестна.',
          confidence: null,
          type: 'fact',
        }),
      ],
    });
    renderDrawer();

    fireEvent.click(await screen.findByRole('tab', { name: 'Кандидаты' }));
    fireEvent.change(await screen.findByLabelText('Уверенность кандидата'), {
      target: { value: 'high' },
    });

    expect(await screen.findByText('Высокая уверенность.')).toBeInTheDocument();
    expect(screen.queryByText('Низкая уверенность.')).not.toBeInTheDocument();
    expect(screen.queryByText('Уверенность неизвестна.')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Уверенность кандидата'), {
      target: { value: 'low' },
    });

    expect(await screen.findByText('Низкая уверенность.')).toBeInTheDocument();
    expect(screen.queryByText('Высокая уверенность.')).not.toBeInTheDocument();
    expect(screen.queryByText('Уверенность неизвестна.')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Уверенность кандидата'), {
      target: { value: 'unknown' },
    });

    expect(await screen.findByText('Уверенность неизвестна.')).toBeInTheDocument();
    expect(screen.queryByText('Высокая уверенность.')).not.toBeInTheDocument();
    expect(screen.queryByText('Низкая уверенность.')).not.toBeInTheDocument();
  });

  it('searches candidates by safe extractor provenance alone', async () => {
    installInfinityMock({
      candidates: [
        candidate({
          id: 'extractor-match',
          content: 'Кандидат из явной пометки.',
          metadata: { extractor: 'explicit-marker-v0' },
          sourceMessageId: 'message-42',
          sourceType: 'message',
        }),
        candidate({
          id: 'extractor-miss',
          content: 'Кандидат из файла.',
          metadata: { extractor: 'file-candidate-v0' },
          sourceFileId: 'file-7',
          sourceType: 'file',
        }),
      ],
    });
    renderDrawer();

    fireEvent.click(await screen.findByRole('tab', { name: 'Кандидаты' }));
    fireEvent.change(await screen.findByLabelText('Поиск кандидатов'), {
      target: { value: 'marker' },
    });

    expect(await screen.findByText('Кандидат из явной пометки.')).toBeInTheDocument();
    expect(screen.getByText('explicit-marker-v0')).toBeInTheDocument();
    expect(screen.getByText('message-42')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText('Кандидат из файла.')).not.toBeInTheDocument();
    });
  });

  it('approves an edited candidate from the review dialog', async () => {
    installInfinityMock({
      candidates: [
        candidate({
          id: 'candidate-edit',
          content: 'Черновик кандидата.',
          type: 'fact',
          metadata: { extractor: 'explicit-marker-v0' },
        }),
      ],
    });
    renderDrawer();

    fireEvent.click(await screen.findByRole('tab', { name: 'Кандидаты' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Открыть кандидата: Черновик кандидата.' }),
    );

    fireEvent.change(await screen.findByLabelText('Текст кандидата'), {
      target: { value: 'Отредактированная память.' },
    });
    fireEvent.change(screen.getByLabelText('Тип кандидата'), { target: { value: 'rule' } });
    fireEvent.change(screen.getByLabelText('Приоритет кандидата'), { target: { value: '5' } });
    fireEvent.click(screen.getByLabelText('Закрепить после подтверждения'));
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить с правками' }));

    await waitFor(() => {
      expect(window.infinity.memory.approveCandidate).toHaveBeenCalledWith({
        candidateId: 'candidate-edit',
        content: 'Отредактированная память.',
        type: 'rule',
        priority: 5,
        pinned: true,
      });
    });
  });

  it('rejects with a reason and disables conflicting candidate actions while pending', async () => {
    const rejection = createDeferred<MemoryCandidate>();
    installInfinityMock({ candidates: [candidate({ id: 'candidate-reject' })] });
    vi.mocked(window.infinity.memory.rejectCandidate).mockReturnValue(rejection.promise);
    renderDrawer();

    fireEvent.click(await screen.findByRole('tab', { name: 'Кандидаты' }));
    const row = await screen.findByText('Любит структурированные списки.');
    const candidateRow = row.closest('li');
    expect(candidateRow).not.toBeNull();

    fireEvent.click(
      within(candidateRow as HTMLElement).getByRole('button', {
        name: 'Открыть кандидата: Любит структурированные списки.',
      }),
    );
    fireEvent.change(await screen.findByLabelText('Причина отклонения'), {
      target: { value: 'Устарело после уточнения.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отклонить с причиной' }));

    await waitFor(() => {
      expect(window.infinity.memory.rejectCandidate).toHaveBeenCalledWith({
        candidateId: 'candidate-reject',
        reason: 'Устарело после уточнения.',
      });
    });
    expect(
      within(candidateRow as HTMLElement).getByRole('button', { name: 'Подтвердить' }),
    ).toBeDisabled();
    expect(
      within(candidateRow as HTMLElement).getByRole('button', { name: 'Отклонить' }),
    ).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Подтвердить с правками' })).toBeDisabled();

    rejection.resolve(candidate({ id: 'candidate-reject', status: 'rejected' }));
  });

  it('does not render unsafe candidate metadata in provenance or review dialog', async () => {
    installInfinityMock({
      candidates: [
        candidate({
          content: 'Безопасный кандидат.',
          metadata: {
            extractor: 'explicit-marker-v0',
            provider: 'internal-provider',
            localPath: localPathSentinel,
            qdrantPointId: 'point-secret',
            normalizedContent: 'safe candidate',
          },
        }),
      ],
    });
    renderDrawer();

    fireEvent.click(await screen.findByRole('tab', { name: 'Кандидаты' }));
    expect(await screen.findByText('explicit-marker-v0')).toBeInTheDocument();
    expect(screen.queryByText('internal-provider')).not.toBeInTheDocument();
    expect(screen.queryByText(localPathSentinel)).not.toBeInTheDocument();
    expect(screen.queryByText('point-secret')).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Открыть кандидата: Безопасный кандидат.' }),
    );
    expect(
      await screen.findByRole('dialog', { name: 'Проверка кандидата памяти' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('internal-provider')).not.toBeInTheDocument();
    expect(screen.queryByText(localPathSentinel)).not.toBeInTheDocument();
    expect(screen.queryByText('point-secret')).not.toBeInTheDocument();
  });

  it('pins and deletes existing memory records', async () => {
    renderDrawer();

    const row = await screen.findByText('Пользователь предпочитает краткие ответы.');
    const memoryRow = row.closest('li');
    expect(memoryRow).not.toBeNull();

    const rowControls = within(memoryRow as HTMLElement);

    fireEvent.click(rowControls.getByRole('button', { name: 'Закрепить' }));

    await waitFor(() => {
      expect(window.infinity.memory.update).toHaveBeenCalledWith({
        id: 'memory-1',
        pinned: true,
      });
    });

    await waitFor(() => {
      expect(rowControls.getByRole('button', { name: 'Закрепить' })).not.toBeDisabled();
    });

    fireEvent.click(rowControls.getByRole('button', { name: 'Удалить' }));

    expect(window.infinity.memory.delete).not.toHaveBeenCalled();

    const firstDeleteDialog = await screen.findByRole('dialog', {
      name: 'Удалить запись памяти?',
    });
    expect(
      within(firstDeleteDialog).getByText('Пользователь предпочитает краткие ответы.'),
    ).toBeInTheDocument();

    fireEvent.click(within(firstDeleteDialog).getByRole('button', { name: 'Отмена' }));
    expect(
      screen.queryByRole('dialog', { name: 'Удалить запись памяти?' }),
    ).not.toBeInTheDocument();
    expect(window.infinity.memory.delete).not.toHaveBeenCalled();

    fireEvent.click(rowControls.getByRole('button', { name: 'Удалить' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Удалить запись памяти?' })).getByRole(
        'button',
        {
          name: 'Удалить',
        },
      ),
    );

    await waitFor(() => {
      expect(window.infinity.memory.delete).toHaveBeenCalledWith({ id: 'memory-1' });
    });
  });

  it('starts candidate extraction and shows active extraction state', async () => {
    installInfinityMock({ jobs: [activeJob()] });
    renderDrawer();

    const statusText = await screen.findByText('Ищем кандидаты памяти...');

    expect(statusText.closest('[class*="memoryStatus"]')).not.toBeNull();
    expect(statusText.closest('[class*="statusChip"]')).toBeNull();
    expect(document.querySelector('[class*="spinner"]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Найти кандидаты' }));

    await waitFor(() => {
      expect(window.infinity.memory.extractCandidates).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
      });
    });
  });

  it('closes on Escape', async () => {
    const onClose = vi.fn();
    renderDrawer(onClose);

    await screen.findByRole('complementary', { name: 'Память проекта' });
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('filters candidates and opens candidate details without breaking approve/reject actions', async () => {
    installInfinityMock({
      candidates: [
        candidate({ id: 'match', content: 'Кандидат про Markdown.' }),
        candidate({ id: 'miss', content: 'Другая тема.' }),
      ],
    });
    renderDrawer();

    fireEvent.click(await screen.findByRole('tab', { name: 'Кандидаты' }));
    fireEvent.change(await screen.findByLabelText('Поиск кандидатов'), {
      target: { value: 'markdown' },
    });

    await waitFor(() => {
      expect(screen.queryByText('Другая тема.')).not.toBeInTheDocument();
    });
    const row = screen.getByText('Кандидат про Markdown.').closest('li');
    expect(row?.querySelector('[class*="oneLine"]')).not.toBeNull();

    fireEvent.click(
      screen.getByRole('button', { name: 'Открыть кандидата: Кандидат про Markdown.' }),
    );
    expect(
      await screen.findByRole('dialog', { name: 'Проверка кандидата памяти' }),
    ).toBeInTheDocument();
  });
});
