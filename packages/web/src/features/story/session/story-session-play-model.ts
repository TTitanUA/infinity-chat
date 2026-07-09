import type { ChatMessage } from '@features/chat/chat-message-model';
import type { SceneLengthSignals, StoryChoice } from '../story-session-model';

export type StoryTranscriptEmptyState = {
  readonly title: string;
  readonly description: string;
};

export type StoryMessagePresentation = {
  readonly content: string;
  readonly isPendingPlaceholder: boolean;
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

export type StoryChoiceGenerationActionPresentation = {
  readonly icon: 'refresh' | 'sparkles';
  readonly isPending: boolean;
  readonly label: string;
};

export type StoryNarratorRetryPresentation = {
  readonly canRetry: boolean;
  readonly label: string;
  readonly ariaLabel: string;
};

export type StoryNarratorRegeneratePresentation = {
  readonly canRegenerate: boolean;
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

type StoryNarratorRegeneratePresentationInput = {
  readonly hasLaterMessages: boolean;
  readonly isReadOnly: boolean;
  readonly latestAssistantId: string | null;
  readonly message: ChatMessage;
  readonly regeneratePendingForMessageId: string | null;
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
  const isPendingPlaceholder =
    message.role === 'assistant' &&
    message.status === 'streaming' &&
    message.content.trim().length === 0;

  return {
    content: isPendingPlaceholder ? 'Нарратор готовит ответ...' : message.content,
    isPendingPlaceholder,
    roleLabel: message.role === 'user' ? 'Ход игрока' : 'Нарратор',
    statusLabel:
      message.status === 'error'
        ? 'Ошибка хода'
        : isPendingPlaceholder
          ? 'Пишет ответ'
          : null,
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

  // Fix 3: пока старые страницы не догружены, числа — нижняя граница (суффикс «+»), а не факт.
  const partial = signals.isPartialCount ? '+' : '';

  return {
    ...statusPresentation[signals.status],
    metrics: [
      `Ходов: ${signals.userTurnCount}${partial}`,
      `Слов: ${signals.assistantWordCount}${partial}`,
    ],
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

export function getStoryChoiceGenerationActionPresentation(input: {
  readonly hasChoices: boolean;
  readonly isPending: boolean;
}): StoryChoiceGenerationActionPresentation {
  if (input.isPending) {
    return {
      icon: 'refresh',
      isPending: true,
      label: input.hasChoices ? 'Обновляем варианты...' : 'Генерируем варианты...',
    };
  }

  return {
    icon: input.hasChoices ? 'refresh' : 'sparkles',
    isPending: false,
    label: input.hasChoices ? 'Обновить варианты' : 'Сгенерировать варианты',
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

export function getStoryNarratorRegeneratePresentation(
  input: StoryNarratorRegeneratePresentationInput,
): StoryNarratorRegeneratePresentation {
  if (input.regeneratePendingForMessageId === input.message.id) {
    return {
      canRegenerate: false,
      label: 'Перегенерируем...',
      ariaLabel: 'Перегенерируем ответ',
    };
  }

  return {
    canRegenerate:
      input.message.role === 'assistant' &&
      input.message.status === 'complete' &&
      !input.hasLaterMessages &&
      !input.isReadOnly &&
      input.message.id === input.latestAssistantId,
    label: 'Перегенерировать ответ',
    ariaLabel: 'Перегенерировать ответ',
  };
}
