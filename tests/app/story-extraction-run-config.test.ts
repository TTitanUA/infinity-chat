import { describe, expect, it } from 'vitest';
import {
  STORY_EXTRACTION_LANGUAGE_RULE,
  STORY_EXTRACTION_RUN_CONFIG_FIELDS,
  applyStoryExtractionRunConfigPatch,
  buildCreativeRuntimeSettings,
  clampStoryExtractionRunConfigValue,
  createDefaultStoryExtractionRunConfig,
  withStoryExtractionDirectives,
} from '@features/story/story-extraction-run-config';

describe('story-extraction-run-config', () => {
  it('defaults reproduce the historical creative sampling override', () => {
    expect(createDefaultStoryExtractionRunConfig()).toEqual({
      customInstruction: '',
      frequencyPenalty: 0.25,
      maxTokens: 4096,
      presencePenalty: 0.45,
      repeatPenalty: 1.08,
      temperature: 0.9,
      topK: 90,
      topP: 0.97,
    });
  });

  it('exposes a slider for every numeric run-config field', () => {
    const fieldKeys = STORY_EXTRACTION_RUN_CONFIG_FIELDS.map((field) => field.key).sort();

    expect(fieldKeys).toEqual([
      'frequencyPenalty',
      'maxTokens',
      'presencePenalty',
      'repeatPenalty',
      'temperature',
      'topK',
      'topP',
    ]);
  });

  it('clamps values into the field range and rounds integer-only fields', () => {
    expect(clampStoryExtractionRunConfigValue('temperature', 5)).toBe(2);
    expect(clampStoryExtractionRunConfigValue('temperature', -1)).toBe(0);
    expect(clampStoryExtractionRunConfigValue('topK', 12.7)).toBe(13);
    expect(clampStoryExtractionRunConfigValue('maxTokens', 100)).toBe(256);
    expect(clampStoryExtractionRunConfigValue('repeatPenalty', 0.5)).toBe(1);
    expect(clampStoryExtractionRunConfigValue('temperature', Number.NaN)).toBe(0);
  });

  it('merges a patch and clamps the numeric fields while preserving the instruction', () => {
    const next = applyStoryExtractionRunConfigPatch(createDefaultStoryExtractionRunConfig(), {
      customInstruction: '  Все персонажи — подростки.  ',
      temperature: 9,
      topK: 33.9,
    });

    expect(next.customInstruction).toBe('  Все персонажи — подростки.  ');
    expect(next.temperature).toBe(2);
    expect(next.topK).toBe(34);
    expect(next.topP).toBe(0.97);
  });

  it('always appends the language rule and only adds the author instruction on creative passes', () => {
    const config = applyStoryExtractionRunConfigPatch(createDefaultStoryExtractionRunConfig(), {
      customInstruction: 'Держи мрачный тон.',
    });

    const creative = withStoryExtractionDirectives('Базовый промпт.', config, { creative: true });
    const strict = withStoryExtractionDirectives('Базовый промпт.', config, { creative: false });

    expect(creative).toContain('Базовый промпт.');
    expect(creative).toContain(STORY_EXTRACTION_LANGUAGE_RULE);
    expect(creative).toContain('Дополнительная инструкция автора');
    expect(creative).toContain('Держи мрачный тон.');

    expect(strict).toContain(STORY_EXTRACTION_LANGUAGE_RULE);
    expect(strict).not.toContain('Дополнительная инструкция автора');
    expect(strict).not.toContain('Держи мрачный тон.');
  });

  it('omits the author block when the instruction is blank even on a creative pass', () => {
    const output = withStoryExtractionDirectives(
      'Базовый промпт.',
      applyStoryExtractionRunConfigPatch(createDefaultStoryExtractionRunConfig(), {
        customInstruction: '   ',
      }),
      { creative: true },
    );

    expect(output).toContain(STORY_EXTRACTION_LANGUAGE_RULE);
    expect(output).not.toContain('Дополнительная инструкция автора');
  });

  it('builds creative runtime settings from the run config over the base settings', () => {
    const base = {
      chatModelId: 'model-1',
      maxTokens: 1024,
      providerId: 'provider-1',
      temperature: 0.3,
      topP: 0.8,
    };
    const config = applyStoryExtractionRunConfigPatch(createDefaultStoryExtractionRunConfig(), {
      maxTokens: 2048,
      temperature: 0.55,
      topP: 0.91,
    });

    expect(buildCreativeRuntimeSettings(base, config)).toEqual({
      chatModelId: 'model-1',
      frequencyPenalty: 0.25,
      maxTokens: 2048,
      presencePenalty: 0.45,
      providerId: 'provider-1',
      repeatPenalty: 1.08,
      temperature: 0.55,
      topK: 90,
      topP: 0.91,
    });
  });

  it('returns undefined creative settings when no base model is selected', () => {
    expect(buildCreativeRuntimeSettings(undefined, createDefaultStoryExtractionRunConfig())).toBe(
      undefined,
    );
  });
});
