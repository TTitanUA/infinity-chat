// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { extractStoryStateDelta } from '@main/story/story-state-delta-extractor';
import { ProviderError } from '@main/providers/provider-errors';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { StoryMechanicsState } from '@shared/story-state';

const currentState: StoryMechanicsState = {
  version: 1,
  stats: [
    { id: 'curiosity', label: 'Curiosity', min: -3, max: 3, value: 1 },
    { id: 'trust', label: 'Trust', min: -3, max: 3, value: 0 },
  ],
  flags: { metAnna: true },
  scene: {
    location: 'Courtyard',
    participants: ['player', 'anna'],
    timeBlock: 'evening',
    toneTags: ['quiet'],
    objective: 'Learn why the fountain glows.',
  },
};

function createExtractorInput(adapter: ProviderAdapter) {
  return {
    adapter,
    projectId: 'project-1',
    sessionId: 'session-1',
    providerId: 'provider-1',
    model: 'story-model',
    settings: { temperature: 0.2 },
    currentState,
    userAction: 'Я спрашиваю Анну о фонтане.',
    narratorProse: 'Анна понижает голос и признается, что видела свет вчера.',
  } as const;
}

describe('extractStoryStateDelta', () => {
  it('calls the provider with a strict JSON-only mechanics prompt', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        yield {
          type: 'delta',
          delta:
            '{"version":1,"stats":[],"flags":[],"debug":{"mechanicsUsed":["none"],"rationale":"No visible mechanics change."}}',
        };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };

    const result = await extractStoryStateDelta(createExtractorInput(adapter));

    expect(result.ok).toBe(true);
    expect(capturedMessages).toHaveLength(1);
    expect(capturedMessages[0]).toHaveLength(2);
    expect(capturedMessages[0]?.[0]).toMatchObject({ role: 'system' });
    expect(capturedMessages[0]?.[0]?.content).toContain('JSON only');
    expect(capturedMessages[0]?.[0]?.content).toContain('storyMechanicsStateDeltaSchema');
    expect(capturedMessages[0]?.[0]?.content).toContain('Do not include prose');
    expect(capturedMessages[0]?.[1]?.content).toContain('projectId: project-1');
    expect(capturedMessages[0]?.[1]?.content).toContain('sessionId: session-1');
    expect(capturedMessages[0]?.[1]?.content).toContain('"curiosity"');
    expect(capturedMessages[0]?.[1]?.content).toContain('Я спрашиваю Анну');
    expect(capturedMessages[0]?.[1]?.content).toContain('Анна понижает голос');
  });

  it('accumulates streamed JSON chunks, parses, validates, and returns raw text', async () => {
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: '{"version":1,"stats":[{"id":"curiosity",' };
        yield { type: 'delta', delta: '"delta":1,"reason":"Asked a direct question"}],"flags":[' };
        yield {
          type: 'delta',
          delta: '{"id":"pressedAnna","value":true}],"scene":{"objective":"Understand Anna"}',
        };
        yield {
          type: 'delta',
          delta:
            ',"debug":{"mechanicsUsed":["curiosity"],"rationale":"Questioning increases curiosity."}}',
        };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };

    const result = await extractStoryStateDelta(createExtractorInput(adapter));

    expect(result).toEqual({
      ok: true,
      rawText:
        '{"version":1,"stats":[{"id":"curiosity","delta":1,"reason":"Asked a direct question"}],"flags":[{"id":"pressedAnna","value":true}],"scene":{"objective":"Understand Anna"},"debug":{"mechanicsUsed":["curiosity"],"rationale":"Questioning increases curiosity."}}',
      delta: {
        version: 1,
        stats: [{ id: 'curiosity', delta: 1, reason: 'Asked a direct question' }],
        flags: [{ id: 'pressedAnna', value: true }],
        scene: { objective: 'Understand Anna' },
        debug: {
          mechanicsUsed: ['curiosity'],
          rationale: 'Questioning increases curiosity.',
        },
      },
    });
  });

  it('returns a non-fatal failure for invalid JSON or invalid delta schema', async () => {
    const invalidJsonAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: '{not json' };
      },
    };
    const invalidSchemaAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: '{"version":1,"stats":[],"flags":[]}' };
      },
    };

    await expect(extractStoryStateDelta(createExtractorInput(invalidJsonAdapter))).resolves.toEqual(
      expect.objectContaining({
        ok: false,
        rawText: '{not json',
        error: expect.stringContaining('Invalid JSON'),
      }),
    );
    await expect(
      extractStoryStateDelta(createExtractorInput(invalidSchemaAdapter)),
    ).resolves.toEqual(
      expect.objectContaining({
        ok: false,
        rawText: '{"version":1,"stats":[],"flags":[]}',
        error: expect.stringContaining('Invalid mechanics delta'),
      }),
    );
  });

  it('returns a non-fatal failure when the provider request fails', async () => {
    const providerError = new ProviderError({
      code: 'provider_network',
      message: 'network down',
      retryable: true,
    });
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: '{"version":1,' };
        throw providerError;
      },
    };

    await expect(extractStoryStateDelta(createExtractorInput(adapter))).resolves.toEqual({
      ok: false,
      rawText: '{"version":1,',
      error: 'Provider extraction failed: network down',
    });
  });
});
