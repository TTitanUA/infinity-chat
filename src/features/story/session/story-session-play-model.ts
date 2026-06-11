import type { ChatMessage } from '@features/chat/chat-message-model';
import type { SceneLengthSignals, StoryChoice } from '../story-session-model';

export type StoryTranscriptEmptyState = {
  readonly title: string;
  readonly description: string;
};

export type StoryMessagePresentation = {
  readonly roleLabel: string;
  readonly statusLabel: string | null;
};

export type SceneLengthPresentation = {
  readonly label: string;
  readonly tone: 'info' | 'success' | 'warning';
  readonly metrics: readonly string[];
};

export type StoryChoicePresentation = {
  readonly label: string;
  readonly actionPreview: string;
  readonly ariaLabel: string;
};

export type StoryNarratorRetryPresentation = {
  readonly canRetry: boolean;
  readonly label: string;
  readonly ariaLabel: string;
};

type StoryTranscriptEmptyStateInput = {
  readonly isLoading: boolean;
  readonly isReadOnly: boolean;
};

type StoryNarratorRetryPresentationInput = {
  readonly hasLaterMessages: boolean;
  readonly isReadOnly: boolean;
  readonly message: ChatMessage;
  readonly retryPendingForMessageId: string | null;
};

export function getStoryTranscriptEmptyState(
  input: StoryTranscriptEmptyStateInput,
): StoryTranscriptEmptyState {
  if (input.isLoading) {
    return {
      title: 'Загрузка сцены',
      description: 'Подтягиваем последние ходы и состояние сцены.',
    };
  }

  if (input.isReadOnly) {
    return {
      title: 'Сцена завершена',
      description: 'Ходы сохранены для чтения, а новые действия закрыты.',
    };
  }

  return {
    title: 'Сцена готова к первому ходу',
    description: 'Начните действие от роли игрока, когда будете готовы.',
  };
}

export function getStoryMessagePresentation(message: ChatMessage): StoryMessagePresentation {
  return {
    roleLabel: message.role === 'user' ? 'Ход игрока' : 'Нарратор',
    statusLabel: message.status === 'error' ? 'Ошибка хода' : null,
  };
}

export function getSceneLengthPresentation(signals: SceneLengthSignals): SceneLengthPresentation {
  const statusPresentation: Record<
    SceneLengthSignals['status'],
    Pick<SceneLengthPresentation, 'label' | 'tone'>
  > = {
    neutral: { label: 'Сцена в ритме', tone: 'success' },
    watch: { label: 'Близко к цели', tone: 'info' },
    wrap: { label: 'Можно завершать', tone: 'warning' },
  };

  return {
    ...statusPresentation[signals.status],
    metrics: [`Ходов: ${signals.userTurnCount}`, `Слов: ${signals.assistantWordCount}`],
  };
}

export function getStoryChoicePresentation(choice: StoryChoice): StoryChoicePresentation {
  const label = choice.label.trim() || 'Вариант действия';
  const actionPreview = choice.actionText.trim();

  return {
    label,
    actionPreview,
    ariaLabel: `Выбрать вариант: ${label}`,
  };
}

export function getStoryNarratorRetryPresentation(
  input: StoryNarratorRetryPresentationInput,
): StoryNarratorRetryPresentation {
  if (input.retryPendingForMessageId === input.message.id) {
    return {
      canRetry: false,
      label: 'Повторяем...',
      ariaLabel: 'Повторяем ход нарратора',
    };
  }

  return {
    canRetry:
      input.message.role === 'assistant' &&
      input.message.status === 'error' &&
      !input.hasLaterMessages &&
      !input.isReadOnly,
    label: 'Повторить ход',
    ariaLabel: 'Повторить ход нарратора',
  };
}
