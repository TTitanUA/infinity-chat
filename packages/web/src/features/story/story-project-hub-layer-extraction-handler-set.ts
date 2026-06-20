import { getStoryHubLayerExtractionConfig } from './story-project-hub-layer-extraction-config';
import type { StoryHubLayerCandidateSession } from './story-project-hub-layer-candidate-runner';
import {
  createStoryHubLayerExtractionHandlers,
  type StoryHubLayerExtractionHandlerMessages,
  type StoryHubLayerExtractionHandlers,
  type StoryHubLayerExtractionHandlersInput,
} from './story-project-hub-layer-extraction-handlers';
import type { StoryHubLayerProfileSession } from './story-project-hub-layer-profile-runner';
import type { StoryCodexEntity } from './story-project-hub-map-model';

type StoryHubLayerExtractionSession = StoryHubLayerCandidateSession & StoryHubLayerProfileSession;
type StoryHubLayerExtractionHandlerState<TSession extends StoryHubLayerExtractionSession> = Pick<
  StoryHubLayerExtractionHandlersInput<TSession>,
  'isBusy' | 'pipeline' | 'runConfig' | 'setIsBusy' | 'setPipeline'
>;
type StoryHubLayerExtractionHandlerFactory<TSession extends StoryHubLayerExtractionSession> = (
  input: StoryHubLayerExtractionHandlersInput<TSession>,
) => StoryHubLayerExtractionHandlers;
type StoryHubLayerExtractionHandlerSetSharedInput<TSession extends StoryHubLayerExtractionSession> =
  Pick<
    StoryHubLayerExtractionHandlersInput<TSession>,
    | 'createEntity'
    | 'enableCharacterAgent'
    | 'createLowPrecisionRuntimeSettings'
    | 'draftMarkdown'
    | 'ensureAssistantSession'
    | 'getAssistantSettings'
    | 'listProfileFields'
    | 'listSessions'
    | 'project'
    | 'projectId'
    | 'sendToolMessage'
    | 'setActionStatus'
    | 'setMapLoadState'
    | 'updateSessionPrompt'
  >;

export type StoryHubLayerExtractionHandlerSet = {
  readonly canon: StoryHubLayerExtractionHandlers;
  readonly characters: StoryHubLayerExtractionHandlers;
  readonly groups: StoryHubLayerExtractionHandlers;
  readonly locations: StoryHubLayerExtractionHandlers;
  readonly storylines: StoryHubLayerExtractionHandlers;
};

export type StoryHubLayerExtractionHandlerSetInput<
  TSession extends StoryHubLayerExtractionSession,
> = StoryHubLayerExtractionHandlerSetSharedInput<TSession> & {
  readonly canon: StoryHubLayerExtractionHandlerState<TSession>;
  readonly character: StoryHubLayerExtractionHandlerState<TSession>;
  readonly createHandlers?: StoryHubLayerExtractionHandlerFactory<TSession>;
  readonly entities: readonly StoryCodexEntity[];
  readonly group: StoryHubLayerExtractionHandlerState<TSession>;
  readonly listEntities: () => Promise<readonly StoryCodexEntity[]>;
  readonly location: StoryHubLayerExtractionHandlerState<TSession>;
  readonly storyline: StoryHubLayerExtractionHandlerState<TSession>;
};

const storyHubLayerExtractionConfigByLayer = {
  canon: getStoryHubLayerExtractionConfig('canon'),
  characters: getStoryHubLayerExtractionConfig('characters'),
  groups: getStoryHubLayerExtractionConfig('groups'),
  locations: getStoryHubLayerExtractionConfig('locations'),
  storylines: getStoryHubLayerExtractionConfig('storylines'),
};

const storyHubLayerExtractionMessagesByLayer: Record<
  keyof StoryHubLayerExtractionHandlerSet,
  StoryHubLayerExtractionHandlerMessages
> = {
  canon: {
    actionFailure: 'Не удалось создать факты канона из черновика.',
    candidateSelectionEmpty: 'Выберите хотя бы один факт канона.',
    draftEmpty: 'Сначала заполните черновик истории.',
    pipelineFailure: 'Не удалось найти факты канона в черновике.',
    profileSelectionEmpty: 'Выберите хотя бы одну карточку.',
  },
  characters: {
    actionFailure: 'Не удалось создать персонажей из черновика.',
    candidateSelectionEmpty: 'Выберите хотя бы одного кандидата.',
    draftEmpty: 'Сначала заполните черновик истории.',
    pipelineFailure: 'Не удалось найти персонажей в черновике.',
    profileSelectionEmpty: 'Выберите хотя бы одну карточку.',
  },
  groups: {
    actionFailure: 'Не удалось создать группы из черновика.',
    candidateSelectionEmpty: 'Выберите хотя бы одну группу.',
    draftEmpty: 'Сначала заполните черновик истории.',
    pipelineFailure: 'Не удалось найти группы в черновике.',
    profileSelectionEmpty: 'Выберите хотя бы одну карточку.',
  },
  locations: {
    actionFailure: 'Не удалось создать локации из черновика.',
    candidateSelectionEmpty: 'Выберите хотя бы одну локацию.',
    draftEmpty: 'Сначала заполните черновик истории.',
    pipelineFailure: 'Не удалось найти локации в черновике.',
    profileSelectionEmpty: 'Выберите хотя бы одну карточку.',
  },
  storylines: {
    actionFailure: 'Не удалось создать линии истории из черновика.',
    candidateSelectionEmpty: 'Выберите хотя бы одну линию истории.',
    draftEmpty: 'Сначала заполните черновик истории.',
    pipelineFailure: 'Не удалось найти линии истории в черновике.',
    profileSelectionEmpty: 'Выберите хотя бы одну карточку.',
  },
};

export function createStoryHubLayerExtractionHandlerSet<
  TSession extends StoryHubLayerExtractionSession,
>({
  canon,
  character,
  createHandlers,
  entities,
  group,
  listEntities,
  location,
  storyline,
  ...sharedInput
}: StoryHubLayerExtractionHandlerSetInput<TSession>): StoryHubLayerExtractionHandlerSet {
  const buildHandlers: StoryHubLayerExtractionHandlerFactory<TSession> =
    createHandlers ??
    ((handlerInput) => createStoryHubLayerExtractionHandlers<TSession>(handlerInput));

  return {
    characters: buildHandlers({
      ...sharedInput,
      ...character,
      config: storyHubLayerExtractionConfigByLayer.characters,
      entities,
      messages: storyHubLayerExtractionMessagesByLayer.characters,
    }),
    locations: buildHandlers({
      ...sharedInput,
      ...location,
      config: storyHubLayerExtractionConfigByLayer.locations,
      entities,
      messages: storyHubLayerExtractionMessagesByLayer.locations,
    }),
    groups: buildHandlers({
      ...sharedInput,
      ...group,
      config: storyHubLayerExtractionConfigByLayer.groups,
      entities,
      messages: storyHubLayerExtractionMessagesByLayer.groups,
    }),
    canon: buildHandlers({
      ...sharedInput,
      ...canon,
      config: storyHubLayerExtractionConfigByLayer.canon,
      entities: listEntities,
      messages: storyHubLayerExtractionMessagesByLayer.canon,
    }),
    storylines: buildHandlers({
      ...sharedInput,
      ...storyline,
      config: storyHubLayerExtractionConfigByLayer.storylines,
      entities: listEntities,
      messages: storyHubLayerExtractionMessagesByLayer.storylines,
    }),
  };
}
