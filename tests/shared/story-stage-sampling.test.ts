import { describe, expect, it } from 'vitest';
import {
  buildStoryStageSamplingOverride,
  isStoryStageSamplingChatKey,
  mergeStoryRetrievalTopKIntoSettings,
  mergeStoryStageSamplingIntoSettings,
  parseStoryNpcSamplingChatKey,
  parseStoryRetrievalTopK,
  STORY_COPILOT_DISPATCHER_CHAT_KEY,
  STORY_COPILOT_EXECUTOR_CHAT_KEY,
  STORY_EXTRACTION_SAMPLING_CHAT_KEY,
  STORY_NARRATOR_SAMPLING_CHAT_KEY,
  STORY_PLANNER_SAMPLING_CHAT_KEY,
  storyNpcSamplingChatKey,
} from '@shared/story-stage-sampling';

describe('story stage sampling chat keys', () => {
  it('round-trips an NPC entity id through its chat key', () => {
    const entityId = '642ac78f-11f5-4c44-b073-d047213912be';
    const key = storyNpcSamplingChatKey(entityId);

    expect(key).toBe(`story-npc-${entityId}`);
    expect(parseStoryNpcSamplingChatKey(key)).toBe(entityId);
    expect(isStoryStageSamplingChatKey(key)).toBe(true);
  });

  it('recognizes the narrator key and rejects unrelated keys', () => {
    expect(isStoryStageSamplingChatKey(STORY_NARRATOR_SAMPLING_CHAT_KEY)).toBe(true);
    expect(parseStoryNpcSamplingChatKey('story-narrator')).toBeNull();
    expect(isStoryStageSamplingChatKey('story-draft')).toBe(false);
    expect(parseStoryNpcSamplingChatKey('story-relations')).toBeNull();
  });

  // Ф1 model roles: реестр ролей-ключей расширен планировщиком/экстракцией/копилотом (задел).
  it('recognizes the Ф1 model-roles keys (planner, extraction, copilot dispatcher/executor)', () => {
    expect(STORY_PLANNER_SAMPLING_CHAT_KEY).toBe('story-planner');
    expect(STORY_EXTRACTION_SAMPLING_CHAT_KEY).toBe('story-extraction');
    expect(STORY_COPILOT_DISPATCHER_CHAT_KEY).toBe('copilot-dispatcher');
    expect(STORY_COPILOT_EXECUTOR_CHAT_KEY).toBe('copilot-executor');

    expect(isStoryStageSamplingChatKey(STORY_PLANNER_SAMPLING_CHAT_KEY)).toBe(true);
    expect(isStoryStageSamplingChatKey(STORY_EXTRACTION_SAMPLING_CHAT_KEY)).toBe(true);
    expect(isStoryStageSamplingChatKey(STORY_COPILOT_DISPATCHER_CHAT_KEY)).toBe(true);
    expect(isStoryStageSamplingChatKey(STORY_COPILOT_EXECUTOR_CHAT_KEY)).toBe(true);
  });
});

describe('buildStoryStageSamplingOverride', () => {
  it('always carries temperature/topP and only the non-null extras', () => {
    const override = buildStoryStageSamplingOverride({
      temperature: 0.4,
      topP: 0.85,
      settings: { topK: 30, maxTokens: 2048, samplingPreset: 'custom' },
    });

    expect(override).toEqual({ temperature: 0.4, topP: 0.85, topK: 30, maxTokens: 2048 });
  });

  it("omits reasoningEffort when it is 'auto' (inherit), keeps it otherwise", () => {
    expect(
      buildStoryStageSamplingOverride({ temperature: 0.7, topP: 1, settings: {} }),
    ).toEqual({ temperature: 0.7, topP: 1 });

    expect(
      buildStoryStageSamplingOverride({
        temperature: 0.7,
        topP: 1,
        settings: { reasoningEffort: 'high' },
      }),
    ).toEqual({ temperature: 0.7, topP: 1, reasoningEffort: 'high' });
  });
});

describe('mergeStoryStageSamplingIntoSettings', () => {
  it('returns the base unchanged when there is no override row', () => {
    const base = { apiKey: 'k', baseUrl: 'http://x', temperature: 0.9 };

    expect(mergeStoryStageSamplingIntoSettings(base, null)).toBe(base);
  });

  it('overlays the override onto the provider settings, preserving non-sampling keys', () => {
    const base = { apiKey: 'k', baseUrl: 'http://x', temperature: 0.9, topP: 0.95 };
    const override = buildStoryStageSamplingOverride({
      temperature: 0.3,
      topP: 0.8,
      settings: { topK: 20 },
    });

    expect(mergeStoryStageSamplingIntoSettings(base, override)).toEqual({
      apiKey: 'k',
      baseUrl: 'http://x',
      temperature: 0.3,
      topP: 0.8,
      topK: 20,
    });
  });
});

describe('story retrieval Top-K (RAG depth, не sampling)', () => {
  it('reads the key and clamps to bounds; absent/invalid → null (inherit default)', () => {
    expect(parseStoryRetrievalTopK({ storyRetrievalTopK: 8 })).toBe(8);
    expect(parseStoryRetrievalTopK({ storyRetrievalTopK: 999 })).toBe(40);
    expect(parseStoryRetrievalTopK({ storyRetrievalTopK: 0 })).toBe(2);
    expect(parseStoryRetrievalTopK({ storyRetrievalTopK: 7.6 })).toBe(8);
    expect(parseStoryRetrievalTopK({})).toBeNull();
    expect(parseStoryRetrievalTopK({ storyRetrievalTopK: 'x' })).toBeNull();
    expect(parseStoryRetrievalTopK(null)).toBeNull();
  });

  it('sets the key preserving the rest of the settings JSON, clamped', () => {
    expect(mergeStoryRetrievalTopKIntoSettings({ topK: 60, samplingPreset: 'custom' }, 16)).toEqual({
      topK: 60,
      samplingPreset: 'custom',
      storyRetrievalTopK: 16,
    });

    expect(mergeStoryRetrievalTopKIntoSettings({}, 100)).toEqual({ storyRetrievalTopK: 40 });
  });

  it('never leaks into the provider sampling override (RAG param, not a sampling knob)', () => {
    // Ключевая корректность: storyRetrievalTopK в провайдера НЕ уходит, а sampling-topK — уходит.
    const override = buildStoryStageSamplingOverride({
      temperature: 0.7,
      topP: 1,
      settings: { storyRetrievalTopK: 8, topK: 50 },
    });

    expect(override).toEqual({ temperature: 0.7, topP: 1, topK: 50 });
    expect(override).not.toHaveProperty('storyRetrievalTopK');
  });
});
