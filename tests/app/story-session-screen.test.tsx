import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { useUiStore } from '@app/state';
import { StorySessionScreen } from '@features/story';
import type { IpcResponse, StoryStreamEvent } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

type Message = IpcResponse<'messages:listRecent'>[number];
type MessagePage = IpcResponse<'messages:listPage'>;
type MessageTrace = NonNullable<IpcResponse<'messageTraces:get'>>;
type Session = NonNullable<IpcResponse<'sessions:get'>>;
type Choice = IpcResponse<'storyRuntime:generateChoices'>['choices'][number];
type StoryContextState = IpcResponse<'storyRuntime:getContextState'>;

const timestamp = '2026-05-25T10:00:00.000Z';
let storyStreamListener: ((event: StoryStreamEvent) => void) | null = null;

function session(overrides: Partial<Session> = {}): Session {
  return {
    id: 'scene-1',
    projectId: 'project-1',
    title: 'Утро на кухне',
    status: 'active',
    settings: {
      story: {
        sessionKind: 'scene',
        phase: 'playing',
        preparationRequired: false,
        sceneSetup: {
          confirmed: true,
          confirmedAt: timestamp,
          location: 'Кухня',
          participants: ['hero', 'anna'],
          npcAgents: [],
          openingSituation: 'Чайник свистит.',
          possibleDevelopments: [],
          softLengthTarget: {
            unit: 'turns',
            value: 2,
            note: '',
          },
          references: {
            fileIds: [],
            memoryItemIds: [],
            storyEntityIds: [],
            storyEventIds: [],
          },
        },
      },
    },
    createdAt: timestamp,
    updatedAt: timestamp,
    lastMessageAt: null,
    ...overrides,
  };
}

function message(overrides: Partial<Message> = {}): Message {
  return {
    id: 'message-1',
    projectId: 'project-1',
    sessionId: 'scene-1',
    orderIndex: 0,
    role: 'assistant',
    status: 'complete',
    content: 'Анна ставит чашку на стол.',
    metadata: {},
    tokenCount: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function choice(overrides: Partial<Choice> = {}): Choice {
  return {
    id: 'choice-1',
    label: 'Постучать',
    actionText: 'Я тихо стучу в дверь.',
    tags: ['careful'],
    risk: null,
    tone: 'quiet',
    mechanicHooks: {},
    rationale: null,
    createdAt: timestamp,
    ...overrides,
  };
}

function page(messages: Message[]): MessagePage {
  return {
    messages,
    pageInfo: {
      oldestOrderIndex: messages[0]?.orderIndex ?? null,
      newestOrderIndex: messages.at(-1)?.orderIndex ?? null,
      hasMoreBefore: false,
      hasMoreAfter: false,
    },
  };
}

function storyContextState(): StoryContextState {
  return {
    model: {
      id: 'model-1',
      displayName: 'Story Model',
      providerModelId: 'story-model',
      source: 'project',
      contextWindow: 8192,
    },
    budget: {
      contextWindow: 8192,
      contextWindowSource: 'model',
      inputBudget: 6963,
      outputHeadroom: 1228,
    },
    usage: {
      estimatedInputTokens: 128,
      ratio: 0.018,
    },
    tokenizer: {
      source: 'estimatedFallback',
      profile: { kind: 'estimated' },
      tokenizer: {
        id: 'estimateMessageTokens',
        family: 'rough-char-div-4-plus-role-overhead',
        version: 1,
      },
    },
    segments: [
      {
        id: 'storyCanon',
        label: 'Story canon',
        tokenEstimate: 32,
        tokenCountBefore: 48,
        tokenCountAfter: 32,
        budget: 64,
        source: 'estimatedFallback',
        included: true,
      },
    ],
    preview: {
      totalInputTokens: 128,
      source: 'estimatedFallback',
      segments: [
        {
          id: 'storyCanon',
          label: 'Story canon',
          tokenEstimate: 32,
          tokenCountBefore: 48,
          tokenCountAfter: 32,
          budget: 64,
          source: 'estimatedFallback',
          included: true,
        },
      ],
      decisions: [
        {
          segmentId: 'storyCanon',
          action: 'trim',
          reason: 'trimmed to fit reservation',
        },
      ],
    },
    lastRun: null,
  };
}

function messageTrace(): MessageTrace {
  return {
    id: 'trace-1',
    projectId: 'project-1',
    sessionId: 'scene-1',
    assistantMessageId: 'assistant-1',
    runId: 'run-trace-1',
    createdAt: timestamp,
    graph: {
      version: 1,
      runId: 'run-trace-1',
      projectId: 'project-1',
      sessionId: 'scene-1',
      assistantMessageId: 'assistant-1',
      createdAt: timestamp,
      nodes: [
        {
          id: 'contextAssembly',
          kind: 'contextAssembly',
          title: 'Story context assembly',
          status: 'success',
          details: {
            segmentCount: 2,
            storyCanon: true,
          },
          payload: {
            segments: [{ id: 'storyCanon', label: 'Story canon' }],
          },
        },
      ],
      edges: [],
    },
  };
}

function renderStory(currentSession = session()) {
  const queryClient = createInfinityQueryClient();

  return render(
    <QueryClientProvider client={queryClient}>
      <StorySessionScreen projectId="project-1" session={currentSession} sessionId="scene-1" />
    </QueryClientProvider>,
  );
}

describe('StorySessionScreen', () => {
  beforeEach(() => {
    useUiStore.getState().resetUiState();
    storyStreamListener = null;
    const messages = [
      message({ id: 'user-1', role: 'user', content: 'Я захожу на кухню.', orderIndex: 0 }),
      message({ id: 'assistant-1', orderIndex: 1 }),
    ];

    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        messages: {
          listPage: vi.fn(async () => page(messages)),
        },
        messageTraces: {
          get: vi.fn(async () => messageTrace()),
        },
        storyRuntime: {
          generateChoices: vi.fn(async () => ({
            assistantMessage: message({
              id: 'assistant-1',
              orderIndex: 1,
              metadata: {
                story: {
                  choices: {
                    sourceAssistantMessageId: 'assistant-1',
                    stateSnapshotId: 'snapshot-choice',
                    generatedAt: timestamp,
                    rawText: 'raw-choice-json',
                    choices: [choice()],
                  },
                },
              },
            }),
            choices: [choice()],
          })),
          onStreamEvent: vi.fn((listener: (event: StoryStreamEvent) => void) => {
            storyStreamListener = listener;
            return () => undefined;
          }),
          getContextState: vi.fn(async () => storyContextState()),
          sendTurn: vi.fn(async (input: IpcResponse<'storyRuntime:sendTurn'>['userMessage']) => ({
            runId: 'run-1',
            userMessage: message({
              id: 'user-2',
              role: 'user',
              content: input.content,
              orderIndex: 2,
            }),
            assistantMessage: message({
              id: 'assistant-2',
              content: 'Нарратор продолжает сцену.',
              orderIndex: 3,
            }),
          })),
        },
        chatRuntime: {
          getContextState: vi.fn(),
          onStreamEvent: vi.fn(),
          sendMessage: vi.fn(),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  it('loads persisted story messages without touching chat runtime', async () => {
    renderStory();

    expect(await screen.findByText('Я захожу на кухню.')).toBeInTheDocument();
    expect(screen.getByText('Анна ставит чашку на стол.')).toBeInTheDocument();
    expect(window.infinity.messages.listPage).toHaveBeenCalledWith({
      sessionId: 'scene-1',
      limit: 50,
    });
    expect(window.infinity.chatRuntime.onStreamEvent).not.toHaveBeenCalled();
    expect(window.infinity.chatRuntime.sendMessage).not.toHaveBeenCalled();
  });

  it('sends a custom player action through story runtime', async () => {
    renderStory();

    fireEvent.change(await screen.findByLabelText('Действие игрока'), {
      target: { value: 'Я спрашиваю, почему Анна не спит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить действие' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.sendTurn).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        content: 'Я спрашиваю, почему Анна не спит.',
      });
    });
  });

  it('merges story stream events into the transcript', async () => {
    renderStory();

    await screen.findByText('Анна ставит чашку на стол.');

    act(() => {
      storyStreamListener?.({
        type: 'delta',
        runId: 'run-1',
        projectId: 'project-1',
        sessionId: 'scene-1',
        assistantMessageId: 'assistant-1',
        delta: 'Новая',
        content: 'Новая проза.',
      });
    });

    expect(await screen.findByText('Новая проза.')).toBeInTheDocument();
  });

  it('generates choices separately and selects one as the next action', async () => {
    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Сгенерировать варианты' }));
    expect(await screen.findByRole('button', { name: 'Постучать' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Постучать' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.generateChoices).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        assistantMessageId: 'assistant-1',
      });
      expect(window.infinity.storyRuntime.sendTurn).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        content: 'Я тихо стучу в дверь.',
        selectedChoiceId: 'choice-1',
      });
    });
  });

  it('only exposes choice generation on the latest completed narrator turn', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([
        message({ id: 'assistant-old', orderIndex: 0, content: 'Старый ответ.' }),
        message({
          id: 'assistant-latest',
          orderIndex: 1,
          content: 'Последний ответ.',
        }),
      ]),
    );

    renderStory();

    await screen.findByText('Последний ответ.');

    expect(screen.getAllByRole('button', { name: 'Сгенерировать варианты' })).toHaveLength(1);
  });

  it('opens turn debug details from hidden mechanics and choices metadata', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([
        message({
          id: 'assistant-debug',
          metadata: {
            story: {
              mechanics: {
                stateBeforeSnapshotId: 'snapshot-before',
                stateAfterSnapshotId: 'snapshot-after',
                deltaId: 'delta-1',
                rejectedChanges: [{ path: 'stats.energy', reason: 'out of range' }],
                extractionRawText: '{"debug":true}',
              },
              choices: {
                sourceAssistantMessageId: 'assistant-debug',
                stateSnapshotId: 'snapshot-choice',
                generatedAt: timestamp,
                rawText: 'raw-choice-json',
                choices: [choice()],
              },
              characterAgents: {
                runs: [
                  {
                    runId: 'agent-run-1',
                    entityId: 'character-anna',
                    displayName: 'Анна',
                    status: 'ok',
                    publicIntent: 'Offer tea without explaining why.',
                    speech: 'Хочешь чаю?',
                    action: 'подвигает чашку',
                    visibleEmotion: 'осторожная забота',
                    publicConstraints: ['не раскрывать письмо'],
                  },
                ],
              },
            },
          },
        }),
      ]),
    );

    renderStory();
    fireEvent.click(await screen.findByRole('button', { name: 'Детали хода' }));

    expect(screen.getByRole('dialog', { name: 'Детали хода' })).toBeInTheDocument();
    expect(screen.getByText('snapshot-before')).toBeInTheDocument();
    expect(screen.getByText('snapshot-after')).toBeInTheDocument();
    expect(screen.getByText('delta-1')).toBeInTheDocument();
    expect(screen.getByText(/out of range/u)).toBeInTheDocument();
    expect(screen.getByText(/Я тихо стучу в дверь/u)).toBeInTheDocument();
    expect(screen.getByText(/snapshot-choice/u)).toBeInTheDocument();
    expect(screen.getByText(/raw-choice-json/u)).toBeInTheDocument();
    expect(screen.getByText(/careful/u)).toBeInTheDocument();
    expect(screen.getByText(/Offer tea without explaining why/u)).toBeInTheDocument();
    expect(screen.queryByText(/SECRET_AGENT_NOTE/u)).not.toBeInTheDocument();
  });

  it('renders completed scenes as read-only', async () => {
    renderStory(
      session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
          },
        },
      }),
    );

    expect(await screen.findByText('Сцена завершена')).toBeInTheDocument();
    expect(screen.getByLabelText('Действие игрока')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Отправить действие' })).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: 'Сгенерировать варианты' }),
    ).not.toBeInTheDocument();
  });

  it('opens the story codex drawer from the header', async () => {
    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Открыть кодекс' }));

    expect(useUiStore.getState().activeOverlay).toBe('storyCodex');
  });

  it('opens story context and trace diagnostics without touching chat context state', async () => {
    renderStory();

    const contextButton = await screen.findByRole('button', { name: /Контекст сцены: 2%/i });

    expect(window.infinity.storyRuntime.getContextState).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'scene-1',
    });
    expect(window.infinity.chatRuntime.getContextState).not.toHaveBeenCalled();

    fireEvent.click(contextButton);
    const contextDialog = await screen.findByRole('dialog', { name: 'Контекст сессии' });

    expect(within(contextDialog).getAllByText('Story canon').length).toBeGreaterThan(0);

    const assistantRow = (await screen.findAllByRole('article'))[1] as HTMLElement;
    fireEvent.click(within(assistantRow).getByRole('button', { name: 'Открыть трейс ответа' }));

    const traceDialog = await screen.findByRole('dialog', { name: 'Трейс ответа' });

    expect(await within(traceDialog).findByText('Story context assembly')).toBeInTheDocument();
    expect(window.infinity.messageTraces.get).toHaveBeenCalledWith({
      assistantMessageId: 'assistant-1',
      sessionId: 'scene-1',
    });
  });
});
