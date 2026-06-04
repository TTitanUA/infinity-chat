import { describe, expect, it } from 'vitest';
import { createDefaultStoryParameters } from '@shared/story-settings';
import {
  applyStoryParametersPatch,
  parseStoryParametersPatchToolCall,
  STORY_PARAMETERS_PATCH_TOOL_NAME,
} from '@features/story/story-parameters-assistant-tools';

describe('story parameters assistant tools', () => {
  it('parses a nested story parameter patch tool-call and applies it safely', () => {
    const toolCall = parseStoryParametersPatchToolCall(
      JSON.stringify({
        tool: STORY_PARAMETERS_PATCH_TOOL_NAME,
        arguments: {
          summary: 'Черновик звучит как семейная мистика.',
          patch: {
            genres: ['Драма', 'Мистика', 'Эротика'],
            toneTags: ['Тревожный', 'Меланхоличный'],
            pace: 'Медленный',
            perspective: 'third-person-limited',
            detailLevel: 'dense',
            agencyMode: 'guided',
            rating: 'teen',
            genreDynamics: {
              baseline: 'Семейная драма держится в бытовом реализме.',
              narratorRule: 'Не включать мистику без следов в текущей сцене.',
            },
            notes: 'Семейный конфликт важнее хоррора.',
          },
        },
      }),
    );

    expect(toolCall).toEqual(
      expect.objectContaining({
        summary: 'Черновик звучит как семейная мистика.',
      }),
    );

    const nextParameters = applyStoryParametersPatch(
      createDefaultStoryParameters(),
      toolCall!.patch,
      false,
    );

    expect(nextParameters).toMatchObject({
      agencyMode: 'guided',
      detailLevel: 'dense',
      genres: ['Драма', 'Мистика'],
      notes: 'Семейный конфликт важнее хоррора.',
      pace: 'Медленный',
      perspective: 'third-person-limited',
      rating: 'teen',
      toneTags: ['Тревожный', 'Меланхоличный'],
    });
    expect(nextParameters.genreDynamics).toMatchObject({
      baseline: 'Семейная драма держится в бытовом реализме.',
      narratorRule: 'Не включать мистику без следов в текущей сцене.',
    });
  });
});
