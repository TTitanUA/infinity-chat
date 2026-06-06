import { describe, expect, it } from 'vitest';
import {
  STORY_CHARACTER_VALIDATE_CANDIDATES_TOOL_NAME,
  STORY_GROUP_VALIDATE_CANDIDATES_TOOL_NAME,
  createCharacterCandidateSearchSystemPrompt,
  createGroupProfileNormalizationSystemPrompt,
} from '@features/story/story-project-hub-layer-prompts';
import {
  createCharacterCandidatesFromToolCall,
  parseCharacterCandidateToolCall,
  parseGroupProfileNormalizationToolCall,
} from '@features/story/story-project-hub-layer-parsers';
import {
  getStoryHubLayerExtractionConfig,
  storyHubLayerExtractionConfigs,
} from '@features/story/story-project-hub-layer-extraction-config';

describe('story-project-hub-layer-extraction-config', () => {
  it('exposes stable config for all non-relation extraction layers', () => {
    expect(storyHubLayerExtractionConfigs.map((config) => config.layerId)).toEqual([
      'characters',
      'locations',
      'groups',
      'canon',
      'storylines',
    ]);
  });

  it('pins character extraction wiring to prompts, parsers, session ids, and messages', () => {
    const config = getStoryHubLayerExtractionConfig('characters');

    expect(config.profileKindId).toBe('character');
    expect(config.chatKey).toBe('story-layer-characters');
    expect(config.sessionKind).toBe('story-layer-characters');
    expect(config.sessionTitle).toBe('AI слой: персонажи');
    expect(config.validateCandidatesToolName).toBe(STORY_CHARACTER_VALIDATE_CANDIDATES_TOOL_NAME);
    expect(config.createCandidateSearchSystemPrompt).toBe(
      createCharacterCandidateSearchSystemPrompt,
    );
    expect(config.parseCandidateToolCall).toBe(parseCharacterCandidateToolCall);
    expect(config.createCandidatesFromToolCall).toBe(createCharacterCandidatesFromToolCall);
    expect(config.emptyToolCallMessage).toBe('AI не вернул JSON characters.validate_candidates.');
    expect(config.emptyCandidatesMessage).toBe('AI не подтвердил новых персонажей.');
  });

  it('keeps profile expansion wiring in the same layer config', () => {
    const config = getStoryHubLayerExtractionConfig('groups');

    expect(config.profileKindId).toBe('faction');
    expect(config.validateCandidatesToolName).toBe(STORY_GROUP_VALIDATE_CANDIDATES_TOOL_NAME);
    expect(config.createProfileNormalizationSystemPrompt).toBe(
      createGroupProfileNormalizationSystemPrompt,
    );
    expect(config.parseProfileNormalizationToolCall).toBe(parseGroupProfileNormalizationToolCall);
    expect(config.scoutMessage).toBe('Найди возможные социальные группы в черновике.');
    expect(config.persistSuccessMessage(3)).toBe('Создано групп: 3');
  });
});
