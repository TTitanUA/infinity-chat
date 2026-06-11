// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { runStoryCharacterAgents } from '@main/story/story-character-agent-runner';
import { createPsycheSignalProposalDrafts } from '@main/story/story-psyche-signal-proposals';
import type { Repositories } from '@main/db/repositories';
import type { ProviderAdapter } from '@main/providers/types';
import {
  agent,
  createRunMock,
  makeAgent,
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

  it('normalizes provider entity aliases, noticed drift, and descriptive signal bands', async () => {
    const createRun = createRunMock();
    const repositories = repositoriesWithCreateRun(createRun);
    const adapter = adapterWithContent({
      intent: 'Max studies Hero without moving closer.',
      publicIntent: 'Max watches Hero carefully.',
      noticed: [{ entityId: 'CH_HERO_1', description: 'Hero moves the locked bag.' }],
      imageIntent: {
        audience: 'Hero',
        targetEntityId: 'CH_HERO_1',
        about: 'self',
        aboutEntityId: 'Max',
        desiredShift: 'Hero should see Max as composed.',
        method: 'still posture',
      },
      psycheSignals: [
        {
          targetEntityId: 'Hero',
          kind: 'belief',
          stateKey: 'watching-hero',
          summary: 'Max wonders whether Hero noticed the key.',
          evidence: ['Hero touched the bag.'],
          confidence: 0.82,
          polarity: -0.2,
          band: 'caution',
          rationale: 'The model returned a descriptive band instead of a numeric one.',
        },
        {
          targetEntityId: 'CH_HERO_1',
          kind: 'drive',
          stateKey: 'keep-secret',
          summary: 'Max wants to keep the spare key hidden.',
          evidence: [],
          confidence: 0.9,
          polarity: 0,
          band: null,
          rationale: 'Self-targeted drive should remain private self-context.',
        },
      ],
    });

    const result = await runCharacterAgents(repositories, adapter);

    expect(result.intents).toHaveLength(1);
    expect(result.intents[0]).toMatchObject({
      status: 'ok',
      noticed: 'Hero moves the locked bag.',
      imageIntent: expect.objectContaining({
        targetEntityId: 'actor-player',
        aboutEntityId: null,
      }),
      psycheSignals: [
        expect.objectContaining({
          targetEntityId: 'actor-player',
          band: null,
        }),
        expect.objectContaining({
          targetEntityId: null,
          kind: 'drive',
          stateKey: 'default',
        }),
      ],
    });
  });

  it('normalizes own display name aliases without guessing unknown entity ids', async () => {
    const createRun = createRunMock();
    const customAgent = makeAgent({
      id: 'agent-masked-max',
      entityId: 'actor-max',
      displayName: 'The Quiet One',
      privateNotes: 'The bag contains the spare key.',
    });
    const repositories = repositoriesWithCreateRun(createRun, [customAgent]);
    const adapter = adapterWithContent({
      intent: 'Max keeps his mask.',
      publicIntent: 'Max stays guarded.',
      noticed: ['Hero touches the bag.', 'The stair creaks.'],
      imageIntent: {
        audience: 'Unknown Watcher',
        targetEntityId: 'CH_UNKNOWN_1',
        about: 'self',
        aboutEntityId: 'The Quiet One',
        desiredShift: 'Unknown Watcher should underestimate him.',
        method: 'stillness',
      },
      psycheSignals: [
        {
          targetEntityId: 'CH_UNKNOWN_1',
          kind: 'belief',
          stateKey: 'unknown-watcher',
          summary: 'Max suspects someone unknown is watching.',
          evidence: [],
          confidence: 0.6,
          polarity: -0.1,
          band: null,
          rationale: 'Unknown ids should stay visible for downstream filtering.',
        },
      ],
    });

    const result = await runCharacterAgents(repositories, adapter);

    expect(result.intents).toHaveLength(1);
    expect(result.intents[0]).toMatchObject({
      displayName: 'The Quiet One',
      noticed: 'Hero touches the bag.; The stair creaks.',
      imageIntent: expect.objectContaining({
        targetEntityId: 'CH_UNKNOWN_1',
        aboutEntityId: null,
      }),
      psycheSignals: [
        expect.objectContaining({
          targetEntityId: 'CH_UNKNOWN_1',
        }),
      ],
    });
  });

  it('does not turn self-targeted non-self psyche signals into valid drafts', async () => {
    const createRun = createRunMock();
    const repositories = repositoriesWithCreateRun(createRun);
    const adapter = adapterWithContent({
      intent: 'Max keeps his mask.',
      publicIntent: 'Max stays guarded.',
      psycheSignals: [
        {
          targetEntityId: 'CH_MAX_1',
          kind: 'sentiment',
          stateKey: 'self-sentiment',
          summary: 'Max feels wary of himself.',
          evidence: [],
          confidence: 0.8,
          polarity: -0.3,
          band: null,
          rationale: 'This should stay semantically unsafe downstream.',
        },
      ],
    });

    const result = await runCharacterAgents(repositories, adapter);

    expect(result.intents).toHaveLength(1);
    expect(result.intents[0]?.psycheSignals).toEqual([
      expect.objectContaining({
        kind: 'sentiment',
        targetEntityId: 'actor-max',
      }),
    ]);
    expect(
      createPsycheSignalProposalDrafts({
        characterAgentIntents: result.intents,
        storyEntityRefs,
        holderEntityIds: ['actor-max'],
      }),
    ).toEqual([]);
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
    {
      label: 'unrecognized noticed object',
      content: {
        intent: 'Max tries to recover.',
        publicIntent: 'Max stays quiet.',
        noticed: { entityId: 'CH_HERO_1' },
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

function repositoriesWithCreateRun(
  createRun: ReturnType<typeof createRunMock>,
  agents = [agent],
): Repositories {
  return {
    storyCharacterAgents: {
      listEnabledByEntityIds: vi.fn(async () => agents),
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
