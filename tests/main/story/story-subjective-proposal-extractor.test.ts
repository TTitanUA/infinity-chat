// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import {
  parseStorySubjectiveProposalExtraction,
  runStorySubjectiveProposalExtractor,
  type ParseStorySubjectiveProposalExtractionInput,
  type RunStorySubjectiveProposalExtractorInput,
} from '@main/story/story-subjective-proposal-extractor';
import type { ProviderAdapter } from '@main/providers/types';
import type { StorySubjectiveStateRow } from '@main/db/schema';
import type { StoryCharacterAgentIntent } from '@shared/story-character-agents';

const baseParseInput: ParseStorySubjectiveProposalExtractionInput = {
  knownEntityIds: ['actor-player', 'actor-max', 'entity-sign'],
};

function validProposal(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    holderEntityId: 'actor-max',
    targetEntityId: 'actor-player',
    kind: 'sentiment',
    stateKey: 'toward-player',
    proposedValue: {
      summary: 'Max is wary of the player after the direct question.',
      evidence: ['Max answers shortly after the player presses him.'],
      confidence: 0.74,
      polarity: -0.35,
      band: -1,
      details: { source: 'agentic-turn' },
    },
    rationale: 'The final prose and agent intent both show guarded behavior.',
    ...overrides,
  };
}

describe('parseStorySubjectiveProposalExtraction', () => {
  it('parses fenced JSON proposals into valid drafts', () => {
    const rawText = ['```json', JSON.stringify({ proposals: [validProposal()] }), '```'].join('\n');

    const drafts = parseStorySubjectiveProposalExtraction(rawText, baseParseInput);

    expect(drafts).toEqual([
      {
        holderEntityId: 'actor-max',
        targetEntityId: 'actor-player',
        kind: 'sentiment',
        stateKey: 'toward-player',
        proposedValue: {
          summary: 'Max is wary of the player after the direct question.',
          evidence: ['Max answers shortly after the player presses him.'],
          confidence: 0.74,
          polarity: -0.35,
          band: -1,
          details: { source: 'agentic-turn' },
        },
        rationale: 'The final prose and agent intent both show guarded behavior.',
      },
    ]);
  });

  it('skips unknown subjective kinds without throwing', () => {
    const rawText = JSON.stringify({
      proposals: [
        validProposal({ kind: 'mood-ring' }),
        validProposal({ stateKey: 'valid-after-invalid' }),
      ],
    });

    expect(parseStorySubjectiveProposalExtraction(rawText, baseParseInput)).toEqual([
      expect.objectContaining({ stateKey: 'valid-after-invalid' }),
    ]);
  });

  it('skips proposals whose holder is not a known scene actor or entity', () => {
    const rawText = JSON.stringify({
      proposals: [
        validProposal({ holderEntityId: 'actor-unknown' }),
        validProposal({ stateKey: 'known-holder' }),
      ],
    });

    expect(parseStorySubjectiveProposalExtraction(rawText, baseParseInput)).toEqual([
      expect.objectContaining({ stateKey: 'known-holder' }),
    ]);
  });

  it('skips proposals whose target is not a known scene actor or entity', () => {
    const rawText = JSON.stringify({
      proposals: [
        validProposal({ targetEntityId: 'entity-unknown' }),
        validProposal({ targetEntityId: 'actor-player', stateKey: 'known-target' }),
      ],
    });

    expect(parseStorySubjectiveProposalExtraction(rawText, baseParseInput)).toEqual([
      expect.objectContaining({ targetEntityId: 'actor-player', stateKey: 'known-target' }),
    ]);
  });

  it('skips directed proposals that violate subjective identity invariants', () => {
    const rawText = JSON.stringify({
      proposals: [
        validProposal({ targetEntityId: null, kind: 'sentiment', stateKey: 'missing-target' }),
        validProposal({ targetEntityId: 'actor-max', kind: 'phantom', stateKey: 'self-phantom' }),
        validProposal({ targetEntityId: 'actor-max', kind: 'belief', stateKey: 'self-belief' }),
        validProposal({
          targetEntityId: 'actor-player',
          kind: 'drive',
          stateKey: 'pre-normalized-drive',
        }),
      ],
    });

    expect(parseStorySubjectiveProposalExtraction(rawText, baseParseInput)).toEqual([
      expect.objectContaining({ kind: 'belief', stateKey: 'self-belief' }),
      expect.objectContaining({ kind: 'drive', stateKey: 'pre-normalized-drive' }),
    ]);
  });

  it('accepts drive proposals from extractor JSON before common normalization', () => {
    const rawText = JSON.stringify({
      proposals: [
        validProposal({
          targetEntityId: 'actor-player',
          kind: 'drive',
          stateKey: 'control-mask',
          proposedValue: {
            summary: 'Max wants to keep control of the negotiation.',
            evidence: ['Max redirects the question twice.'],
            confidence: 0.68,
            polarity: 0.2,
            band: null,
            details: {},
          },
          rationale: 'Private persistent motivation inferred from repeated choices.',
        }),
      ],
    });

    expect(parseStorySubjectiveProposalExtraction(rawText, baseParseInput)).toEqual([
      expect.objectContaining({
        targetEntityId: 'actor-player',
        kind: 'drive',
        stateKey: 'control-mask',
      }),
    ]);
  });

  it('skips proposals with confidence outside the shared schema range', () => {
    const rawText = JSON.stringify({
      proposals: [
        validProposal({
          proposedValue: {
            summary: 'Too certain.',
            evidence: ['Unsupported certainty.'],
            confidence: 1.2,
            polarity: 0,
            band: null,
            details: {},
          },
        }),
        validProposal({ stateKey: 'valid-confidence' }),
      ],
    });

    expect(parseStorySubjectiveProposalExtraction(rawText, baseParseInput)).toEqual([
      expect.objectContaining({ stateKey: 'valid-confidence' }),
    ]);
  });

  it('skips proposals with private or raw provider fields nested in details', () => {
    const rawText = JSON.stringify({
      proposals: [
        validProposal({
          proposedValue: {
            summary: 'Leaky provider state.',
            evidence: ['The model tried to store raw internals.'],
            confidence: 0.5,
            polarity: 0,
            band: null,
            details: {
              rawProviderOutput: 'SECRET_EXTRACTOR_DETAIL',
            },
          },
        }),
        validProposal({ stateKey: 'valid-after-private-details' }),
      ],
    });

    expect(parseStorySubjectiveProposalExtraction(rawText, baseParseInput)).toEqual([
      expect.objectContaining({ stateKey: 'valid-after-private-details' }),
    ]);
  });

  it('returns an empty array when no valid proposals are present', () => {
    const rawText = JSON.stringify({
      proposals: [
        validProposal({ holderEntityId: 'missing-holder' }),
        validProposal({
          proposedValue: {
            summary: '',
            evidence: [],
            confidence: 0.5,
            polarity: 0,
            band: null,
            details: {},
          },
        }),
      ],
    });

    expect(parseStorySubjectiveProposalExtraction(rawText, baseParseInput)).toEqual([]);
  });
});

describe('runStorySubjectiveProposalExtractor', () => {
  it('uses completeChat, never streamChat, and sends only sanitized prompt artifacts', async () => {
    const completeChat = vi.fn(async () => ({
      content: JSON.stringify({ proposals: [validProposal()] }),
      finishReason: 'stop',
    }));
    const streamChat = vi.fn((): AsyncIterable<never> => {
      throw new Error('Subjective proposal extraction must not use streamChat.');
    });
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat,
      streamChat,
    };
    const characterIntent = {
      entityId: 'actor-max',
      displayName: 'Max',
      status: 'ok',
      intent: 'Hide his nerves.',
      line: 'You are late.',
      feeling: 'nervous but controlled',
      noticed: 'the player smiles too calmly',
      imageIntent: {
        audience: 'player',
        targetEntityId: 'actor-player',
        about: 'self',
        aboutEntityId: null,
        desiredShift: 'appear indifferent',
        method: 'short answer',
      },
      psycheSignals: [
        {
          targetEntityId: 'actor-player',
          kind: 'sentiment',
          stateKey: 'warmth',
          summary: 'Max warms toward the player but keeps it hidden.',
          evidence: ['The player smiles without escalating.'],
          confidence: 0.8,
          polarity: 0.5,
          band: 1,
          rationale: 'Self-report from Max.',
        },
      ],
      publicIntent: 'Max tries to look indifferent.',
      speech: 'You are late.',
      action: 'leans on the doorframe',
      visibleEmotion: 'controlled calm',
      publicConstraints: [],
      error: null,
      privateNotes: 'PRIVATE_MAX_SECRET waited for the player.',
    } satisfies StoryCharacterAgentIntent & { readonly privateNotes: string };
    const input: RunStorySubjectiveProposalExtractorInput = {
      adapter,
      providerId: 'provider-1',
      model: 'story-model',
      settings: { temperature: 0.1 },
      projectId: 'project-1',
      sessionId: 'session-1',
      storyEntityRefs: [
        { id: 'actor-player', kindId: 'character', label: 'Player', refSlug: 'CH_PLAYER_1' },
        { id: 'actor-max', kindId: 'character', label: 'Max', refSlug: 'CH_MAX_1' },
        { id: 'actor-nora', kindId: 'character', label: 'Nora', refSlug: 'CH_NORA_1' },
        {
          id: 'actor-off-scene',
          kindId: 'character',
          label: 'Off Scene',
          refSlug: 'CH_OFF_SCENE_1',
        },
        { id: 'entity-sign', kindId: 'object', label: 'Sign', refSlug: 'OBJ_SIGN_1' },
      ],
      presentEntityIds: ['actor-player', 'actor-max', 'actor-nora'],
      frame: {
        input: {
          rawInput: 'I smile at Max. (OOC: Keep it tense.)',
          playerAction: 'I smile at Max.',
          playerSelfReport: 'I do not show Max that I trust him more.',
          oocDirective: 'Keep it tense.',
        },
        actors: [
          {
            entityId: 'actor-player',
            controller: 'player',
            roleLabel: 'Hero',
            instructions: 'Player controls Hero.',
          },
          {
            entityId: 'actor-max',
            controller: 'ai-personal',
            roleLabel: 'Max',
            instructions: '',
          },
        ],
        planner: {
          beat: 'Max tests whether the hero is calm.',
          focusActors: ['CH_MAX_1'],
          constraints: ['Keep OOC out of visible dialogue.'],
          tone: 'quiet tension',
          orderHints: ['hero then max'],
          rationale: null,
        },
        composer: {
          eventSummary: 'The hero smiles, and Max hides his nerves behind a short answer.',
          orderedEvents: ['hero smiles', 'max answers shortly'],
          characterBeats: [
            {
              actor: 'Max',
              outcome: 'hides his nerves',
              line: 'You are late.',
              visibleEmotion: 'controlled calm',
            },
          ],
          writerInstructions: ['Render only observable behavior.'],
          unresolvedConflicts: [],
        },
      },
      characterAgentIntents: [characterIntent],
      finalAssistantText: 'You smile at Max, and he answers shortly, as if none of this matters.',
      currentSubjectiveRows: [
        subjectiveRow({
          holderEntityId: 'actor-max',
          targetEntityId: 'actor-player',
          summary: 'Max already distrusts the player.',
        }),
        subjectiveRow({
          id: 'actor-max-drive-default',
          holderEntityId: 'actor-max',
          targetEntityId: null,
          kind: 'drive',
          stateKey: 'default',
          summary: 'Max wants to keep control of the negotiation.',
        }),
        subjectiveRow({
          id: 'actor-max-drive-directed',
          holderEntityId: 'actor-max',
          targetEntityId: 'actor-player',
          kind: 'drive',
          stateKey: 'directed-drive',
          summary: 'SECRET_DIRECTED_DRIVE_ROW',
        }),
        subjectiveRow({
          id: 'actor-off-scene-drive-default',
          holderEntityId: 'actor-off-scene',
          targetEntityId: null,
          kind: 'drive',
          stateKey: 'default',
          summary: 'SECRET_OFF_SCENE_DRIVE_ROW',
        }),
        subjectiveRow({
          holderEntityId: 'actor-max',
          targetEntityId: 'actor-off-scene',
          summary: 'SECRET_OFF_SCENE_SUBJECTIVE_ROW',
        }),
        subjectiveRow({
          id: 'actor-max-currentThought-legacy',
          holderEntityId: 'actor-max',
          targetEntityId: null,
          kind: 'currentThought',
          stateKey: 'legacy-thought',
          updatedAt: '2026-06-05T10:04:00.000Z',
          summary: 'SECRET_LEGACY_CURRENT_THOUGHT_ROW',
        }),
        subjectiveRow({
          id: 'actor-max-currentThought-directed',
          holderEntityId: 'actor-max',
          targetEntityId: 'actor-player',
          kind: 'currentThought',
          stateKey: 'default',
          updatedAt: '2026-06-05T10:05:00.000Z',
          summary: 'SECRET_DIRECTED_CURRENT_THOUGHT_ROW',
        }),
        subjectiveRow({
          id: 'actor-max-currentThought-expired',
          holderEntityId: 'actor-max',
          targetEntityId: null,
          kind: 'currentThought',
          stateKey: 'default',
          updatedAt: '2026-06-05T10:02:00.000Z',
          summary: 'SECRET_EXPIRED_CURRENT_THOUGHT_ROW',
          details: { currentThoughtLifecycle: 'expired' },
        }),
        subjectiveRow({
          id: 'actor-nora-currentThought-suppressed',
          holderEntityId: 'actor-nora',
          targetEntityId: null,
          kind: 'currentThought',
          stateKey: 'default',
          updatedAt: '2026-06-05T10:02:00.000Z',
          summary: 'SECRET_SUPPRESSED_CURRENT_THOUGHT_ROW',
          details: { currentThoughtLifecycle: 'suppressed' },
        }),
        subjectiveRow({
          id: 'actor-player-currentThought-refocused',
          holderEntityId: 'actor-player',
          targetEntityId: null,
          kind: 'currentThought',
          stateKey: 'default',
          updatedAt: '2026-06-05T10:02:00.000Z',
          summary: 'The hero refocuses on keeping the smile steady.',
          details: { currentThoughtLifecycle: 'refocused' },
        }),
      ],
    };

    const drafts = await runStorySubjectiveProposalExtractor(input);
    const promptMessages = completeChat.mock.calls[0]?.[0].messages ?? [];
    const promptText = JSON.stringify(promptMessages);
    const systemPrompt = promptMessages.find((message) => message.role === 'system')?.content ?? '';
    const userPrompt = promptMessages.find((message) => message.role === 'user')?.content ?? '';
    const currentSubjectiveRowsPrompt = userPrompt.slice(
      userPrompt.indexOf('Current subjective rows JSON:'),
    );

    expect(drafts).toEqual([expect.objectContaining({ stateKey: 'toward-player' })]);
    expect(completeChat).toHaveBeenCalledTimes(1);
    expect(streamChat).not.toHaveBeenCalled();
    expect(promptText).toContain('imageIntent');
    expect(promptText).toContain('psycheSignals');
    expect(promptText).toContain('Max warms toward the player but keeps it hidden.');
    expect(promptText).toContain('Self-report from Max.');
    expect(systemPrompt).toContain('Treat frame.input.playerSelfReport as holder self-report');
    expect(systemPrompt).toContain('manual player self-report or NPC psyche signal drafts');
    expect(systemPrompt).toContain(
      'Deterministic imageIntent drafts may already cover desiredImage changes.',
    );
    expect(systemPrompt).toContain(
      'Do not create near-duplicate desiredImage proposals for the same holder/audience/image attempt, even with a different stateKey.',
    );
    expect(systemPrompt).toContain(
      'Deterministic image-poise drafts may already cover phantom changes.',
    );
    expect(systemPrompt).toContain(
      'Do not duplicate the same audience/target/image attempt as phantom, even with a different stateKey.',
    );
    expect(systemPrompt).toContain(
      'Use currentThought lifecycle markers as review-first proposal metadata, not as a scheduler or automatic expiry job.',
    );
    expect(systemPrompt).toContain(
      'currentThought inactive markers: details.currentThoughtLifecycle "cleared" means no active private thought remains, "expired" means the prior thought is stale, and "suppressed" means the thought should not be used as prompt context.',
    );
    expect(systemPrompt).toContain(
      'currentThought active marker: details.currentThoughtLifecycle "refocused" means a new active private thought deliberately replaces the older focus.',
    );
    expect(systemPrompt).toContain(
      'drive is a private persistent motivation/drive, self-only with stateKey "default"',
    );
    expect(systemPrompt).toContain(
      'Drive may shape intent, restraint, speech/action choice, and future self-report, but it is not public truth or literal prose to leak.',
    );
    expect(systemPrompt).toContain(
      'Все proposedValue.summary, proposedValue.evidence и rationale пиши на русском языке проекта; JSON-ключи остаются как в схеме.',
    );
    expect(systemPrompt).toContain(
      'Не оставляй безымянные местоимения про присутствующих персонажей: если предложение о ком-то конкретном, называй targetEntityId через имя или refSlug в summary/rationale.',
    );
    expect(systemPrompt).toContain(
      'currentThought и drive описывают внутренний слот holder self/default; если смысл про отношение holder к другому персонажу, создай отдельный направленный sentiment, belief, phantom или desiredImage proposal с targetEntityId.',
    );
    expect(promptText).toContain('playerSelfReport');
    expect(promptText).toContain('I do not show Max that I trust him more.');
    expect(systemPrompt).toContain(
      'Treat characterAgentIntents[].psycheSignals as holder self-reports',
    );
    expect(promptText).toContain('nervous but controlled');
    expect(promptText).toContain('the player smiles too calmly');
    expect(promptText).toContain('The hero smiles, and Max hides his nerves');
    expect(promptText).toContain('You smile at Max, and he answers shortly');
    expect(currentSubjectiveRowsPrompt).toContain(
      'The hero refocuses on keeping the smile steady.',
    );
    expect(promptText).toContain('Max already distrusts the player.');
    expect(currentSubjectiveRowsPrompt).toContain('Max wants to keep control of the negotiation.');
    expect(currentSubjectiveRowsPrompt).toContain('"kind":"drive"');
    expect(currentSubjectiveRowsPrompt).toContain('"stateKey":"default"');
    expect(currentSubjectiveRowsPrompt).not.toContain('SECRET_DIRECTED_DRIVE_ROW');
    expect(currentSubjectiveRowsPrompt).not.toContain('SECRET_OFF_SCENE_DRIVE_ROW');
    expect(currentSubjectiveRowsPrompt).not.toContain('SECRET_EXPIRED_CURRENT_THOUGHT_ROW');
    expect(currentSubjectiveRowsPrompt).not.toContain('SECRET_SUPPRESSED_CURRENT_THOUGHT_ROW');
    expect(currentSubjectiveRowsPrompt).not.toContain('currentThoughtLifecycle');
    expect(currentSubjectiveRowsPrompt).not.toContain('SECRET_LEGACY_CURRENT_THOUGHT_ROW');
    expect(currentSubjectiveRowsPrompt).not.toContain('actor-max-currentThought-legacy');
    expect(currentSubjectiveRowsPrompt).not.toContain('legacy-thought');
    expect(currentSubjectiveRowsPrompt).not.toContain('SECRET_DIRECTED_CURRENT_THOUGHT_ROW');
    expect(promptText).not.toContain('SECRET_OFF_SCENE_SUBJECTIVE_ROW');
    expect(currentSubjectiveRowsPrompt).not.toContain('actor-off-scene');
    expect(promptText).not.toContain('PRIVATE_MAX_SECRET');
    expect(promptText).not.toContain('privateNotes');
  });
});

function subjectiveRow(input: {
  readonly id?: string;
  readonly holderEntityId: string;
  readonly targetEntityId: string | null;
  readonly kind?: StorySubjectiveStateRow['kind'];
  readonly stateKey?: string;
  readonly summary: string;
  readonly details?: Record<string, unknown>;
  readonly updatedAt?: string;
}): StorySubjectiveStateRow {
  return {
    id: input.id ?? crypto.randomUUID(),
    project_id: 'project-1',
    session_id: 'session-1',
    holder_entity_id: input.holderEntityId,
    target_entity_id: input.targetEntityId,
    target_entity_identity: input.targetEntityId ?? '__none__',
    kind: input.kind ?? 'belief',
    state_key: input.stateKey ?? 'surface',
    value_json: {
      summary: input.summary,
      evidence: ['prior subjective state'],
      confidence: 0.6,
      polarity: 0.1,
      band: null,
      details: input.details ?? {},
    },
    confidence: 0.6,
    evidence_json: ['prior subjective state'],
    source_message_id: null,
    source: 'extractor',
    created_at: '2026-06-05T10:00:00.000Z',
    updated_at: input.updatedAt ?? '2026-06-05T10:00:00.000Z',
  };
}
