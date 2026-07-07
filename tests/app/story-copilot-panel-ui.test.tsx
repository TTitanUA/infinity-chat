import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { CopilotPanel } from '@features/story/copilot/CopilotPanel';
import { useCopilotPanelController } from '@features/story/copilot/copilot-panel-controller';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { CopilotStreamEvent } from '@shared/ipc';
import type { CopilotProposalDto, CopilotThreadDto } from '@shared/story-copilot';
import type { ElectronBridge } from '@shared/lib/electron-api';

type ChatMessage = IpcResponse<'messages:listRecent'>[number];
type ProviderSelections = IpcResponse<'models:getProviderSelections'>;
type ProjectAiChatSettings = IpcResponse<'projectAiChats:getSettings'>;
type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];

const timestamp = '2026-07-03T10:00:00.000Z';
const listeners = new Set<(event: CopilotStreamEvent) => void>();

function emit(event: CopilotStreamEvent): void {
  for (const listener of listeners) {
    listener(event);
  }
}

function chatMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'message-1',
    projectId: 'project-1',
    sessionId: 'thread-1',
    orderIndex: 0,
    role: 'user',
    status: 'complete',
    content: 'Привет',
    metadata: {},
    tokenCount: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function thread(overrides: Partial<CopilotThreadDto> = {}): CopilotThreadDto {
  return {
    id: 'thread-1',
    title: 'Антагонист гильдии',
    status: 'active',
    scope: null,
    closedSummary: null,
    createdAt: timestamp,
    pendingProposalCount: 0,
    ...overrides,
  };
}

function proposal(overrides: Partial<CopilotProposalDto> = {}): CopilotProposalDto {
  return {
    id: 'proposal-1',
    projectId: 'project-1',
    threadSessionId: 'thread-1',
    messageId: 'message-assistant-1',
    kind: 'entity.patch',
    payload: { entityId: 'char-1', summary: 'Тихий и методичный.' },
    status: 'pending',
    provenance: {},
    appliedAt: null,
    error: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function storyEntity(overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity {
  return {
    id: 'char-1',
    projectId: 'project-1',
    kindId: 'character',
    refSlug: 'char-1',
    label: 'Мастер Корвин',
    summary: '',
    status: 'active',
    attributes: {},
    attributeVisibility: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function aiChatSettings(overrides: Partial<ProjectAiChatSettings> = {}): ProjectAiChatSettings {
  return {
    id: 'settings-1',
    projectId: 'project-1',
    chatKey: 'copilot-dispatcher',
    providerId: null,
    chatModelId: null,
    temperature: 1,
    topP: 1,
    settings: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function providerSelections(overrides: Partial<ProviderSelections> = {}): ProviderSelections {
  return {
    providerId: 'provider-1',
    selectedModels: [],
    defaultChatModelId: null,
    defaultEmbeddingModelId: null,
    defaultRerankerModelId: null,
    ...overrides,
  };
}

function installInfinityMock(options: {
  readonly threads?: readonly CopilotThreadDto[];
  readonly messages?: readonly ChatMessage[];
  readonly proposals?: readonly CopilotProposalDto[];
  readonly entities?: readonly StoryCodexEntity[];
  readonly sendTurn?: () => Promise<IpcResponse<'copilot:sendTurn'>>;
  readonly applyProposal?: () => Promise<IpcResponse<'copilot:applyProposal'>>;
  readonly copilotRows?: readonly ProjectAiChatSettings[];
}): void {
  listeners.clear();

  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      copilot: {
        createThread: vi.fn(async (input: IpcRequest<'copilot:createThread'>) =>
          thread({
            id: 'thread-new',
            title: input.title ?? 'Новый тред',
            scope: input.scope ?? null,
          }),
        ),
        listThreads: vi.fn(async () => options.threads ?? [thread()]),
        closeThread: vi.fn(async (input: IpcRequest<'copilot:closeThread'>) =>
          thread({ id: input.threadSessionId, status: 'archived', closedSummary: 'Сводка треда.' }),
        ),
        deleteThread: vi.fn(async () => ({ deleted: true })),
        createProposal: vi.fn(),
        listProposals: vi.fn(async () => options.proposals ?? []),
        applyProposal: vi.fn(
          options.applyProposal ??
            (async () => ({
              proposal: proposal({ status: 'accepted' }),
              result: { entityId: 'char-1' },
            })),
        ),
        rejectProposal: vi.fn(async () => proposal({ status: 'rejected' })),
        sendTurn: vi.fn(
          options.sendTurn ??
            (async () => ({
              runId: 'run-1',
              userMessage: chatMessage({ id: 'user-1' }),
              assistantMessage: chatMessage({ id: 'assistant-1', role: 'assistant' }),
              proposalIds: [],
            })),
        ),
        cancelTurn: vi.fn(async () => ({ cancelled: true })),
        regenerateTurn: vi.fn(
          options.sendTurn ??
            (async () => ({
              runId: 'run-2',
              userMessage: chatMessage({ id: 'user-1' }),
              assistantMessage: chatMessage({ id: 'assistant-1', role: 'assistant' }),
              proposalIds: [],
            })),
        ),
        onStreamEvent: vi.fn((listener: (event: CopilotStreamEvent) => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        }),
      },
      messages: {
        listRecent: vi.fn(async () => options.messages ?? []),
      },
      storyCodex: {
        listEntities: vi.fn(async () => options.entities ?? [storyEntity()]),
      },
      projectAiChats: {
        getSettings: vi.fn(async (input: IpcRequest<'projectAiChats:getSettings'>) =>
          aiChatSettings({ chatKey: input.chatKey }),
        ),
        // Футер модели соавтора читает listSettings (не-мутирующий путь) — getSettings оставлен
        // для совместимости с другими сценариями, но пин-баг (task 2) чинится именно тут.
        listSettings: vi.fn(async () => options.copilotRows ?? []),
      },
      models: {
        getProviderSelections: vi.fn(async () => providerSelections()),
      },
    } satisfies Partial<ElectronBridge>,
  });
}

describe('CopilotPanel', () => {
  beforeEach(() => {
    useCopilotPanelController.setState({ isOpen: false, prefill: null });
  });

  it('при открытии загружает треды, сообщения активного треда и предложения', async () => {
    installInfinityMock({
      threads: [thread()],
      messages: [chatMessage({ id: 'user-1', content: 'Привет, соавтор' })],
      proposals: [proposal()],
    });

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    expect(await screen.findByText('Привет, соавтор')).toBeInTheDocument();
    expect(window.infinity.copilot.listThreads).toHaveBeenCalledWith({ projectId: 'project-1' });
    await waitFor(() =>
      expect(window.infinity.copilot.listProposals).toHaveBeenCalledWith({
        projectId: 'project-1',
        threadSessionId: 'thread-1',
      }),
    );
    expect(await screen.findByText('Правка сущности')).toBeInTheDocument();
    expect(screen.getByText('Мастер Корвин')).toBeInTheDocument();
  });

  it('переключение треда через select подгружает ленту нового треда, не смешивая со старым', async () => {
    installInfinityMock({
      threads: [thread({ id: 'thread-1', title: 'Тред первый' }), thread({ id: 'thread-2', title: 'Тред второй' })],
    });
    vi.mocked(window.infinity.messages.listRecent).mockImplementation(
      async (input: IpcRequest<'messages:listRecent'>) => [
        chatMessage({
          id: `message-${input.sessionId}`,
          sessionId: input.sessionId,
          content: input.sessionId === 'thread-1' ? 'Сообщение первого треда' : 'Сообщение второго треда',
        }),
      ],
    );

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    expect(await screen.findByText('Сообщение первого треда')).toBeInTheDocument();
    expect(screen.queryByText('Сообщение второго треда')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Тред соавтора'), { target: { value: 'thread-2' } });

    expect(await screen.findByText('Сообщение второго треда')).toBeInTheDocument();
    expect(screen.queryByText('Сообщение первого треда')).not.toBeInTheDocument();
  });

  it('отправка сообщения зовёт sendTurn, а стрим-события двигают ленту и прогресс', async () => {
    installInfinityMock({ threads: [thread()], messages: [] });

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    await waitFor(() => expect(window.infinity.copilot.onStreamEvent).toHaveBeenCalled());

    const composer = screen.getByLabelText('Сообщение соавтору');
    fireEvent.change(composer, { target: { value: 'Помоги с антагонистом' } });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

    await waitFor(() =>
      expect(window.infinity.copilot.sendTurn).toHaveBeenCalledWith({
        projectId: 'project-1',
        threadSessionId: 'thread-1',
        content: 'Помоги с антагонистом',
      }),
    );

    emit({
      type: 'started',
      runId: 'run-1',
      projectId: 'project-1',
      sessionId: 'thread-1',
      userMessage: chatMessage({ id: 'user-new', content: 'Помоги с антагонистом' }),
      assistantMessage: chatMessage({
        id: 'assistant-new',
        role: 'assistant',
        status: 'streaming',
        content: '',
      }),
    });

    expect(await screen.findByText('Помоги с антагонистом')).toBeInTheDocument();

    emit({
      type: 'progress',
      runId: 'run-1',
      projectId: 'project-1',
      sessionId: 'thread-1',
      assistantMessageId: 'assistant-new',
      step: 'recall',
      label: 'Вспоминаю контекст…',
    });

    expect(await screen.findByText('Вспоминаю контекст…')).toBeInTheDocument();

    emit({
      type: 'completed',
      runId: 'run-1',
      projectId: 'project-1',
      sessionId: 'thread-1',
      assistantMessage: chatMessage({
        id: 'assistant-new',
        role: 'assistant',
        status: 'complete',
        content: 'Готово, вот предложение.',
      }),
      proposalIds: ['proposal-1'],
    });

    expect(await screen.findByText('Готово, вот предложение.')).toBeInTheDocument();
    expect(screen.queryByText('Вспоминаю контекст…')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(window.infinity.copilot.listProposals).toHaveBeenLastCalledWith({
        projectId: 'project-1',
        threadSessionId: 'thread-1',
      }),
    );
  });

  it('клик «Принять» зовёт applyProposal, решённая карточка исчезает из секции', async () => {
    installInfinityMock({ threads: [thread()], proposals: [proposal()] });

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    await screen.findByText('Мастер Корвин');
    fireEvent.click(screen.getByRole('button', { name: 'Принять' }));

    await waitFor(() =>
      expect(window.infinity.copilot.applyProposal).toHaveBeenCalledWith({
        projectId: 'project-1',
        proposalId: 'proposal-1',
      }),
    );
    // С решённым предложением делать больше нечего — карточка уходит из панели целиком.
    await waitFor(() => expect(screen.queryByText('Мастер Корвин')).not.toBeInTheDocument());
    expect(screen.queryByText('Принято')).not.toBeInTheDocument();
  });

  it('клик «Отклонить» зовёт rejectProposal, карточка исчезает из секции', async () => {
    installInfinityMock({ threads: [thread()], proposals: [proposal()] });

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    await screen.findByText('Мастер Корвин');
    fireEvent.click(screen.getByRole('button', { name: 'Отклонить' }));

    await waitFor(() =>
      expect(window.infinity.copilot.rejectProposal).toHaveBeenCalledWith({
        projectId: 'project-1',
        proposalId: 'proposal-1',
      }),
    );
    await waitFor(() => expect(screen.queryByText('Мастер Корвин')).not.toBeInTheDocument());
  });

  it('отклонение исчезнувшего на сервере предложения тихо убирает карточку без ошибки', async () => {
    installInfinityMock({ threads: [thread()], proposals: [proposal()] });
    // reject падает — предложения уже нет на сервере (перегенерация снесла прошлый проход, тред удалён
    // в другой вкладке, БД пересобрана под живым UI).
    vi.mocked(window.infinity.copilot.rejectProposal).mockRejectedValue(
      new Error('Предложение недоступно'),
    );
    // Пересинхронизация: начальная загрузка видит предложение, после падения reject — пустой список.
    vi.mocked(window.infinity.copilot.listProposals)
      .mockResolvedValueOnce([proposal()])
      .mockResolvedValue([]);

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    await screen.findByText('Мастер Корвин');
    fireEvent.click(screen.getByRole('button', { name: 'Отклонить' }));

    // Карточка уходит сама (предложение де-факто отклонено), пугающей ошибки нет.
    await waitFor(() => expect(screen.queryByText('Мастер Корвин')).not.toBeInTheDocument());
    expect(screen.queryByText('Не удалось отклонить предложение.')).not.toBeInTheDocument();
  });

  it('если предложение всё ещё pending на сервере, ошибка отклонения показывается', async () => {
    installInfinityMock({ threads: [thread()], proposals: [proposal()] });
    vi.mocked(window.infinity.copilot.rejectProposal).mockRejectedValue(new Error('boom'));
    // Пересинхронизация видит предложение всё ещё pending → это реальная ошибка действия, не stale.
    vi.mocked(window.infinity.copilot.listProposals).mockResolvedValue([proposal()]);

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    await screen.findByText('Мастер Корвин');
    fireEvent.click(screen.getByRole('button', { name: 'Отклонить' }));

    expect(await screen.findByText('Не удалось отклонить предложение.')).toBeInTheDocument();
    expect(screen.getByText('Мастер Корвин')).toBeInTheDocument();
  });

  it('архивный тред показывает closedSummary баннером и блокирует композер', async () => {
    installInfinityMock({
      threads: [thread({ id: 'thread-archived', status: 'archived', closedSummary: 'Итог треда.' })],
    });

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    expect(await screen.findByText('Итог треда.')).toBeInTheDocument();
    expect(screen.getByLabelText('Сообщение соавтору')).toBeDisabled();
  });

  it('prefill без scope кладёт prompt в композер текущего активного треда', async () => {
    installInfinityMock({ threads: [thread()] });
    useCopilotPanelController.getState().open({ prompt: 'Помоги с пунктом чек-листа: X.' });

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    await waitFor(() =>
      expect(screen.getByLabelText('Сообщение соавтору')).toHaveValue(
        'Помоги с пунктом чек-листа: X.',
      ),
    );
    expect(window.infinity.copilot.createThread).not.toHaveBeenCalled();
  });

  it('prefill со scope создаёт новый тред с переданным заголовком/scope и кладёт prompt в композер', async () => {
    installInfinityMock({ threads: [thread()] });
    useCopilotPanelController.getState().open({
      scope: { surface: 'entity', entityId: 'char-1', entityKindId: 'character' },
      threadTitle: 'Обсудить: Тобиас',
      prompt: 'Обсудим персонажа «Тобиас».',
    });

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    await waitFor(() =>
      expect(window.infinity.copilot.createThread).toHaveBeenCalledWith({
        projectId: 'project-1',
        title: 'Обсудить: Тобиас',
        scope: { surface: 'entity', entityId: 'char-1', entityKindId: 'character' },
      }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText('Сообщение соавтору')).toHaveValue(
        'Обсудим персонажа «Тобиас».',
      ),
    );
  });

  it('Ф8: prefill с autoSend создаёт тред с заголовком и сразу отправляет prompt — композер остаётся пустым', async () => {
    installInfinityMock({ threads: [thread()] });
    useCopilotPanelController.getState().open({
      threadTitle: 'Черновик из идеи',
      prompt: 'Разверни идею в черновик истории на 4–6 абзацев: уютная таверна.',
      autoSend: true,
    });

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    await waitFor(() =>
      expect(window.infinity.copilot.createThread).toHaveBeenCalledWith({
        projectId: 'project-1',
        title: 'Черновик из идеи',
      }),
    );
    await waitFor(() =>
      expect(window.infinity.copilot.sendTurn).toHaveBeenCalledWith({
        projectId: 'project-1',
        threadSessionId: 'thread-new',
        content: 'Разверни идею в черновик истории на 4–6 абзацев: уютная таверна.',
      }),
    );
    expect(screen.getByLabelText('Сообщение соавтору')).toHaveValue('');
  });

  it('Ф8: autoSend с уже открытым активным тредом всё равно заводит новый — не сливается в чужой тред', async () => {
    installInfinityMock({ threads: [thread({ id: 'thread-existing', title: 'Тред автора' })] });
    useCopilotPanelController.getState().open({
      threadTitle: 'Черновик из идеи',
      prompt: 'Разверни идею.',
      autoSend: true,
    });

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    await waitFor(() =>
      expect(window.infinity.copilot.createThread).toHaveBeenCalledWith({
        projectId: 'project-1',
        title: 'Черновик из идеи',
      }),
    );
    await waitFor(() =>
      expect(window.infinity.copilot.sendTurn).toHaveBeenCalledWith({
        projectId: 'project-1',
        threadSessionId: 'thread-new',
        content: 'Разверни идею.',
      }),
    );
  });

  it('кнопка «Закрыть тред» переводит выбранный тред в архив с закрытой сводкой', async () => {
    installInfinityMock({ threads: [thread()] });

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    await screen.findByRole('button', { name: 'Закрыть тред' });
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть тред' }));

    await waitFor(() =>
      expect(window.infinity.copilot.closeThread).toHaveBeenCalledWith({
        projectId: 'project-1',
        threadSessionId: 'thread-1',
      }),
    );
    expect(await screen.findByText('Сводка треда.')).toBeInTheDocument();
  });

  it('кнопка «Удалить тред» просит подтверждение и по нему удаляет тред', async () => {
    installInfinityMock({ threads: [thread()] });

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Удалить тред' }));

    // Появляется баннер подтверждения — удаление не происходит без второго клика.
    fireEvent.click(await screen.findByRole('button', { name: 'Удалить безвозвратно' }));

    await waitFor(() =>
      expect(window.infinity.copilot.deleteThread).toHaveBeenCalledWith({
        projectId: 'project-1',
        threadSessionId: 'thread-1',
      }),
    );
    // Единственный тред удалён → селектор показывает «Нет тредов».
    expect(await screen.findByText('Нет тредов')).toBeInTheDocument();
  });

  it('после завершённого хода показывает «Повторить последний ход» и перегенерирует его', async () => {
    installInfinityMock({
      threads: [thread()],
      messages: [
        chatMessage({ id: 'user-1', role: 'user', content: 'Создай злодея' }),
        chatMessage({ id: 'assistant-1', role: 'assistant', status: 'complete', content: 'Готово.' }),
      ],
    });

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Повторить последний ход' }));

    await waitFor(() =>
      expect(window.infinity.copilot.regenerateTurn).toHaveBeenCalledWith({
        projectId: 'project-1',
        threadSessionId: 'thread-1',
        assistantMessageId: 'assistant-1',
      }),
    );
  });

  it('во время выполняющегося хода показывает «Остановить ход» и отменяет ход', async () => {
    installInfinityMock({ threads: [thread()] });

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    // Ждём, пока активный тред подгрузится (listProposals по нему = подписка на стрим готова).
    await waitFor(() => expect(window.infinity.copilot.listProposals).toHaveBeenCalled());

    act(() => {
      emit({
        type: 'started',
        runId: 'run-1',
        projectId: 'project-1',
        sessionId: 'thread-1',
        userMessage: chatMessage({ id: 'user-1', role: 'user' }),
        assistantMessage: chatMessage({ id: 'assistant-1', role: 'assistant', status: 'streaming', content: '' }),
      });
    });

    fireEvent.click(await screen.findByRole('button', { name: /Остановить ход/ }));

    await waitFor(() =>
      expect(window.infinity.copilot.cancelTurn).toHaveBeenCalledWith({
        projectId: 'project-1',
        threadSessionId: 'thread-1',
      }),
    );
  });

  it('футер показывает «модель по умолчанию», когда у обоих chat-key нет выбранной модели', async () => {
    installInfinityMock({ threads: [thread()] });

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    expect(
      await screen.findByText('Диспетчер: модель по умолчанию · Исполнитель: модель по умолчанию'),
    ).toBeInTheDocument();
  });

  it('футер показывает выбранную модель диспетчера через listSettings (без авто-создания строки getSettings)', async () => {
    installInfinityMock({
      threads: [thread()],
      copilotRows: [
        aiChatSettings({
          chatKey: 'copilot-dispatcher',
          providerId: 'provider-1',
          chatModelId: 'model-1',
        }),
      ],
    });
    vi.mocked(window.infinity.models.getProviderSelections).mockResolvedValue(
      providerSelections({
        selectedModels: [
          {
            id: 'model-1',
            providerId: 'provider-1',
            providerModelId: 'model-1-remote',
            name: 'Model One',
            displayName: 'Локальная модель раз',
            modelType: 'chat',
            supportsStreaming: true,
            supportsVision: false,
            supportsEmbeddings: false,
            contextWindow: 8192,
            tokenizerProfile: { kind: 'estimated' },
            createdAt: timestamp,
            updatedAt: timestamp,
          },
        ],
      }),
    );

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    expect(
      await screen.findByText('Диспетчер: Локальная модель раз · Исполнитель: модель по умолчанию'),
    ).toBeInTheDocument();
    expect(window.infinity.projectAiChats.listSettings).toHaveBeenCalledWith({
      projectId: 'project-1',
    });
  });
});

// Подхват хода-сироты (чип task_278201a7): сервер довершает ход после обрыва SSE-клиента
// (ea2a3341), но стрим-события завершения принадлежали оборванному запросу — повторно открытая
// панель видит assistant-сообщение застрявшим в `streaming` и обязана дотащить результат
// перечитыванием треда, а не показывать пустой пузырь вечно.
describe('CopilotPanel: подхват хода-сироты', () => {
  const ORPHAN_SPINNER_TEXT = 'Ход продолжается на сервере — результат появится здесь.';

  beforeEach(() => {
    useCopilotPanelController.setState({ isOpen: false, prefill: null });
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function orphanStreamingMessages(): ChatMessage[] {
    return [
      chatMessage({ id: 'user-1', content: 'Создай шаблон атрибута' }),
      chatMessage({
        id: 'assistant-1',
        role: 'assistant',
        status: 'streaming',
        content: '',
        orderIndex: 1,
      }),
    ];
  }

  it('поллит тред до завершения хода и показывает результат вместе с предложениями', async () => {
    installInfinityMock({ threads: [thread()] });
    // Мок возвращает КОПИЮ бэкинг-массива: та же ссылка молча бэйлаутит setState (готча React 19).
    let messagesBacking: ChatMessage[] = orphanStreamingMessages();
    let proposalsBacking: CopilotProposalDto[] = [];
    vi.mocked(window.infinity.messages.listRecent).mockImplementation(async () => [
      ...messagesBacking,
    ]);
    vi.mocked(window.infinity.copilot.listProposals).mockImplementation(async () => [
      ...proposalsBacking,
    ]);

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    // Сирота обнаружена: спиннер продолжения, композер заблокирован как при собственном ходе.
    expect(screen.getByText(ORPHAN_SPINNER_TEXT)).toBeInTheDocument();
    expect(screen.getByLabelText('Сообщение соавтору')).toBeDisabled();

    // Тик 1: ход всё ещё идёт — поллинг перечитал тред и продолжает цикл.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000);
    });
    expect(screen.getByText(ORPHAN_SPINNER_TEXT)).toBeInTheDocument();

    // Сервер довершил ход: сообщение complete, появилось предложение.
    messagesBacking = [
      chatMessage({ id: 'user-1', content: 'Создай шаблон атрибута' }),
      chatMessage({
        id: 'assistant-1',
        role: 'assistant',
        status: 'complete',
        content: 'Готово: шаблон предложен.',
        orderIndex: 1,
      }),
    ];
    proposalsBacking = [proposal()];

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000);
    });

    expect(screen.getByText('Готово: шаблон предложен.')).toBeInTheDocument();
    expect(screen.queryByText(ORPHAN_SPINNER_TEXT)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Сообщение соавтору')).toBeEnabled();
    expect(screen.getByText('Правка сущности')).toBeInTheDocument();
  });

  it('тред без streaming-сообщений не поллится', async () => {
    installInfinityMock({
      threads: [thread()],
      messages: [chatMessage({ id: 'user-1', content: 'Привет, соавтор' })],
    });

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText('Привет, соавтор')).toBeInTheDocument();
    expect(screen.queryByText(ORPHAN_SPINNER_TEXT)).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000);
    });

    expect(vi.mocked(window.infinity.messages.listRecent)).toHaveBeenCalledTimes(1);
  });

  it('живой ход этой панели сиротой не считается — поллинг не запускается', async () => {
    installInfinityMock({ threads: [thread()], messages: [] });

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    fireEvent.change(screen.getByLabelText('Сообщение соавтору'), {
      target: { value: 'Помоги с антагонистом' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    const listRecentCallsBefore = vi.mocked(window.infinity.messages.listRecent).mock.calls.length;

    act(() => {
      emit({
        type: 'started',
        runId: 'run-1',
        projectId: 'project-1',
        sessionId: 'thread-1',
        userMessage: chatMessage({ id: 'user-new', content: 'Помоги с антагонистом' }),
        assistantMessage: chatMessage({
          id: 'assistant-new',
          role: 'assistant',
          status: 'streaming',
          content: '',
          orderIndex: 1,
        }),
      });
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000);
    });

    expect(vi.mocked(window.infinity.messages.listRecent).mock.calls.length).toBe(
      listRecentCallsBefore,
    );
    expect(screen.queryByText(ORPHAN_SPINNER_TEXT)).not.toBeInTheDocument();
  });
});
