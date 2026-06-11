import { describe, expect, it } from 'vitest';
import {
  getSceneLengthPresentation,
  getStoryChoicePresentation,
  getStoryMessagePresentation,
  getStoryNarratorRetryPresentation,
  getStoryTranscriptEmptyState,
} from '@features/story/session/story-session-play-model';
import type { ChatMessage } from '@features/chat/chat-message-model';
import type { SceneLengthSignals, StoryChoice } from '@features/story/story-session-model';

const timestamp = '2026-05-25T10:00:00.000Z';

function choice(overrides: Partial<StoryChoice> = {}): StoryChoice {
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

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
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

describe('story-session-play-model', () => {
  it('returns transcript empty state copy by loading and read-only state', () => {
    expect(getStoryTranscriptEmptyState({ isLoading: true, isReadOnly: false })).toEqual({
      title: 'Загрузка сцены',
      description: 'Подтягиваем последние ходы и состояние сцены.',
    });
    expect(getStoryTranscriptEmptyState({ isLoading: false, isReadOnly: false })).toEqual({
      title: 'Сцена готова к первому ходу',
      description: 'Начните действие от роли игрока, когда будете готовы.',
    });
    expect(getStoryTranscriptEmptyState({ isLoading: false, isReadOnly: true })).toEqual({
      title: 'Сцена завершена',
      description: 'Ходы сохранены для чтения, а новые действия закрыты.',
    });
  });

  it('returns message labels and status copy', () => {
    expect(getStoryMessagePresentation(message({ role: 'user' }))).toEqual({
      roleLabel: 'Ход игрока',
      statusLabel: null,
    });
    expect(getStoryMessagePresentation(message({ role: 'assistant' }))).toEqual({
      roleLabel: 'Нарратор',
      statusLabel: null,
    });
    expect(getStoryMessagePresentation(message({ role: 'assistant', status: 'error' }))).toEqual({
      roleLabel: 'Нарратор',
      statusLabel: 'Ошибка хода',
    });
  });

  it('returns scene length label, tone, and metrics', () => {
    expect(getSceneLengthPresentation(lengthSignals({ status: 'neutral' }))).toEqual({
      label: 'Сцена в ритме',
      tone: 'success',
      metrics: ['Ходов: 2', 'Слов: 7'],
    });
    expect(getSceneLengthPresentation(lengthSignals({ status: 'watch' }))).toEqual({
      label: 'Близко к цели',
      tone: 'info',
      metrics: ['Ходов: 2', 'Слов: 7'],
    });
    expect(getSceneLengthPresentation(lengthSignals({ status: 'wrap' }))).toEqual({
      label: 'Можно завершать',
      tone: 'warning',
      metrics: ['Ходов: 2', 'Слов: 7'],
    });
  });

  it('returns choice labels, preview, and accessible name', () => {
    expect(
      getStoryChoicePresentation(
        choice({ label: 'Постучать', actionText: 'Я тихо стучу в дверь.' }),
      ),
    ).toEqual({
      label: 'Постучать',
      actionPreview: 'Я тихо стучу в дверь.',
      ariaLabel: 'Выбрать вариант: Постучать',
    });
  });

  it('allows retry for the latest editable failed narrator turn', () => {
    expect(
      getStoryNarratorRetryPresentation({
        hasLaterMessages: false,
        isReadOnly: false,
        message: message({ role: 'assistant', status: 'error' }),
        retryPendingForMessageId: null,
      }),
    ).toEqual({
      canRetry: true,
      label: 'Повторить ход',
      ariaLabel: 'Повторить ход нарратора',
    });
  });

  it('returns pending retry copy for the matching message', () => {
    expect(
      getStoryNarratorRetryPresentation({
        hasLaterMessages: false,
        isReadOnly: false,
        message: message({ id: 'assistant-pending', role: 'assistant', status: 'error' }),
        retryPendingForMessageId: 'assistant-pending',
      }),
    ).toEqual({
      canRetry: false,
      label: 'Повторяем...',
      ariaLabel: 'Повторяем ход нарратора',
    });
  });

  it('does not allow retry for user messages', () => {
    expect(
      getStoryNarratorRetryPresentation({
        hasLaterMessages: false,
        isReadOnly: false,
        message: message({ role: 'user', status: 'error' }),
        retryPendingForMessageId: null,
      }),
    ).toEqual({
      canRetry: false,
      label: 'Повторить ход',
      ariaLabel: 'Повторить ход нарратора',
    });
  });

  it('does not allow retry for completed narrator turns', () => {
    expect(
      getStoryNarratorRetryPresentation({
        hasLaterMessages: false,
        isReadOnly: false,
        message: message({ role: 'assistant', status: 'complete' }),
        retryPendingForMessageId: null,
      }),
    ).toEqual({
      canRetry: false,
      label: 'Повторить ход',
      ariaLabel: 'Повторить ход нарратора',
    });
  });

  it('does not allow retry for older failed narrator turns', () => {
    expect(
      getStoryNarratorRetryPresentation({
        hasLaterMessages: true,
        isReadOnly: false,
        message: message({ role: 'assistant', status: 'error' }),
        retryPendingForMessageId: null,
      }),
    ).toEqual({
      canRetry: false,
      label: 'Повторить ход',
      ariaLabel: 'Повторить ход нарратора',
    });
  });

  it('does not allow retry for read-only failed narrator turns', () => {
    expect(
      getStoryNarratorRetryPresentation({
        hasLaterMessages: false,
        isReadOnly: true,
        message: message({ role: 'assistant', status: 'error' }),
        retryPendingForMessageId: null,
      }),
    ).toEqual({
      canRetry: false,
      label: 'Повторить ход',
      ariaLabel: 'Повторить ход нарратора',
    });
  });
});
