import { fireEvent, render, screen, within } from '@testing-library/react';
import type { JSX } from 'react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import {
  StorySessionLengthIndicator,
  StorySessionTranscript,
} from '@features/story/session/StorySessionTranscript';
import type { IpcResponse } from '@shared/ipc';
import type { SceneLengthSignals } from '@features/story/story-session-model';

type Message = IpcResponse<'messages:listRecent'>[number];
type Choice = IpcResponse<'storyRuntime:generateChoices'>['choices'][number];

const timestamp = '2026-05-25T10:00:00.000Z';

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

function message(overrides: Partial<Message> = {}): Message {
  return {
    id: 'assistant-1',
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

function setScrollMetrics(
  element: HTMLElement,
  metrics: { readonly scrollHeight: number; readonly clientHeight: number; readonly scrollTop: number },
): void {
  Object.defineProperty(element, 'scrollHeight', {
    configurable: true,
    value: metrics.scrollHeight,
  });
  Object.defineProperty(element, 'clientHeight', {
    configurable: true,
    value: metrics.clientHeight,
  });
  Object.defineProperty(element, 'scrollTop', {
    configurable: true,
    writable: true,
    value: metrics.scrollTop,
  });
}

function lengthSignals(overrides: Partial<SceneLengthSignals> = {}): SceneLengthSignals {
  return {
    assistantCharCount: 42,
    assistantWordCount: 7,
    durationMinutes: 3,
    stateDeltaCount: 1,
    status: 'watch',
    targetUnit: 'turns',
    targetValue: 2,
    userTurnCount: 2,
    ...overrides,
  };
}

describe('StorySessionTranscript', () => {
  it('renders transcript controls while emitting message and choice callbacks', () => {
    const onGenerateChoices = vi.fn();
    const onOpenDebug = vi.fn();
    const onOpenTrace = vi.fn();
    const onRegenerateNarratorTurn = vi.fn();
    const onRetryNarratorTurn = vi.fn();
    const onSelectChoice = vi.fn();
    const offeredChoice = choice();
    const olderAssistant = message({
      id: 'assistant-older',
      content: 'Анна ждет ответа.',
      orderIndex: 1,
    });
    const latestAssistant = message({
      id: 'assistant-latest',
      content: 'Нарратор оставляет паузу.',
      orderIndex: 2,
      metadata: {
        story: {
          choices: {
            sourceAssistantMessageId: 'assistant-latest',
            stateSnapshotId: 'snapshot-choice',
            generatedAt: timestamp,
            rawText: 'raw-choice-json',
            choices: [offeredChoice],
          },
        },
      },
    });

    render(
      <StorySessionTranscript
        choicePendingForMessageId={null}
        isLoading={false}
        isReadOnly={false}
        latestAssistantId="assistant-latest"
        messages={[
          message({
            id: 'user-1',
            role: 'user',
            content: 'Я захожу на кухню.',
            orderIndex: 0,
          }),
          olderAssistant,
          latestAssistant,
        ]}
        onGenerateChoices={onGenerateChoices}
        onOpenDebug={onOpenDebug}
        onOpenTrace={onOpenTrace}
        onRegenerateNarratorTurn={onRegenerateNarratorTurn}
        onRetryNarratorTurn={onRetryNarratorTurn}
        onSelectChoice={onSelectChoice}
        regeneratePendingForMessageId={null}
        retryPendingForMessageId={null}
      />,
    );

    expect(screen.getByText('Ход игрока')).toBeInTheDocument();
    expect(screen.getAllByText('Нарратор')).toHaveLength(2);
    expect(screen.getByText('Я захожу на кухню.')).toBeInTheDocument();
    expect(screen.getByText('Анна ждет ответа.')).toBeInTheDocument();
    expect(screen.getByText('Нарратор оставляет паузу.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Варианты действия' })).toBeInTheDocument();
    expect(screen.getByText('Я тихо стучу в дверь.')).toBeInTheDocument();
    const articles = screen.getAllByRole('article');
    const latestArticle = articles.at(-1);

    expect(latestArticle).toBeDefined();

    fireEvent.click(
      within(latestArticle as HTMLElement).getByRole('button', { name: 'Детали хода' }),
    );
    fireEvent.click(
      within(latestArticle as HTMLElement).getByRole('button', {
        name: 'Обновить варианты',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать вариант: Постучать' }));

    expect(onOpenDebug).toHaveBeenCalledWith(latestAssistant);
    expect(onGenerateChoices).toHaveBeenCalledWith(latestAssistant);
    expect(onSelectChoice).toHaveBeenCalledWith(offeredChoice);
  });

  it('renders regenerate action only for the latest completed narrator turn', () => {
    const onRegenerateNarratorTurn = vi.fn();
    const olderAssistant = message({
      id: 'assistant-older',
      content: 'Старый ответ.',
      orderIndex: 1,
    });
    const latestAssistant = message({
      id: 'assistant-latest',
      content: 'Последний ответ.',
      orderIndex: 2,
    });

    render(
      <StorySessionTranscript
        choicePendingForMessageId={null}
        isLoading={false}
        isReadOnly={false}
        latestAssistantId="assistant-latest"
        messages={[olderAssistant, latestAssistant]}
        onGenerateChoices={vi.fn()}
        onOpenDebug={vi.fn()}
        onOpenTrace={vi.fn()}
        onRegenerateNarratorTurn={onRegenerateNarratorTurn}
        onRetryNarratorTurn={vi.fn()}
        onSelectChoice={vi.fn()}
        regeneratePendingForMessageId={null}
        retryPendingForMessageId={null}
      />,
    );

    const [olderArticle, latestArticle] = screen.getAllByRole('article');

    expect(olderArticle).toBeDefined();
    expect(latestArticle).toBeDefined();
    expect(
      within(olderArticle as HTMLElement).queryByRole('button', {
        name: 'Перегенерировать ответ',
      }),
    ).not.toBeInTheDocument();

    const regenerateButton = within(latestArticle as HTMLElement).getByRole('button', {
      name: 'Перегенерировать ответ',
    });

    fireEvent.click(regenerateButton);
    expect(onRegenerateNarratorTurn).toHaveBeenCalledWith(latestAssistant);
  });

  it('shows pending choice generation copy for new and existing variants', () => {
    const offeredChoice = choice();
    const assistantWithoutChoices = message({
      id: 'assistant-without-choices',
      content: 'Нарратор оставляет паузу.',
    });
    const assistantWithChoices = message({
      id: 'assistant-with-choices',
      content: 'Нарратор оставляет паузу.',
      metadata: {
        story: {
          choices: {
            sourceAssistantMessageId: 'assistant-with-choices',
            stateSnapshotId: 'snapshot-choice',
            generatedAt: timestamp,
            rawText: 'raw-choice-json',
            choices: [offeredChoice],
          },
        },
      },
    });
    const callbacks = {
      onGenerateChoices: vi.fn(),
      onOpenDebug: vi.fn(),
      onOpenTrace: vi.fn(),
      onRegenerateNarratorTurn: vi.fn(),
      onRetryNarratorTurn: vi.fn(),
      onSelectChoice: vi.fn(),
      regeneratePendingForMessageId: null,
      retryPendingForMessageId: null,
    };

    const { rerender } = render(
      <StorySessionTranscript
        choicePendingForMessageId="assistant-without-choices"
        isLoading={false}
        isReadOnly={false}
        latestAssistantId="assistant-without-choices"
        messages={[assistantWithoutChoices]}
        {...callbacks}
      />,
    );

    const generatePendingButton = screen.getByRole('button', {
      name: 'Генерируем варианты...',
    });

    expect(generatePendingButton).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Сгенерировать варианты' })).not.toBeInTheDocument();

    rerender(
      <StorySessionTranscript
        choicePendingForMessageId="assistant-with-choices"
        isLoading={false}
        isReadOnly={false}
        latestAssistantId="assistant-with-choices"
        messages={[assistantWithChoices]}
        {...callbacks}
      />,
    );

    const refreshPendingButton = screen.getByRole('button', {
      name: 'Обновляем варианты...',
    });

    expect(refreshPendingButton).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Обновить варианты' })).not.toBeInTheDocument();
  });

  it('renders a retry action for the latest failed narrator turn', () => {
    const onRetryNarratorTurn = vi.fn();
    const failedAssistant = message({
      id: 'assistant-failed',
      status: 'error',
      content: 'Не удалось продолжить сцену.',
      orderIndex: 1,
    });

    render(
      <StorySessionTranscript
        choicePendingForMessageId={null}
        isLoading={false}
        isReadOnly={false}
        latestAssistantId="assistant-failed"
        messages={[
          message({
            id: 'user-1',
            role: 'user',
            content: 'Я открываю дверь.',
            orderIndex: 0,
          }),
          failedAssistant,
        ]}
        onGenerateChoices={vi.fn()}
        onOpenDebug={vi.fn()}
        onOpenTrace={vi.fn()}
        onRegenerateNarratorTurn={vi.fn()}
        onRetryNarratorTurn={onRetryNarratorTurn}
        onSelectChoice={vi.fn()}
        regeneratePendingForMessageId={null}
        retryPendingForMessageId={null}
      />,
    );

    const retryButton = screen.getByRole('button', { name: 'Повторить ход нарратора' });

    expect(
      screen.queryByRole('button', { name: 'Сгенерировать варианты' }),
    ).not.toBeInTheDocument();
    fireEvent.click(retryButton);
    expect(onRetryNarratorTurn).toHaveBeenCalledWith(failedAssistant);
  });

  it('does not render a retry action for older failed narrator turns', () => {
    const failedAssistant = message({
      id: 'assistant-failed',
      status: 'error',
      content: 'Не удалось продолжить сцену.',
      orderIndex: 1,
    });

    render(
      <StorySessionTranscript
        choicePendingForMessageId={null}
        isLoading={false}
        isReadOnly={false}
        latestAssistantId="assistant-latest"
        messages={[
          failedAssistant,
          message({
            id: 'assistant-latest',
            content: 'Сцена уже продолжилась.',
            orderIndex: 2,
          }),
        ]}
        onGenerateChoices={vi.fn()}
        onOpenDebug={vi.fn()}
        onOpenTrace={vi.fn()}
        onRegenerateNarratorTurn={vi.fn()}
        onRetryNarratorTurn={vi.fn()}
        onSelectChoice={vi.fn()}
        regeneratePendingForMessageId={null}
        retryPendingForMessageId={null}
      />,
    );

    expect(
      screen.queryByRole('button', { name: 'Повторить ход нарратора' }),
    ).not.toBeInTheDocument();
  });

  it('renders a disabled pending retry action for the matching narrator turn', () => {
    const onRetryNarratorTurn = vi.fn();
    const failedAssistant = message({
      id: 'assistant-failed',
      status: 'error',
      content: 'Не удалось продолжить сцену.',
      orderIndex: 1,
    });

    render(
      <StorySessionTranscript
        choicePendingForMessageId={null}
        isLoading={false}
        isReadOnly={false}
        latestAssistantId="assistant-failed"
        messages={[failedAssistant]}
        onGenerateChoices={vi.fn()}
        onOpenDebug={vi.fn()}
        onOpenTrace={vi.fn()}
        onRegenerateNarratorTurn={vi.fn()}
        onRetryNarratorTurn={onRetryNarratorTurn}
        onSelectChoice={vi.fn()}
        regeneratePendingForMessageId={null}
        retryPendingForMessageId="assistant-failed"
      />,
    );

    const pendingButton = screen.getByRole('button', { name: 'Повторяем ход нарратора' });

    expect(pendingButton).toBeDisabled();
    expect(pendingButton).toHaveTextContent('Повторяем...');
    fireEvent.click(pendingButton);
    expect(onRetryNarratorTurn).not.toHaveBeenCalled();
  });

  it('keeps choices from older narrator turns visible but not selectable', () => {
    const onSelectChoice = vi.fn();
    const staleChoice = choice({ label: 'Осмотреть кухню' });

    render(
      <StorySessionTranscript
        choicePendingForMessageId={null}
        isLoading={false}
        isReadOnly={false}
        latestAssistantId="assistant-latest"
        messages={[
          message({
            id: 'assistant-older',
            content: 'Анна ждет ответа.',
            orderIndex: 1,
            metadata: {
              story: {
                choices: {
                  sourceAssistantMessageId: 'assistant-older',
                  stateSnapshotId: 'snapshot-choice',
                  generatedAt: timestamp,
                  rawText: 'raw-choice-json',
                  choices: [staleChoice],
                },
              },
            },
          }),
          message({
            id: 'assistant-latest',
            content: 'Нарратор оставляет паузу.',
            orderIndex: 2,
          }),
        ]}
        onGenerateChoices={vi.fn()}
        onOpenDebug={vi.fn()}
        onOpenTrace={vi.fn()}
        onRegenerateNarratorTurn={vi.fn()}
        onRetryNarratorTurn={vi.fn()}
        onSelectChoice={onSelectChoice}
        regeneratePendingForMessageId={null}
        retryPendingForMessageId={null}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Варианты прошлого хода' })).toBeInTheDocument();
    const staleButton = screen.getByRole('button', {
      name: 'Вариант прошлого хода: Осмотреть кухню',
    });

    expect(staleButton).toBeDisabled();
    fireEvent.click(staleButton);
    expect(onSelectChoice).not.toHaveBeenCalled();
  });

  it('renders loading, empty, and read-only states without exposing write actions', () => {
    const callbacks = {
      onGenerateChoices: vi.fn(),
      onOpenDebug: vi.fn(),
      onOpenTrace: vi.fn(),
      onRegenerateNarratorTurn: vi.fn(),
      onRetryNarratorTurn: vi.fn(),
      onSelectChoice: vi.fn(),
      regeneratePendingForMessageId: null,
      retryPendingForMessageId: null,
    };
    const { rerender } = render(
      <StorySessionTranscript
        choicePendingForMessageId={null}
        isLoading={true}
        isReadOnly={false}
        latestAssistantId={null}
        messages={[]}
        {...callbacks}
      />,
    );

    expect(screen.getByText('Загрузка сцены')).toBeInTheDocument();
    expect(screen.getByText('Подтягиваем последние ходы и состояние сцены.')).toBeInTheDocument();

    rerender(
      <StorySessionTranscript
        choicePendingForMessageId={null}
        isLoading={false}
        isReadOnly={false}
        latestAssistantId={null}
        messages={[]}
        {...callbacks}
      />,
    );

    expect(screen.getByText('Сцена готова к первому ходу')).toBeInTheDocument();
    expect(
      screen.getByText('Начните действие от роли игрока, когда будете готовы.'),
    ).toBeInTheDocument();

    rerender(
      <StorySessionTranscript
        choicePendingForMessageId={null}
        isLoading={false}
        isReadOnly={true}
        latestAssistantId={null}
        messages={[]}
        {...callbacks}
      />,
    );

    expect(
      screen.getByText('Ходы сохранены для чтения, а новые действия закрыты.'),
    ).toBeInTheDocument();

    rerender(
      <StorySessionTranscript
        choicePendingForMessageId={null}
        isLoading={false}
        isReadOnly={true}
        latestAssistantId="assistant-readonly"
        messages={[
          message({
            id: 'assistant-readonly',
            metadata: {
              story: {
                choices: {
                  sourceAssistantMessageId: 'assistant-readonly',
                  stateSnapshotId: 'snapshot-choice',
                  generatedAt: timestamp,
                  rawText: 'raw-choice-json',
                  choices: [choice()],
                },
              },
            },
          }),
        ]}
        {...callbacks}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Обновить варианты' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Сохраненный вариант: Постучать' })).toBeDisabled();
  });

  it('keeps the transcript pinned to the bottom only while the user is at the bottom', () => {
    const scrollTo = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
      configurable: true,
      value: scrollTo,
    });

    const callbacks = {
      onGenerateChoices: vi.fn(),
      onOpenDebug: vi.fn(),
      onOpenTrace: vi.fn(),
      onRegenerateNarratorTurn: vi.fn(),
      onRetryNarratorTurn: vi.fn(),
      onSelectChoice: vi.fn(),
      regeneratePendingForMessageId: null,
      retryPendingForMessageId: null,
    };
    const transcript = (messages: Message[]): JSX.Element => (
      <StorySessionTranscript
        choicePendingForMessageId={null}
        isLoading={false}
        isReadOnly={false}
        latestAssistantId={messages.at(-1)?.id ?? null}
        messages={messages}
        {...callbacks}
      />
    );
    const turns = Array.from({ length: 4 }, (_, index) =>
      message({ id: `turn-${index}`, content: `Ход ${index}`, orderIndex: index }),
    );

    const { rerender } = render(transcript(turns.slice(0, 1)));

    expect(scrollTo).toHaveBeenCalled();
    const scroller = screen.getByTestId('story-session-transcript');

    scrollTo.mockClear();
    rerender(transcript(turns.slice(0, 2)));
    expect(scrollTo).toHaveBeenCalled();

    setScrollMetrics(scroller, { scrollHeight: 1000, clientHeight: 300, scrollTop: 0 });
    fireEvent.scroll(scroller);
    scrollTo.mockClear();
    rerender(transcript(turns.slice(0, 3)));
    expect(scrollTo).not.toHaveBeenCalled();

    setScrollMetrics(scroller, { scrollHeight: 1000, clientHeight: 300, scrollTop: 700 });
    fireEvent.scroll(scroller);
    scrollTo.mockClear();
    rerender(transcript(turns));
    expect(scrollTo).toHaveBeenCalled();

    delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  });

  it('renders the scene length indicator labels and metrics', () => {
    render(<StorySessionLengthIndicator signals={lengthSignals()} />);

    expect(screen.getByText('Близко к цели')).toBeInTheDocument();
    expect(screen.getByText('Ходов: 2')).toBeInTheDocument();
    expect(screen.getByText('Слов: 7')).toBeInTheDocument();
    expect(screen.queryByText('Дельт: 1')).not.toBeInTheDocument();
  });
});
