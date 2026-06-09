import { describe, expect, it } from 'vitest';
import { getStoryChoiceGroupPresentation } from '@features/story/session/story-session-choice-lifecycle-model';
import type { StoryChoice } from '@features/story/story-session-model';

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

describe('story-session-choice-lifecycle-model', () => {
  it('marks latest completed assistant choices as current and selectable', () => {
    const presentation = getStoryChoiceGroupPresentation({
      choices: [choice({ label: '  Постучать  ', actionText: '  Я тихо стучу в дверь.  ' })],
      hasLaterMessages: false,
      isReadOnly: false,
      latestAssistantId: 'assistant-latest',
      messageId: 'assistant-latest',
      messageStatus: 'complete',
    });

    expect(presentation).toEqual({
      state: 'current',
      title: 'Варианты действия',
      ariaLabel: 'Варианты действия',
      isSelectable: true,
      choices: [
        {
          id: 'choice-1',
          label: 'Постучать',
          actionPreview: 'Я тихо стучу в дверь.',
          ariaLabel: 'Выбрать вариант: Постучать',
          isSelectable: true,
        },
      ],
    });
  });

  it('marks older assistant choices as stale and not selectable', () => {
    const presentation = getStoryChoiceGroupPresentation({
      choices: [choice({ label: '  Осмотреть кухню  ' })],
      hasLaterMessages: true,
      isReadOnly: false,
      latestAssistantId: 'assistant-latest',
      messageId: 'assistant-older',
      messageStatus: 'complete',
    });

    expect(presentation).toEqual({
      state: 'stale',
      title: 'Варианты прошлого хода',
      ariaLabel: 'Варианты прошлого хода',
      isSelectable: false,
      choices: [
        {
          id: 'choice-1',
          label: 'Осмотреть кухню',
          actionPreview: 'Я тихо стучу в дверь.',
          ariaLabel: 'Вариант прошлого хода: Осмотреть кухню',
          isSelectable: false,
        },
      ],
    });
  });

  it('marks choices stale when any later turn exists after their narrator beat', () => {
    const presentation = getStoryChoiceGroupPresentation({
      choices: [choice()],
      hasLaterMessages: true,
      isReadOnly: false,
      latestAssistantId: 'assistant-latest',
      messageId: 'assistant-latest',
      messageStatus: 'complete',
    });

    expect(presentation.state).toBe('stale');
    expect(presentation.isSelectable).toBe(false);
    expect(presentation.choices[0]?.ariaLabel).toBe('Вариант прошлого хода: Постучать');
  });

  it('marks read-only choices as saved and not selectable', () => {
    const presentation = getStoryChoiceGroupPresentation({
      choices: [choice({ label: '   ' })],
      hasLaterMessages: false,
      isReadOnly: true,
      latestAssistantId: 'assistant-latest',
      messageId: 'assistant-latest',
      messageStatus: 'complete',
    });

    expect(presentation).toEqual({
      state: 'readOnly',
      title: 'Сохраненные варианты',
      ariaLabel: 'Сохраненные варианты',
      isSelectable: false,
      choices: [
        {
          id: 'choice-1',
          label: 'Вариант действия',
          actionPreview: 'Я тихо стучу в дверь.',
          ariaLabel: 'Сохраненный вариант: Вариант действия',
          isSelectable: false,
        },
      ],
    });
  });
});
