// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import { runStoryV2PlayerSelfReportExtractor } from '@main/story/story-v2-player-self-report-extract';
import type { StoryRuntimeEntityRef } from '@main/story/story-runtime-context';

const ENTITY_REFS: StoryRuntimeEntityRef[] = [
  { id: 'hero', kindId: 'character', label: 'Артём', refSlug: 'hero', name: 'Артём' } as never,
  { id: 'alina', kindId: 'character', label: 'Алина', refSlug: 'alina', name: 'Алина' } as never,
];

const ENTITY_LABELS = new Map([
  ['hero', 'Артём'],
  ['alina', 'Алина'],
]);

function adapterReturning(...contents: string[]): ProviderAdapter {
  const queue = [...contents];
  const completeChat = vi.fn(
    async (): Promise<ProviderChatCompletionResult> => ({
      content: queue.shift() ?? 'junk',
      finishReason: 'stop',
    }),
  );

  return { kind: 'mock', listModels: vi.fn(), completeChat, streamChat: vi.fn() } as never;
}

describe('runStoryV2PlayerSelfReportExtractor', () => {
  it('structures the player self-report into proposals for the player holder, dropping other holders', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        proposals: [
          {
            holderEntityId: 'hero',
            targetEntityId: 'alina',
            kind: 'sentiment',
            stateKey: 'trust',
            proposedValue: {
              summary: 'Артём в ярости на Алину за ложь.',
              evidence: ['игрок написал: я в ярости на неё'],
              confidence: 0.85,
              polarity: -1,
              band: null,
              details: {},
            },
            rationale: 'прямые слова игрока',
          },
          // Hallucinated draft for another holder — must be dropped by player isolation.
          {
            holderEntityId: 'alina',
            targetEntityId: 'hero',
            kind: 'sentiment',
            stateKey: 'leak',
            proposedValue: { summary: 'ЛИШНЕЕ-про-Алину', evidence: ['x'], confidence: 0.8 },
            rationale: '',
          },
        ],
      }),
    );

    const drafts = await runStoryV2PlayerSelfReportExtractor({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      storyEntityRefs: ENTITY_REFS,
      playerEntityId: 'hero',
      selfReport: 'я в ярости на неё за ложь',
      currentSubjectiveRows: [],
      entityLabels: ENTITY_LABELS,
    });

    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({
      holderEntityId: 'hero',
      targetEntityId: 'alina',
      kind: 'sentiment',
    });
  });

  it('builds a first-person Russian prompt with the player id and the verbatim self-report', async () => {
    const adapter = adapterReturning(JSON.stringify({ proposals: [] }));

    await runStoryV2PlayerSelfReportExtractor({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      storyEntityRefs: ENTITY_REFS,
      playerEntityId: 'hero',
      selfReport: 'я решаю довериться Алине, несмотря на страх',
      currentSubjectiveRows: [],
      entityLabels: ENTITY_LABELS,
    });

    const call = (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as {
      messages: { content: string }[];
    };
    const prompt = call.messages.map((message) => message.content).join('\n');

    expect(prompt).toContain('hero: Артём');
    expect(prompt).toContain('Персонаж игрока');
    expect(prompt).toContain('я решаю довериться Алине, несмотря на страх');
  });
});
