import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
    visibility: 'user-visible',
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

  it('клик «Принять» зовёт applyProposal и переводит карточку в приглушённый статус', async () => {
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
    // Решённые карточки сворачиваются за тогл — статус виден после раскрытия «Решённые (N)».
    fireEvent.click(await screen.findByRole('button', { name: /Решённые \(1\)/u }));
    expect(await screen.findByText('Принято')).toBeInTheDocument();
  });

  it('клик «Отклонить» зовёт rejectProposal', async () => {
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
    fireEvent.click(await screen.findByRole('button', { name: /Решённые \(1\)/u }));
    expect(await screen.findByText('Отклонено')).toBeInTheDocument();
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
      scope: { type: 'entity', id: 'char-1' },
      threadTitle: 'Обсудить: Тобиас',
      prompt: 'Обсудим персонажа «Тобиас».',
    });

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    await waitFor(() =>
      expect(window.infinity.copilot.createThread).toHaveBeenCalledWith({
        projectId: 'project-1',
        title: 'Обсудить: Тобиас',
        scope: { type: 'entity', id: 'char-1' },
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

  it('футер показывает «модель проекта», когда у обоих chat-key нет выбранной модели', async () => {
    installInfinityMock({ threads: [thread()] });

    render(<CopilotPanel onClose={vi.fn()} projectId="project-1" />);

    expect(await screen.findByText('Диспетчер: модель проекта · Исполнитель: модель проекта')).toBeInTheDocument();
  });
});
