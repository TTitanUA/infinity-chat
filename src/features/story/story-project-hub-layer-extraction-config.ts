import type {
  StoryCodexEntity,
  StoryHubLayerId,
  StoryLayerProfileKindId,
} from './story-project-hub-map-model';
import {
  STORY_CANON_VALIDATE_CANDIDATES_TOOL_NAME,
  STORY_CHARACTER_VALIDATE_CANDIDATES_TOOL_NAME,
  STORY_GROUP_VALIDATE_CANDIDATES_TOOL_NAME,
  STORY_LOCATION_VALIDATE_CANDIDATES_TOOL_NAME,
  STORY_STORYLINE_VALIDATE_CANDIDATES_TOOL_NAME,
  createCanonCandidateSearchSystemPrompt,
  createCanonCandidateValidationSystemPrompt,
  createCanonProfileNormalizationSystemPrompt,
  createCanonProfileProseSystemPrompt,
  createCharacterCandidateSearchSystemPrompt,
  createCharacterCandidateValidationSystemPrompt,
  createCharacterProfileNormalizationSystemPrompt,
  createCharacterProfileProseSystemPrompt,
  createGroupCandidateSearchSystemPrompt,
  createGroupCandidateValidationSystemPrompt,
  createGroupProfileNormalizationSystemPrompt,
  createGroupProfileProseSystemPrompt,
  createLocationCandidateSearchSystemPrompt,
  createLocationCandidateValidationSystemPrompt,
  createLocationProfileNormalizationSystemPrompt,
  createLocationProfileProseSystemPrompt,
  createStorylineCandidateSearchSystemPrompt,
  createStorylineCandidateValidationSystemPrompt,
  createStorylineProfileNormalizationSystemPrompt,
  createStorylineProfileProseSystemPrompt,
  type StoryLayerExtractionCandidate,
  type StoryProfileFieldForPrompt,
} from './story-project-hub-layer-prompts';
import type { StoryProject } from './story-project-hub-layer-prompt-utils';
import {
  createCanonCandidatesFromToolCall,
  createCharacterCandidatesFromToolCall,
  createGroupCandidatesFromToolCall,
  createLocationCandidatesFromToolCall,
  createStorylineCandidatesFromToolCall,
  parseCanonCandidateToolCall,
  parseCanonProfileNormalizationToolCall,
  parseCharacterCandidateToolCall,
  parseCharacterProfileNormalizationToolCall,
  parseGroupCandidateToolCall,
  parseGroupProfileNormalizationToolCall,
  parseLocationCandidateToolCall,
  parseLocationProfileNormalizationToolCall,
  parseStorylineCandidateToolCall,
  parseStorylineProfileNormalizationToolCall,
  type CharacterCandidateToolCall,
  type NormalizedCharacterProfile,
  type StoryProfileFieldForParsing,
} from './story-project-hub-layer-parsers';

export type StoryHubExtractableLayerId = Extract<
  StoryHubLayerId,
  'canon' | 'characters' | 'groups' | 'locations' | 'storylines'
>;

type CandidatePromptInput = {
  readonly draftMarkdown: string;
  readonly entities: readonly StoryCodexEntity[];
  readonly project: StoryProject;
};

type CandidateValidationPromptInput = CandidatePromptInput & {
  readonly scoutText: string;
};

type ProfileProsePromptInput = {
  readonly candidate: StoryLayerExtractionCandidate | null;
  readonly draftMarkdown: string;
  readonly profileFields: readonly StoryProfileFieldForPrompt[];
  readonly project: StoryProject;
};

type ProfileNormalizationPromptInput = {
  readonly candidate: StoryLayerExtractionCandidate;
  readonly profileFields: readonly StoryProfileFieldForPrompt[];
  readonly profileProse: string;
};

type CandidateToolCallParser = (
  content: string,
  expectedToolName: string,
) => CharacterCandidateToolCall | null;

type CandidateFactory = (
  toolCall: CharacterCandidateToolCall,
  entities: readonly StoryCodexEntity[],
) => readonly StoryLayerExtractionCandidate[];

type ProfileNormalizationParser = (
  content: string,
  profileFields: readonly StoryProfileFieldForParsing[],
  fallbackSourceNodeId: string,
  fallbackName: string,
) => NormalizedCharacterProfile | null;

export type StoryHubLayerExtractionConfig = {
  readonly chatKey: string;
  readonly createCandidateSearchSystemPrompt: (input: CandidatePromptInput) => string;
  readonly createCandidateValidationSystemPrompt: (input: CandidateValidationPromptInput) => string;
  readonly createCandidatesFromToolCall: CandidateFactory;
  readonly createProfileNormalizationSystemPrompt: (
    input: ProfileNormalizationPromptInput,
  ) => string;
  readonly createProfileProseSystemPrompt: (input: ProfileProsePromptInput) => string;
  readonly emptyCandidatesMessage: string;
  readonly emptyProfilesMessage: string;
  readonly emptyToolCallMessage: string;
  readonly findingMessage: string;
  readonly layerId: StoryHubExtractableLayerId;
  readonly parseCandidateToolCall: CandidateToolCallParser;
  readonly parseProfileNormalizationToolCall: ProfileNormalizationParser;
  readonly persistFailureMessage: string;
  readonly persistSuccessMessage: (count: number) => string;
  readonly profileFailureMessage: string;
  readonly profileKindId: StoryLayerProfileKindId;
  readonly profileNormalizeMessage: (candidateName: string) => string;
  readonly profileProseMessage: (candidateName: string) => string;
  readonly scoutMessage: string;
  readonly sessionKind: string;
  readonly sessionTitle: string;
  readonly validationFindingMessage: string;
  readonly validationMessage: string;
  readonly validateCandidatesToolName: string;
};

export const storyHubLayerExtractionConfigs: readonly StoryHubLayerExtractionConfig[] = [
  {
    chatKey: 'story-layer-characters',
    createCandidateSearchSystemPrompt: createCharacterCandidateSearchSystemPrompt,
    createCandidateValidationSystemPrompt: createCharacterCandidateValidationSystemPrompt,
    createCandidatesFromToolCall: createCharacterCandidatesFromToolCall,
    createProfileNormalizationSystemPrompt: createCharacterProfileNormalizationSystemPrompt,
    createProfileProseSystemPrompt: createCharacterProfileProseSystemPrompt,
    emptyCandidatesMessage: 'AI не подтвердил новых персонажей.',
    emptyProfilesMessage: 'AI не вернул структурированные карточки персонажей.',
    emptyToolCallMessage: 'AI не вернул JSON characters.validate_candidates.',
    findingMessage: 'Ищу возможных персонажей в черновике.',
    layerId: 'characters',
    parseCandidateToolCall: parseCharacterCandidateToolCall,
    parseProfileNormalizationToolCall: parseCharacterProfileNormalizationToolCall,
    persistFailureMessage: 'Не удалось записать выбранных персонажей в кодекс.',
    persistSuccessMessage: (count) => `Создано персонажей: ${count}`,
    profileFailureMessage: 'Не удалось подготовить профили персонажей.',
    profileKindId: 'character',
    profileNormalizeMessage: (candidateName) => `Нормализуй профиль персонажа: ${candidateName}`,
    profileProseMessage: (candidateName) => `Составь подробный профиль персонажа: ${candidateName}`,
    scoutMessage: 'Найди возможных персонажей в черновике.',
    sessionKind: 'story-layer-characters',
    sessionTitle: 'AI слой: персонажи',
    validationFindingMessage: 'Проверяю и структурирую персонажей отдельным AI-проходом.',
    validationMessage: 'Провалидируй возможных персонажей и верни финальный JSON candidates.',
    validateCandidatesToolName: STORY_CHARACTER_VALIDATE_CANDIDATES_TOOL_NAME,
  },
  {
    chatKey: 'story-layer-locations',
    createCandidateSearchSystemPrompt: createLocationCandidateSearchSystemPrompt,
    createCandidateValidationSystemPrompt: createLocationCandidateValidationSystemPrompt,
    createCandidatesFromToolCall: createLocationCandidatesFromToolCall,
    createProfileNormalizationSystemPrompt: createLocationProfileNormalizationSystemPrompt,
    createProfileProseSystemPrompt: createLocationProfileProseSystemPrompt,
    emptyCandidatesMessage: 'AI не подтвердил новых локаций.',
    emptyProfilesMessage: 'AI не вернул структурированные карточки локаций.',
    emptyToolCallMessage: 'AI не вернул JSON locations.validate_candidates.',
    findingMessage: 'Ищу возможные локации в черновике.',
    layerId: 'locations',
    parseCandidateToolCall: parseLocationCandidateToolCall,
    parseProfileNormalizationToolCall: parseLocationProfileNormalizationToolCall,
    persistFailureMessage: 'Не удалось записать выбранные локации в кодекс.',
    persistSuccessMessage: (count) => `Создано локаций: ${count}`,
    profileFailureMessage: 'Не удалось подготовить профили локаций.',
    profileKindId: 'location',
    profileNormalizeMessage: (candidateName) => `Нормализуй профиль локации: ${candidateName}`,
    profileProseMessage: (candidateName) => `Составь подробный профиль локации: ${candidateName}`,
    scoutMessage: 'Найди возможные локации в черновике.',
    sessionKind: 'story-layer-locations',
    sessionTitle: 'AI слой: локации',
    validationFindingMessage: 'Проверяю и структурирую локации отдельным AI-проходом.',
    validationMessage: 'Провалидируй возможные локации и верни финальный JSON candidates.',
    validateCandidatesToolName: STORY_LOCATION_VALIDATE_CANDIDATES_TOOL_NAME,
  },
  {
    chatKey: 'story-layer-groups',
    createCandidateSearchSystemPrompt: createGroupCandidateSearchSystemPrompt,
    createCandidateValidationSystemPrompt: createGroupCandidateValidationSystemPrompt,
    createCandidatesFromToolCall: createGroupCandidatesFromToolCall,
    createProfileNormalizationSystemPrompt: createGroupProfileNormalizationSystemPrompt,
    createProfileProseSystemPrompt: createGroupProfileProseSystemPrompt,
    emptyCandidatesMessage: 'AI не подтвердил новых групп.',
    emptyProfilesMessage: 'AI не вернул структурированные карточки групп.',
    emptyToolCallMessage: 'AI не вернул JSON groups.validate_candidates.',
    findingMessage: 'Ищу возможные группы в черновике.',
    layerId: 'groups',
    parseCandidateToolCall: parseGroupCandidateToolCall,
    parseProfileNormalizationToolCall: parseGroupProfileNormalizationToolCall,
    persistFailureMessage: 'Не удалось записать выбранные группы в кодекс.',
    persistSuccessMessage: (count) => `Создано групп: ${count}`,
    profileFailureMessage: 'Не удалось подготовить профили групп.',
    profileKindId: 'faction',
    profileNormalizeMessage: (candidateName) => `Нормализуй профиль группы: ${candidateName}`,
    profileProseMessage: (candidateName) => `Составь подробный профиль группы: ${candidateName}`,
    scoutMessage: 'Найди возможные социальные группы в черновике.',
    sessionKind: 'story-layer-groups',
    sessionTitle: 'AI слой: группы',
    validationFindingMessage: 'Проверяю и структурирую группы отдельным AI-проходом.',
    validationMessage: 'Провалидируй возможные группы и верни финальный JSON candidates.',
    validateCandidatesToolName: STORY_GROUP_VALIDATE_CANDIDATES_TOOL_NAME,
  },
  {
    chatKey: 'story-layer-canon',
    createCandidateSearchSystemPrompt: createCanonCandidateSearchSystemPrompt,
    createCandidateValidationSystemPrompt: createCanonCandidateValidationSystemPrompt,
    createCandidatesFromToolCall: createCanonCandidatesFromToolCall,
    createProfileNormalizationSystemPrompt: createCanonProfileNormalizationSystemPrompt,
    createProfileProseSystemPrompt: createCanonProfileProseSystemPrompt,
    emptyCandidatesMessage: 'AI не подтвердил новых фактов канона.',
    emptyProfilesMessage: 'AI не вернул структурированные карточки фактов канона.',
    emptyToolCallMessage: 'AI не вернул JSON canon.validate_candidates.',
    findingMessage: 'Ищу возможные факты канона в черновике.',
    layerId: 'canon',
    parseCandidateToolCall: parseCanonCandidateToolCall,
    parseProfileNormalizationToolCall: parseCanonProfileNormalizationToolCall,
    persistFailureMessage: 'Не удалось записать выбранные факты канона в кодекс.',
    persistSuccessMessage: (count) => `Создано фактов канона: ${count}`,
    profileFailureMessage: 'Не удалось подготовить профили фактов канона.',
    profileKindId: 'rule',
    profileNormalizeMessage: (candidateName) => `Нормализуй профиль факта канона: ${candidateName}`,
    profileProseMessage: (candidateName) =>
      `Составь подробный профиль факта канона: ${candidateName}`,
    scoutMessage: 'Найди возможные факты канона в черновике.',
    sessionKind: 'story-layer-canon',
    sessionTitle: 'AI слой: канон',
    validationFindingMessage: 'Проверяю и структурирую факты канона отдельным AI-проходом.',
    validationMessage: 'Провалидируй возможные факты канона и верни финальный JSON candidates.',
    validateCandidatesToolName: STORY_CANON_VALIDATE_CANDIDATES_TOOL_NAME,
  },
  {
    chatKey: 'story-layer-storylines',
    createCandidateSearchSystemPrompt: createStorylineCandidateSearchSystemPrompt,
    createCandidateValidationSystemPrompt: createStorylineCandidateValidationSystemPrompt,
    createCandidatesFromToolCall: createStorylineCandidatesFromToolCall,
    createProfileNormalizationSystemPrompt: createStorylineProfileNormalizationSystemPrompt,
    createProfileProseSystemPrompt: createStorylineProfileProseSystemPrompt,
    emptyCandidatesMessage: 'AI не подтвердил новых линий истории.',
    emptyProfilesMessage: 'AI не вернул структурированные карточки линий истории.',
    emptyToolCallMessage: 'AI не вернул JSON storylines.validate_candidates.',
    findingMessage: 'Ищу возможные линии истории в черновике.',
    layerId: 'storylines',
    parseCandidateToolCall: parseStorylineCandidateToolCall,
    parseProfileNormalizationToolCall: parseStorylineProfileNormalizationToolCall,
    persistFailureMessage: 'Не удалось записать выбранные линии истории в кодекс.',
    persistSuccessMessage: (count) => `Создано линий истории: ${count}`,
    profileFailureMessage: 'Не удалось подготовить профили линий истории.',
    profileKindId: 'quest',
    profileNormalizeMessage: (candidateName) =>
      `Нормализуй профиль линии истории: ${candidateName}`,
    profileProseMessage: (candidateName) =>
      `Составь подробный профиль линии истории: ${candidateName}`,
    scoutMessage: 'Найди возможные сюжетные линии в черновике.',
    sessionKind: 'story-layer-storylines',
    sessionTitle: 'AI слой: линии истории',
    validationFindingMessage: 'Проверяю и структурирую линии истории отдельным AI-проходом.',
    validationMessage: 'Провалидируй возможные сюжетные линии и верни финальный JSON candidates.',
    validateCandidatesToolName: STORY_STORYLINE_VALIDATE_CANDIDATES_TOOL_NAME,
  },
];

export function getStoryHubLayerExtractionConfig(
  layerId: StoryHubExtractableLayerId,
): StoryHubLayerExtractionConfig {
  const config = storyHubLayerExtractionConfigs.find((item) => item.layerId === layerId);

  if (config === undefined) {
    throw new Error(`Unknown Story Hub extractable layer: ${layerId}`);
  }

  return config;
}
