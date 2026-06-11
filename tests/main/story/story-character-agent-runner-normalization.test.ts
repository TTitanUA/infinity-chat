// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { runStoryCharacterAgents } from '@main/story/story-character-agent-runner';
import type { Repositories } from '@main/db/repositories';
import type { ProviderAdapter } from '@main/providers/types';
import {
  agent,
  createRunMock,
  project,
  recentMessages,
  sceneSetup,
  session,
  state,
  storyEntityRefs,
  userMessage,
} from './story-character-agent-runner-test-utils';

describe('runStoryCharacterAgents intent normalization', () => {
  it('normalizes empty nullable ids and scalar intent drift before strict parsing', async () => {
    const createRun = createRunMock();
    const repositories = repositoriesWithCreateRun(createRun);
    const adapter = adapterWithContent({
      intent: 'Max keeps his hands still.',
      publicIntent: 'Max tries to seem composed.',
      imageIntent: {
        audience: 'Hero',
        targetEntityId: '',
        about: 'self',
        aboutEntityId: '',
        desiredShift: 'Hero should see Max as calm.',
        method: 'steady posture',
      },
      psycheSignals: [
        {
          targetEntityId: '',
          kind: 'sentiment',
          stateKey: 'guarded-warmth',
          summary: 'Max feels guarded warmth toward Hero.',
          evidence: 'Hero did not open the bag.',
          confidence: '0.82',
          polarity: '0.35',
          band: '1',
          rationale: 'Max is cautiously reassured.',
        },
      ],
      publicConstraints: 'do not mention the bag',
    });

    const result = await runCharacterAgents(repositories, adapter);

    expect(result.intents).toHaveLength(1);
    expect(result.intents[0]).toMatchObject({
      status: 'ok',
      imageIntent: expect.objectContaining({
        targetEntityId: null,
        aboutEntityId: null,
      }),
      publicConstraints: ['do not mention the bag'],
      psycheSignals: [
        expect.objectContaining({
          targetEntityId: null,
          evidence: ['Hero did not open the bag.'],
          confidence: 0.82,
          polarity: 0.35,
          band: 1,
        }),
      ],
    });
    expect(createRun).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'ok',
        sanitizedIntent: expect.objectContaining({
          imageIntent: expect.objectContaining({
            targetEntityId: null,
            aboutEntityId: null,
          }),
          publicConstraints: ['do not mention the bag'],
        }),
      }),
    );
  });

  it('records an error run for truly invalid psyche signal kinds', async () => {
    const createRun = createRunMock();
    const repositories = repositoriesWithCreateRun(createRun);
    const adapter = adapterWithContent({
      intent: 'Max tries to recover.',
      publicIntent: 'Max stays quiet.',
      psycheSignals: [{ kind: 'mood', summary: 'bad' }],
    });

    const result = await runCharacterAgents(repositories, adapter);

    expect(result.intents).toEqual([]);
    expect(result.debugRuns).toEqual([
      expect.objectContaining({
        status: 'error',
        error: 'Character agent returned an invalid sanitized intent.',
      }),
    ]);
    expect(createRun).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'error',
        sanitizedIntent: expect.objectContaining({
          status: 'error',
          error: 'Character agent returned an invalid sanitized intent.',
        }),
        error: { message: 'Character agent returned an invalid sanitized intent.' },
      }),
    );
  });

  it.each([
    {
      label: 'string imageIntent',
      content: {
        intent: 'Max tries to recover.',
        publicIntent: 'Max stays quiet.',
        imageIntent: 'Max wants Hero to see him as calm.',
      },
    },
    {
      label: 'object psycheSignals',
      content: {
        intent: 'Max tries to recover.',
        publicIntent: 'Max stays quiet.',
        psycheSignals: {
          kind: 'currentThought',
          summary: 'Max wants to leave.',
        },
      },
    },
  ])('records an error run for malformed structured containers: $label', async ({ content }) => {
    const createRun = createRunMock();
    const repositories = repositoriesWithCreateRun(createRun);
    const adapter = adapterWithContent(content);

    const result = await runCharacterAgents(repositories, adapter);

    expect(result.intents).toEqual([]);
    expect(result.debugRuns).toEqual([
      expect.objectContaining({
        status: 'error',
        error: 'Character agent returned an invalid sanitized intent.',
      }),
    ]);
    expect(createRun).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'error',
        error: { message: 'Character agent returned an invalid sanitized intent.' },
      }),
    );
  });
});

function repositoriesWithCreateRun(createRun: ReturnType<typeof createRunMock>): Repositories {
  return {
    storyCharacterAgents: {
      listEnabledByEntityIds: vi.fn(async () => [agent]),
      createRun,
    },
    storySubjective: {
      listStatesForHolders: vi.fn(async () => []),
    },
  } as unknown as Repositories;
}

function adapterWithContent(content: unknown): ProviderAdapter {
  return {
    kind: 'mock',
    listModels: async () => [],
    completeChat: vi.fn(async () => ({
      content: JSON.stringify(content),
      finishReason: 'stop',
    })),
    streamChat() {
      throw new Error('Hidden character agent passes should not use streamChat.');
    },
  };
}

function runCharacterAgents(repositories: Repositories, adapter: ProviderAdapter) {
  return runStoryCharacterAgents({
    repositories,
    adapter,
    providerId: 'provider-1',
    model: 'model-1',
    settings: {},
    project,
    session,
    userMessage,
    narratorAssistantMessageId: 'message-assistant-1',
    turnRunId: 'turn-run-1',
    recentMessages,
    sceneSetup,
    state,
    storyEntityRefs,
  });
}
