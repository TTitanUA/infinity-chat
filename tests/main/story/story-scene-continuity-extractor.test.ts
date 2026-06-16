// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type {
  ProviderAdapter,
  ProviderChatCompletionResult,
  ProviderChatMessage,
} from '@main/providers/types';
import {
  buildStorySceneContinuityDelta,
  extractStorySceneContinuity,
} from '@main/story/story-scene-continuity-extractor';
import type { StoryMechanicsState } from '@shared/story-state';

function baseState(overrides: Partial<StoryMechanicsState['scene']> = {}): StoryMechanicsState {
  return {
    version: 1,
    stats: [],
    flags: {},
    scene: {
      location: 'Двор',
      participants: ['hero'],
      timeBlock: null,
      toneTags: [],
      objective: null,
      establishedFacts: ['игрок вошёл во двор'],
      ...overrides,
    },
  };
}

function capturingAdapter(content: string): {
  readonly adapter: ProviderAdapter;
  readonly calls: ProviderChatMessage[][];
} {
  const calls: ProviderChatMessage[][] = [];
  const adapter: ProviderAdapter = {
    kind: 'mock',
    listModels: async () => [],
    async completeChat(input): Promise<ProviderChatCompletionResult> {
      calls.push([...input.messages]);
      return { content, finishReason: 'stop' };
    },
    // eslint-disable-next-line require-yield
    async *streamChat() {
      throw new Error('streamChat is unused in continuity extraction.');
    },
  };

  return { adapter, calls };
}

const extractorArgs = {
  providerId: 'provider-1',
  model: 'model-1',
  settings: {},
  projectId: 'project-1',
  sessionId: 'session-1',
  playerAction: 'Я выхожу из двора и иду к реке.',
  narratorProse: 'Ты шагаешь по тропинке вдоль реки.',
} as const;

describe('story scene continuity extractor', () => {
  it('parses a fenced JSON continuity payload and sends the Russian extractor prompt', async () => {
    const { adapter, calls } = capturingAdapter(
      '```json\n{"location":"Тропинка у реки","newFacts":["вышел на тропинку"]}\n```',
    );

    const result = await extractStorySceneContinuity({
      adapter,
      currentState: baseState(),
      ...extractorArgs,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.extraction.location).toBe('Тропинка у реки');
      expect(result.extraction.newFacts).toEqual(['вышел на тропинку']);
    }

    const systemText = calls[0]?.find((message) => message.role === 'system')?.content ?? '';
    expect(systemText).toContain('следишь за непрерывностью сцены');
    expect(systemText).not.toContain('scene-state continuity extraction pass');
  });

  it('reports a failure for non-JSON provider output', async () => {
    const { adapter } = capturingAdapter('Просто проза без JSON.');

    const result = await extractStorySceneContinuity({
      adapter,
      currentState: baseState(),
      ...extractorArgs,
    });

    expect(result.ok).toBe(false);
  });

  it('builds a delta for a moved location and fresh facts', () => {
    const delta = buildStorySceneContinuityDelta({
      currentState: baseState(),
      extraction: {
        location: 'Тропинка у реки',
        newFacts: ['вышел на тропинку', 'игрок вошёл во двор'],
      },
    });

    expect(delta).not.toBeNull();
    expect(delta?.scene?.location).toBe('Тропинка у реки');
    // The repeated "игрок вошёл во двор" is already known and must be dropped.
    expect(delta?.scene?.establishedFacts).toEqual(['вышел на тропинку']);
  });

  it('returns null when the location is unchanged and no fresh facts appear', () => {
    const delta = buildStorySceneContinuityDelta({
      currentState: baseState(),
      extraction: {
        location: 'Двор',
        newFacts: ['игрок вошёл во двор'],
      },
    });

    expect(delta).toBeNull();
  });

  it('builds a facts-only delta when the location stays null', () => {
    const delta = buildStorySceneContinuityDelta({
      currentState: baseState(),
      extraction: {
        location: null,
        newFacts: ['игрок заметил тень у воды'],
      },
    });

    expect(delta?.scene?.location).toBeUndefined();
    expect(delta?.scene?.establishedFacts).toEqual(['игрок заметил тень у воды']);
  });
});
