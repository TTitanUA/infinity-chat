// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter } from '@main/providers/types';
import { consolidateStoryConditions } from '@main/story/story-condition-consolidator';
import type { StorySceneCondition } from '@shared/story-state';

function cond(tag: string, since = 1): StorySceneCondition {
  return { tag, since };
}

function stubAdapter(content: string): ProviderAdapter {
  return {
    kind: 'mock',
    listModels: vi.fn(),
    completeChat: vi.fn(async () => ({ content, finishReason: 'stop' })),
    streamChat: vi.fn(),
  } as never;
}

const BASE = {
  providerId: 'p',
  model: 'm',
  settings: {},
  labelOf: (entityId: string) => (entityId === 'saira' ? 'Сайра' : entityId),
};

describe('consolidateStoryConditions', () => {
  it('does nothing when no present character has ≥2 conditions (no model call)', async () => {
    const adapter = stubAdapter('{}');
    const result = await consolidateStoryConditions({
      ...BASE,
      adapter,
      conditions: { saira: [cond('ранен')] },
      presentEntityIds: ['saira'],
    });

    expect(result.clears).toEqual([]);
    expect(adapter.completeChat).not.toHaveBeenCalled();
  });

  it('ignores characters that are not present', async () => {
    const adapter = stubAdapter('{}');
    const result = await consolidateStoryConditions({
      ...BASE,
      adapter,
      conditions: { ghost: [cond('A'), cond('B'), cond('C')] },
      presentEntityIds: ['saira'],
    });

    expect(result.clears).toEqual([]);
    expect(adapter.completeChat).not.toHaveBeenCalled();
  });

  it('collapses substring duplicates deterministically even without the LLM', async () => {
    // После детерминированного схлопа остаётся 1 тег (<2) → LLM не зовётся вовсе.
    const adapter = stubAdapter('{}');
    const result = await consolidateStoryConditions({
      ...BASE,
      adapter,
      conditions: {
        saira: [cond('оцепенение'), cond('оцепенение с лихорадочным любопытством')],
      },
      presentEntityIds: ['saira'],
    });

    expect(result.clears).toEqual([{ entityId: 'saira', op: 'clear', tag: 'оцепенение' }]);
    expect(result.llmApplied).toBe(false);
    expect(adapter.completeChat).not.toHaveBeenCalled();
  });

  it('merges semantic synonyms via the LLM keep-set, clearing the rest', async () => {
    // Модель оставляет один представитель эмоционального кластера + телесное состояние.
    const adapter = stubAdapter('{"Сайра": ["лихорадочное любопытство", "ранен"]}');
    const result = await consolidateStoryConditions({
      ...BASE,
      adapter,
      conditions: {
        saira: [
          cond('лихорадочное любопытство'),
          cond('жгучее любопытство'),
          cond('дикое любопытство'),
          cond('ранен'),
        ],
      },
      presentEntityIds: ['saira'],
    });

    expect(adapter.completeChat).toHaveBeenCalledTimes(1);
    expect(result.llmApplied).toBe(true);
    const cleared = result.clears.map((delta) => delta.tag).sort();
    expect(cleared).toEqual(['дикое любопытство', 'жгучее любопытство']);
  });

  it('falls back to deterministic-only when the LLM returns garbage', async () => {
    const adapter = stubAdapter('totally not json');
    const result = await consolidateStoryConditions({
      ...BASE,
      adapter,
      conditions: {
        saira: [cond('застывшее оцепенение'), cond('застывшее оцепенение с любопытством')],
      },
      presentEntityIds: ['saira'],
    });

    // Детерминированный схлоп сработал (подстрока), LLM-решение отброшено.
    expect(result.clears).toEqual([
      { entityId: 'saira', op: 'clear', tag: 'застывшее оцепенение' },
    ]);
    expect(result.llmApplied).toBe(false);
  });

  it('ignores the model when it paraphrased every keep tag (no real match)', async () => {
    // Модель вернула выдуманные формулировки → keptMatched 0 → её решение не применяем; реальных
    // подстрочных дублей тут нет, значит чистить нечего (никаких ложных снятий).
    const adapter = stubAdapter('{"Сайра": ["смутное волнение"]}');
    const result = await consolidateStoryConditions({
      ...BASE,
      adapter,
      conditions: {
        saira: [cond('лихорадочное любопытство'), cond('парализующий страх')],
      },
      presentEntityIds: ['saira'],
    });

    expect(result.clears).toEqual([]);
  });
});
