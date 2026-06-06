// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter } from '@main/providers/types';
import type { StoryAgenticPipelineFrame } from '@main/story/story-agentic-runtime';
import {
  resolvePlayerSelfReportHolderEntityId,
  runStoryPlayerSelfReportProposalExtractor,
} from '@main/story/story-player-self-report-proposals';
import type { StoryRuntimeEntityRef } from '@main/story/story-runtime-context';

const storyEntityRefs: StoryRuntimeEntityRef[] = [
  { id: 'actor-player', kindId: 'character', label: 'Player', refSlug: 'CH_PLAYER_1' },
  { id: 'actor-max', kindId: 'character', label: 'Max', refSlug: 'CH_MAX_1' },
  { id: 'entity-sign', kindId: 'item', label: 'Sign', refSlug: 'ITEM_SIGN_1' },
];

describe('resolvePlayerSelfReportHolderEntityId', () => {
  it('returns the only player-controlled actor id', () => {
    expect(resolvePlayerSelfReportHolderEntityId(baseFrame())).toBe('actor-player');
  });

  it('returns null when player-controlled actor targeting is ambiguous', () => {
    expect(
      resolvePlayerSelfReportHolderEntityId(
        baseFrame({
          actors: [
            {
              entityId: 'actor-player',
              controller: 'player',
              roleLabel: 'Player',
              instructions: '',
            },
            {
              entityId: 'actor-second-player',
              controller: 'player',
              roleLabel: 'Second player',
              instructions: '',
            },
          ],
        }),
      ),
    ).toBeNull();
  });
});

describe('runStoryPlayerSelfReportProposalExtractor', () => {
  it('uses completeChat, never streamChat, and returns manual self-report drafts', async () => {
    const completeChat = vi.fn(async () => ({
      content: JSON.stringify({
        proposals: [
          providerProposal({
            proposedValue: {
              summary: 'The player character trusts Max more but hides it.',
              evidence: ['The player self-report says trust is growing but not shown.'],
              confidence: 0.76,
              polarity: 0.45,
              band: 1,
              details: { note: 'kept by helper' },
            },
          }),
        ],
      }),
      finishReason: 'stop',
    }));
    const streamChat = vi.fn((): AsyncIterable<never> => {
      throw new Error('Player self-report proposal extraction must not stream.');
    });
    const adapter = createAdapter({ completeChat, streamChat });

    const drafts = await runStoryPlayerSelfReportProposalExtractor({
      adapter,
      providerId: 'provider-1',
      model: 'story-model',
      settings: { temperature: 0.1 },
      projectId: 'project-1',
      sessionId: 'session-1',
      storyEntityRefs,
      frame: baseFrame(),
    });
    const promptText = JSON.stringify(completeChat.mock.calls[0]?.[0].messages ?? []);

    expect(completeChat).toHaveBeenCalledTimes(1);
    expect(streamChat).not.toHaveBeenCalled();
    expect(promptText).toContain('story player self-report proposal extraction request');
    expect(promptText).toContain('actor-player');
    expect(promptText).toContain('I do not show Max that I trust him more.');
    expect(promptText).toContain(
      'A player motivation can become a drive proposal when it describes persistent private motivation.',
    );
    expect(drafts).toEqual([
      {
        holderEntityId: 'actor-player',
        targetEntityId: 'actor-max',
        kind: 'sentiment',
        stateKey: 'toward-max',
        proposedValue: {
          summary: 'The player character trusts Max more but hides it.',
          evidence: ['The player self-report says trust is growing but not shown.'],
          confidence: 0.76,
          polarity: 0.45,
          band: 1,
          details: { note: 'kept by helper', source: 'playerSelfReport' },
        },
        rationale: 'Direct player-character self-report.',
        source: 'manual',
      },
    ]);
  });

  it('returns manual drive drafts from player self-report provider output', async () => {
    const completeChat = vi.fn(async () => ({
      content: JSON.stringify({
        proposals: [
          providerProposal({
            targetEntityId: 'actor-max',
            kind: 'drive',
            stateKey: 'stay-in-control',
            proposedValue: {
              summary: 'The player character wants to stay in control around Max.',
              evidence: ['The self-report says control matters more than trust.'],
              confidence: 0.72,
              polarity: 0.1,
              band: null,
              details: {},
            },
          }),
        ],
      }),
      finishReason: 'stop',
    }));

    await expect(
      runStoryPlayerSelfReportProposalExtractor({
        adapter: createAdapter({ completeChat }),
        providerId: 'provider-1',
        model: 'story-model',
        settings: {},
        projectId: 'project-1',
        sessionId: 'session-1',
        storyEntityRefs,
        frame: baseFrame({
          playerSelfReport: 'I want to stay in control around Max.',
        }),
      }),
    ).resolves.toEqual([
      expect.objectContaining({
        holderEntityId: 'actor-player',
        targetEntityId: 'actor-max',
        kind: 'drive',
        stateKey: 'stay-in-control',
        source: 'manual',
      }),
    ]);
  });

  it('drops provider proposals for another holder', async () => {
    const completeChat = vi.fn(async () => ({
      content: JSON.stringify({
        proposals: [
          providerProposal({ holderEntityId: 'actor-max', stateKey: 'wrong-holder' }),
          providerProposal({ stateKey: 'right-holder' }),
        ],
      }),
      finishReason: 'stop',
    }));

    await expect(
      runStoryPlayerSelfReportProposalExtractor({
        adapter: createAdapter({ completeChat }),
        providerId: 'provider-1',
        model: 'story-model',
        settings: {},
        projectId: 'project-1',
        sessionId: 'session-1',
        storyEntityRefs,
        frame: baseFrame(),
      }),
    ).resolves.toEqual([expect.objectContaining({ stateKey: 'right-holder' })]);
  });

  it('drops provider proposals with unknown targets', async () => {
    const completeChat = vi.fn(async () => ({
      content: JSON.stringify({
        proposals: [
          providerProposal({ targetEntityId: 'actor-unknown', stateKey: 'unknown-target' }),
          providerProposal({ targetEntityId: 'actor-max', stateKey: 'known-target' }),
          providerProposal({
            targetEntityId: null,
            kind: 'currentThought',
            stateKey: 'known-self-target',
          }),
        ],
      }),
      finishReason: 'stop',
    }));

    await expect(
      runStoryPlayerSelfReportProposalExtractor({
        adapter: createAdapter({ completeChat }),
        providerId: 'provider-1',
        model: 'story-model',
        settings: {},
        projectId: 'project-1',
        sessionId: 'session-1',
        storyEntityRefs,
        frame: baseFrame(),
      }),
    ).resolves.toEqual([
      expect.objectContaining({ stateKey: 'known-target' }),
      expect.objectContaining({ kind: 'currentThought', stateKey: 'known-self-target' }),
    ]);
  });

  it('returns empty drafts without a provider call for empty self-report or ambiguous player actors', async () => {
    const completeChat = vi.fn(async () => ({
      content: JSON.stringify({ proposals: [providerProposal()] }),
      finishReason: 'stop',
    }));
    const adapter = createAdapter({ completeChat });

    await expect(
      runStoryPlayerSelfReportProposalExtractor({
        adapter,
        providerId: 'provider-1',
        model: 'story-model',
        settings: {},
        projectId: 'project-1',
        sessionId: 'session-1',
        storyEntityRefs,
        frame: baseFrame({ playerSelfReport: '   ' }),
      }),
    ).resolves.toEqual([]);
    await expect(
      runStoryPlayerSelfReportProposalExtractor({
        adapter,
        providerId: 'provider-1',
        model: 'story-model',
        settings: {},
        projectId: 'project-1',
        sessionId: 'session-1',
        storyEntityRefs,
        frame: baseFrame({
          actors: [
            {
              entityId: 'actor-player',
              controller: 'player',
              roleLabel: 'Player',
              instructions: '',
            },
            {
              entityId: 'actor-second-player',
              controller: 'player',
              roleLabel: 'Second player',
              instructions: '',
            },
          ],
        }),
      }),
    ).resolves.toEqual([]);

    expect(completeChat).not.toHaveBeenCalled();
  });
});

function createAdapter(input: {
  readonly completeChat: ProviderAdapter['completeChat'];
  readonly streamChat?: ProviderAdapter['streamChat'];
}): ProviderAdapter {
  return {
    kind: 'mock',
    listModels: async () => [],
    completeChat: input.completeChat,
    streamChat:
      input.streamChat ??
      vi.fn((): AsyncIterable<never> => {
        throw new Error('Player self-report proposal extraction must not stream.');
      }),
  };
}

function providerProposal(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    holderEntityId: 'actor-player',
    targetEntityId: 'actor-max',
    kind: 'sentiment',
    stateKey: 'toward-max',
    proposedValue: {
      summary: 'The player character trusts Max more but hides it.',
      evidence: ['The player self-report says trust is growing but not shown.'],
      confidence: 0.76,
      polarity: 0.45,
      band: 1,
      details: {},
    },
    rationale: 'Direct player-character self-report.',
    ...overrides,
  };
}

function baseFrame(
  overrides: Partial<{
    readonly playerSelfReport: string;
    readonly actors: StoryAgenticPipelineFrame['actors'];
  }> = {},
): StoryAgenticPipelineFrame {
  return {
    input: {
      rawInput: 'I smile at Max. (Я: I do not show Max that I trust him more.)',
      playerAction: 'I smile at Max.',
      playerSelfReport:
        overrides.playerSelfReport ?? 'I do not show Max that I trust him more.',
      oocDirective: '',
    },
    actors: overrides.actors ?? [
      {
        entityId: 'actor-player',
        controller: 'player',
        roleLabel: 'Player',
        instructions: 'Player controls this character.',
      },
      {
        entityId: 'actor-max',
        controller: 'ai-personal',
        roleLabel: 'Max',
        instructions: '',
      },
    ],
    planner: {
      beat: 'Max tests whether the player is calm.',
      focusActors: ['CH_MAX_1'],
      constraints: [],
      tone: 'quiet tension',
      orderHints: [],
      rationale: null,
    },
    composer: {
      eventSummary: 'The player smiles while hiding growing trust.',
      orderedEvents: ['player smiles'],
      characterBeats: [],
      writerInstructions: ['Render only observable behavior.'],
      unresolvedConflicts: [],
    },
  };
}
