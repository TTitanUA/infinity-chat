import { fireEvent, render, screen, within } from '@testing-library/react';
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
        onRetryNarratorTurn={onRetryNarratorTurn}
        onSelectChoice={onSelectChoice}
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
        onRetryNarratorTurn={onRetryNarratorTurn}
        onSelectChoice={vi.fn()}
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
        onRetryNarratorTurn={vi.fn()}
        onSelectChoice={vi.fn()}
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
        onRetryNarratorTurn={onRetryNarratorTurn}
        onSelectChoice={vi.fn()}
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
        onRetryNarratorTurn={vi.fn()}
        onSelectChoice={onSelectChoice}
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
      onRetryNarratorTurn: vi.fn(),
      onSelectChoice: vi.fn(),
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

  it('renders the scene length indicator labels and metrics', () => {
    render(<StorySessionLengthIndicator signals={lengthSignals()} />);

    expect(screen.getByText('Близко к цели')).toBeInTheDocument();
    expect(screen.getByText('Ходов: 2')).toBeInTheDocument();
    expect(screen.getByText('Слов: 7')).toBeInTheDocument();
    expect(screen.queryByText('Дельт: 1')).not.toBeInTheDocument();
  });
});
