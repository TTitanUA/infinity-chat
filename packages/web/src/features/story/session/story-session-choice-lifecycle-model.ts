import type { ChatMessage } from '@features/chat/chat-message-model';
import type { StoryChoice } from '../story-session-model';
import { getStoryChoicePresentation } from './story-session-play-model';

export type StoryChoiceLifecycleState = 'current' | 'stale' | 'readOnly';

export type StoryChoiceLifecycleItemPresentation = {
  readonly id: string;
  readonly label: string;
  readonly actionPreview: string;
  readonly ariaLabel: string;
  readonly isSelectable: boolean;
};

export type StoryChoiceGroupPresentation = {
  readonly state: StoryChoiceLifecycleState;
  readonly title: string;
  readonly ariaLabel: string;
  readonly isSelectable: boolean;
  readonly choices: readonly StoryChoiceLifecycleItemPresentation[];
};

export type StoryChoiceGroupPresentationInput = {
  readonly choices: readonly StoryChoice[];
  readonly hasLaterMessages: boolean;
  readonly isReadOnly: boolean;
  readonly latestAssistantId: string | null;
  readonly messageId: string;
  readonly messageStatus: ChatMessage['status'];
};

type StoryChoiceLifecycleCopy = {
  readonly title: string;
  readonly choiceAriaPrefix: string;
};

const storyChoiceLifecycleCopy: Record<StoryChoiceLifecycleState, StoryChoiceLifecycleCopy> = {
  current: {
    title: 'Варианты действия',
    choiceAriaPrefix: 'Выбрать вариант',
  },
  stale: {
    title: 'Варианты прошлого хода',
    choiceAriaPrefix: 'Вариант прошлого хода',
  },
  readOnly: {
    title: 'Сохраненные варианты',
    choiceAriaPrefix: 'Сохраненный вариант',
  },
};

export function getStoryChoiceGroupPresentation(
  input: StoryChoiceGroupPresentationInput,
): StoryChoiceGroupPresentation {
  const state = getStoryChoiceLifecycleState(input);
  const copy = storyChoiceLifecycleCopy[state];
  const isSelectable = state === 'current';

  return {
    state,
    title: copy.title,
    ariaLabel: copy.title,
    isSelectable,
    choices: input.choices.map((choice) => {
      const choicePresentation = getStoryChoicePresentation(choice);

      return {
        id: choice.id,
        label: choicePresentation.label,
        actionPreview: choicePresentation.actionPreview,
        ariaLabel:
          state === 'current'
            ? choicePresentation.ariaLabel
            : `${copy.choiceAriaPrefix}: ${choicePresentation.label}`,
        isSelectable,
      };
    }),
  };
}

function getStoryChoiceLifecycleState(
  input: Omit<StoryChoiceGroupPresentationInput, 'choices'>,
): StoryChoiceLifecycleState {
  if (input.isReadOnly) {
    return 'readOnly';
  }

  if (
    !input.hasLaterMessages &&
    input.messageStatus === 'complete' &&
    input.messageId === input.latestAssistantId
  ) {
    return 'current';
  }

  return 'stale';
}
