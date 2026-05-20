import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { MemoryReviewOverlay } from '@features/memory';
import type { IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

type MemoryItem = IpcResponse<'memory:listProjectMemory'>[number];
type MemoryCandidate = IpcResponse<'memory:listCandidates'>[number];
type MemoryEvent = IpcResponse<'memory:listEvents'>[number];
type BackgroundJob = IpcResponse<'jobs:listActive'>[number];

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

function installInfinityMock({
  candidates = [candidate()],
  events = [memoryEvent()],
  jobs = [],
  memory = [memoryItem()],
}: {
  readonly candidates?: readonly MemoryCandidate[];
  readonly events?: readonly MemoryEvent[];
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
    } satisfies Partial<ElectronBridge>,
  });
}

function renderOverlay(onClose = vi.fn()): ReturnType<typeof render> {
  const queryClient = createInfinityQueryClient();

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryReviewOverlay onClose={onClose} projectId="project-1" sessionId="session-1" />
    </QueryClientProvider>,
  );
}

describe('MemoryReviewOverlay', () => {
  beforeEach(() => {
    installInfinityMock();
  });

  it('loads memory records and candidates without rendering internal backend fields', async () => {
    renderOverlay();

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

  it('creates manual memory from the local form', async () => {
    installInfinityMock({ memory: [] });
    renderOverlay();

    fireEvent.change(await screen.findByLabelText('Новая запись памяти'), {
      target: { value: 'Всегда уточнять ограничения задачи.' },
    });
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
    renderOverlay();

    fireEvent.change(await screen.findByLabelText('Новая запись памяти'), {
      target: { value: 'Состояние этой сессии.' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Область' }), {
      target: { value: 'session' },
    });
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
    renderOverlay();

    fireEvent.change(await screen.findByLabelText('Новая запись памяти'), {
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
    expect(screen.getByLabelText('Новая запись памяти')).toHaveValue('Черновик ручной памяти.');
  });

  it('does not offer a writable scope change while editing memory', async () => {
    renderOverlay();

    const row = await screen.findByText('Пользователь предпочитает краткие ответы.');
    const memoryRow = row.closest('li');
    expect(memoryRow).not.toBeNull();

    fireEvent.click(within(memoryRow as HTMLElement).getByRole('button', { name: 'Изменить' }));

    expect(screen.getByLabelText('Текст записи памяти')).toHaveValue(
      'Пользователь предпочитает краткие ответы.',
    );
    expect(screen.queryByLabelText('Новая запись памяти')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Область' })).not.toBeInTheDocument();
  });

  it('keeps the edit draft pinned state in sync with row pin changes for the same item', async () => {
    renderOverlay();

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
    renderOverlay();

    const row = await screen.findByText('Пользователь предпочитает краткие ответы.');
    const memoryRow = row.closest('li');
    expect(memoryRow).not.toBeNull();

    fireEvent.click(within(memoryRow as HTMLElement).getByRole('button', { name: 'Изменить' }));
    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeInTheDocument();

    fireEvent.click(within(memoryRow as HTMLElement).getByRole('button', { name: 'Удалить' }));

    await waitFor(() => {
      expect(window.infinity.memory.delete).toHaveBeenCalledWith({ id: 'memory-1' });
    });
    expect(screen.getByRole('button', { name: 'Добавить' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Сохранить' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Новая запись памяти'), {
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

  it('disables pin and delete for a memory row while its pin update is pending', async () => {
    const pinUpdate = createDeferred<MemoryItem>();
    installInfinityMock();
    vi.mocked(window.infinity.memory.update).mockReturnValue(pinUpdate.promise);
    renderOverlay();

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
    renderOverlay();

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
    expect(screen.getByLabelText('Новая запись памяти')).toHaveValue('');
    pinUpdate.resolve(memoryItem({ pinned: true }));
  });

  it('blocks edit form save while the edited memory row pin update is pending', async () => {
    const pinUpdate = createDeferred<MemoryItem>();
    installInfinityMock();
    vi.mocked(window.infinity.memory.update).mockReturnValue(pinUpdate.promise);
    renderOverlay();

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
    renderOverlay();

    const row = await screen.findByText('Пользователь предпочитает краткие ответы.');
    const memoryRow = row.closest('li');
    expect(memoryRow).not.toBeNull();
    const rowControls = within(memoryRow as HTMLElement);
    const pinButton = rowControls.getByRole('button', { name: 'Закрепить' });
    const deleteButton = rowControls.getByRole('button', { name: 'Удалить' });

    fireEvent.click(deleteButton);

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
    renderOverlay();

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
    renderOverlay();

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

  it('pins and deletes existing memory records', async () => {
    renderOverlay();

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

    await waitFor(() => {
      expect(window.infinity.memory.delete).toHaveBeenCalledWith({ id: 'memory-1' });
    });
  });

  it('starts candidate extraction and shows active extraction state', async () => {
    installInfinityMock({ jobs: [activeJob()] });
    renderOverlay();

    expect(await screen.findByText('Ищем кандидаты памяти...')).toBeInTheDocument();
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
    renderOverlay(onClose);

    await screen.findByRole('dialog', { name: 'Память проекта' });
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
