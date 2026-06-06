// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter } from '@main/providers/types';
import { createStoryRepositories } from '@main/story/story-repositories';
import {
  createBackendFixture,
  createMockStoryProject,
  currentDefaultParticipantId,
  readStorySubjectiveProposalsMetadata,
  readySceneSettings,
  setStorySettings,
  subjectiveValue,
} from './story-runtime-service.test-harness';

describe('story runtime service subjective extraction', () => {
  it('persists pending subjective proposals after an agentic narrator turn', async () => {
    const callOrder: string[] = [];
    const completeChat = vi.fn(async (input) => {
      const text = JSON.stringify(input.messages);

      if (text.includes('story agentic planner request')) {
        callOrder.push('planner');
        return {
          content: JSON.stringify({
            beat: 'Max tests whether the hero is calm.',
            focusActors: ['CH_MAX_1'],
            constraints: ['Keep OOC out of visible dialogue.'],
            tone: 'quiet tension',
            orderHints: ['hero then max'],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('story character agent intent request')) {
        callOrder.push('agent');
        return {
          content: JSON.stringify({
            intent: 'hide his nerves',
            line: 'You are late.',
            feeling: 'nervous but controlled',
            noticed: 'the hero smiles too calmly',
            imageIntent: {
              audience: 'Nora',
              targetEntityId: createdObserverId,
              about: 'self',
              aboutEntityId: null,
              desiredShift: 'appear indifferent to Nora',
              method: 'short answer',
            },
            psycheSignals: [
              {
                targetEntityId: currentDefaultParticipantId,
                kind: 'sentiment',
                stateKey: 'toward-hero',
                summary: 'Max is less hostile toward the hero but hides it.',
                evidence: ['The hero smiled calmly instead of escalating.'],
                confidence: 0.82,
                polarity: 0.4,
                band: 1,
                rationale: 'Self-report from Max.',
              },
              {
                targetEntityId: currentDefaultParticipantId,
                kind: 'currentThought',
                stateKey: 'mask-loop',
                summary: 'Max thinks the hero may notice his nerves.',
                evidence: ['The hero smiles too calmly.'],
                confidence: 0.69,
                polarity: -0.1,
                band: null,
                rationale: 'Max self-reports a private current thought.',
              },
            ],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('story agentic composer request')) {
        callOrder.push('composer');
        return {
          content: JSON.stringify({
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
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('story player self-report proposal extraction request')) {
        callOrder.push('player-self-report');
        expect(text).toContain(currentDefaultParticipantId);
        expect(text).toContain('I do not show Max that I trust him more.');

        return {
          content: JSON.stringify({
            proposals: [
              {
                holderEntityId: currentDefaultParticipantId,
                targetEntityId: createdMaxId,
                kind: 'sentiment',
                stateKey: 'toward-max',
                proposedValue: {
                  summary: 'The hero trusts Max more but keeps it hidden.',
                  evidence: ['The player self-report says trust is growing but not shown.'],
                  confidence: 0.78,
                  polarity: 0.45,
                  band: 1,
                  details: {},
                },
                rationale: 'Direct player-character self-report.',
              },
              {
                holderEntityId: currentDefaultParticipantId,
                targetEntityId: createdMaxId,
                kind: 'currentThought',
                stateKey: 'private-mask',
                proposedValue: {
                  summary: 'The hero thinks she must keep her growing trust hidden.',
                  evidence: ['The player self-report says the trust is not shown.'],
                  confidence: 0.76,
                  polarity: 0.2,
                  band: null,
                  details: {},
                },
                rationale: 'Direct player-character current thought.',
              },
            ],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('subjective state proposals only')) {
        callOrder.push('subjective');
        expect(text).toContain('nervous but controlled');
        expect(text).toContain('imageIntent');
        expect(text).toContain('psycheSignals');
        expect(text).toContain('Self-report from Max.');
        expect(text).toContain('playerSelfReport');
        expect(text).toContain('I do not show Max that I trust him more.');
        expect(text).toContain('Visible writer prose.');
        expect(text).not.toContain('PRIVATE_MAX_SECRET');

        return {
          content: JSON.stringify({
            proposals: [
              {
                holderEntityId: currentDefaultParticipantId,
                targetEntityId: createdMaxId,
                kind: 'sentiment',
                stateKey: 'toward-max',
                proposedValue: {
                  summary: 'Extractor duplicate of the player self-report should be ignored.',
                  evidence: ['The player self-report already covers this exact key.'],
                  confidence: 0.7,
                  polarity: 0.3,
                  band: 1,
                  details: { source: 'agentic-extractor-test' },
                },
                rationale: 'Duplicate of manual self-report.',
              },
              {
                holderEntityId: createdMaxId,
                targetEntityId: currentDefaultParticipantId,
                kind: 'sentiment',
                stateKey: 'toward-hero',
                proposedValue: {
                  summary: 'Max is wary of the hero after her calm smile.',
                  evidence: ['Max answers shortly while hiding his nerves.'],
                  confidence: 0.82,
                  polarity: -0.25,
                  band: -1,
                  details: { source: 'agentic-extractor-test' },
                },
                rationale:
                  'The agent feeling, image intent, composer frame, and final prose agree.',
              },
              {
                holderEntityId: createdMaxId,
                targetEntityId: createdObserverId,
                kind: 'desiredImage',
                stateKey: 'default',
                proposedValue: {
                  summary: 'Extractor duplicate of image intent should be ignored.',
                  evidence: ['The image intent already covers this exact key.'],
                  confidence: 0.7,
                  polarity: 0,
                  band: null,
                  details: { source: 'agentic-extractor-test' },
                },
                rationale: 'Duplicate of deterministic image intent.',
              },
              {
                holderEntityId: createdObserverId,
                targetEntityId: createdMaxId,
                kind: 'phantom',
                stateKey: `image:${createdMaxId}`,
                proposedValue: {
                  summary: 'Extractor duplicate of image poise should be ignored.',
                  evidence: ['The visible image attempt already covers this exact key.'],
                  confidence: 0.7,
                  polarity: 0,
                  band: null,
                  details: { source: 'agentic-extractor-test' },
                },
                rationale: 'Duplicate of deterministic image poise.',
              },
              {
                holderEntityId: createdObserverId,
                targetEntityId: createdMaxId,
                kind: 'belief',
                stateKey: 'low-confidence-max',
                proposedValue: {
                  summary: 'The observer briefly suspects Max is deflecting from the real issue.',
                  evidence: ['Visible writer prose shows Max answering shortly.'],
                  confidence: 0.45,
                  polarity: -0.1,
                  band: null,
                  details: { source: 'agentic-extractor-test' },
                },
                rationale: 'Low-confidence extractor-only draft.',
              },
              {
                holderEntityId: createdObserverId,
                targetEntityId: createdMaxId,
                kind: 'currentThought',
                stateKey: 'observer-focus',
                proposedValue: {
                  summary: 'The observer wonders why Max sounds so clipped.',
                  evidence: ['Visible writer prose shows Max answering shortly.'],
                  confidence: 0.66,
                  polarity: 0.1,
                  band: null,
                  details: {
                    source: 'agentic-extractor-test',
                    currentThoughtLifecycle: 'refocused',
                    lifecycleReason: 'SECRET_LIFECYCLE_REASON',
                  },
                },
                rationale: 'The extractor infers a separate current thought from the final prose.',
              },
            ],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('scene-state continuity extraction pass')) {
        callOrder.push('mechanics');
        return {
          content:
            '{"version":1,"stats":[],"flags":[],"debug":{"mechanicsUsed":["none"],"rationale":"No mechanics change."}}',
          finishReason: 'stop',
        };
      }

      throw new Error(`Unexpected hidden story completeChat request: ${text}`);
    });
    const streamChat = vi.fn(async function* () {
      callOrder.push('writer');
      yield { type: 'delta', delta: 'Visible writer prose.' };
      yield { type: 'completed', finishReason: 'stop' };
    });
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat,
      streamChat,
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });
    let createdMaxId = '';
    let createdObserverId = '';

    try {
      const project = await createMockStoryProject(fixture.backend);
      const storyRepos = createStoryRepositories(fixture.backend.db);
      const max = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Max',
        summary: 'A guarded neighbor.',
      });
      const observer = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Nora',
        summary: 'A quiet neighbor watching from the stairs.',
      });
      createdMaxId = max.id;
      createdObserverId = observer.id;
      const priorDesiredImageState = await fixture.backend.repositories.storySubjective.upsertState(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          holderEntityId: max.id,
          targetEntityId: observer.id,
          kind: 'desiredImage',
          stateKey: 'default',
          value: subjectiveValue({
            summary: 'Max wants to appear indifferent to Nora.',
            evidence: ['A prior reviewed image intent.'],
            confidence: 0.71,
            polarity: 0,
            band: null,
            details: { source: 'test-prior-desired-image' },
          }),
          source: 'agent',
        },
      );

      await fixture.backend.services.storyCharacterAgents.updateCharacterAgent({
        projectId: project.project.id,
        entityId: max.id,
        config: {
          enabled: true,
          displayName: 'Max',
          publicPersona: 'Guarded and sharp.',
          privateNotes: 'PRIVATE_MAX_SECRET waited for the hero.',
          goals: ['hide that he waited'],
          boundaries: ['do not confess directly'],
        },
      });
      const sceneSetup = readySceneSettings().sceneSetup!;
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...sceneSetup,
            participants: [currentDefaultParticipantId, max.id, observer.id],
            actors: [
              {
                entityId: currentDefaultParticipantId,
                controller: 'player',
                roleLabel: 'Hero',
                instructions: 'Player controls Hero.',
              },
              {
                entityId: max.id,
                controller: 'ai-personal',
                roleLabel: 'Max',
                instructions: '',
              },
            ],
            npcAgents: [],
          },
        }),
      );

      const result = await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content:
            'I smile at Max. (Я: I do not show Max that I trust him more.) (OOC: Keep it tense.)',
        },
        vi.fn(),
      );
      const pending = await fixture.backend.repositories.storySubjective.listPendingProposals({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });
      const states = await fixture.backend.repositories.storySubjective.listStatesForHolders({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        holderEntityIds: [max.id],
      });

      expect(callOrder).toEqual([
        'planner',
        'agent',
        'composer',
        'writer',
        'player-self-report',
        'subjective',
      ]);
      expect(streamChat).toHaveBeenCalledTimes(1);
      expect(completeChat).toHaveBeenCalledTimes(5);
      const manualProposal = pending.find(
        (proposal) => proposal.source === 'manual' && proposal.kind === 'sentiment',
      );
      const manualThoughtProposal = pending.find(
        (proposal) =>
          proposal.source === 'manual' &&
          proposal.kind === 'currentThought' &&
          proposal.holder_entity_id === currentDefaultParticipantId,
      );
      const signalProposal = pending.find(
        (proposal) => proposal.source === 'agent' && proposal.kind === 'sentiment',
      );
      const signalThoughtProposal = pending.find(
        (proposal) =>
          proposal.source === 'agent' &&
          proposal.kind === 'currentThought' &&
          proposal.holder_entity_id === max.id,
      );
      const imageIntentProposal = pending.find(
        (proposal) => proposal.source === 'agent' && proposal.kind === 'desiredImage',
      );
      const imagePoiseProposal = pending.find(
        (proposal) => proposal.source === 'system' && proposal.kind === 'phantom',
      );
      const extractorProposal = pending.find(
        (proposal) => proposal.source === 'extractor' && proposal.kind === 'currentThought',
      );

      expect(pending).toHaveLength(7);
      expect(manualProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: currentDefaultParticipantId,
        target_entity_id: max.id,
        kind: 'sentiment',
        state_key: 'toward-max',
        source: 'manual',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'The hero trusts Max more but keeps it hidden.',
          confidence: 0.78,
          details: { source: 'playerSelfReport' },
        }),
        rationale: 'Direct player-character self-report.',
      });
      expect(manualThoughtProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: currentDefaultParticipantId,
        target_entity_id: null,
        kind: 'currentThought',
        state_key: 'default',
        source: 'manual',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'The hero thinks she must keep her growing trust hidden.',
          confidence: 0.76,
          details: { source: 'playerSelfReport' },
        }),
        rationale: 'Direct player-character current thought.',
      });
      expect(signalProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: max.id,
        target_entity_id: currentDefaultParticipantId,
        kind: 'sentiment',
        state_key: 'toward-hero',
        source: 'agent',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'Max is less hostile toward the hero but hides it.',
          confidence: 0.82,
          details: { source: 'psycheSignal' },
        }),
        rationale: 'Self-report from Max.',
      });
      expect(signalThoughtProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: max.id,
        target_entity_id: null,
        kind: 'currentThought',
        state_key: 'default',
        source: 'agent',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'Max thinks the hero may notice his nerves.',
          confidence: 0.69,
          details: { source: 'psycheSignal' },
        }),
        rationale: 'Max self-reports a private current thought.',
      });
      expect(imageIntentProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: max.id,
        target_entity_id: observer.id,
        kind: 'desiredImage',
        state_key: 'default',
        source: 'agent',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'appear indifferent to Nora',
          evidence: ['short answer'],
          confidence: 0.65,
          polarity: 0,
          band: null,
          details: {
            source: 'imageIntent',
            audience: 'Nora',
            about: 'self',
            method: 'short answer',
            aboutEntityId: null,
          },
        }),
        rationale: 'NPC image intent addressed a present scene entity.',
      });
      expect(imagePoiseProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: observer.id,
        target_entity_id: max.id,
        kind: 'phantom',
        state_key: `image:${max.id}`,
        source: 'system',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'Nora may read Max as appear indifferent to Nora',
          evidence: ['short answer'],
          confidence: 0.64,
          polarity: 0,
          band: null,
          details: {
            source: 'imagePoise',
            attemptHolderEntityId: max.id,
            method: 'short answer',
            desiredShift: 'appear indifferent to Nora',
            evidenceSignals: {
              method: true,
              publicSurfaceCount: 3,
              priorDesiredImageMatch: true,
              existingAudiencePhantom: 'none',
            },
          },
        }),
        rationale: 'Visible image management may shape an audience phantom.',
      });
      expect(extractorProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: observer.id,
        target_entity_id: null,
        kind: 'currentThought',
        state_key: 'default',
        source: 'extractor',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'The observer wonders why Max sounds so clipped.',
          confidence: 0.66,
          details: {
            source: 'agentic-extractor-test',
            currentThoughtLifecycle: 'refocused',
            lifecycleReason: 'SECRET_LIFECYCLE_REASON',
          },
        }),
        rationale: 'The extractor infers a separate current thought from the final prose.',
      });
      expect(
        pending.some(
          (proposal) => proposal.source === 'extractor' && proposal.state_key === 'toward-hero',
        ),
      ).toBe(false);
      expect(
        pending.some(
          (proposal) => proposal.source === 'extractor' && proposal.state_key === 'toward-max',
        ),
      ).toBe(false);
      expect(
        pending.some(
          (proposal) =>
            proposal.source === 'extractor' &&
            proposal.kind === 'belief' &&
            proposal.state_key === 'low-confidence-max',
        ),
      ).toBe(false);
      expect(
        pending.some(
          (proposal) =>
            proposal.source === 'extractor' &&
            proposal.kind === 'desiredImage' &&
            proposal.state_key === 'default',
        ),
      ).toBe(false);
      expect(
        pending.some(
          (proposal) =>
            proposal.source === 'extractor' &&
            proposal.kind === 'phantom' &&
            proposal.state_key === `image:${max.id}`,
        ),
      ).toBe(false);
      expect(states).toEqual([priorDesiredImageState]);
      expect(readStorySubjectiveProposalsMetadata(result.assistantMessage)).toMatchObject({
        status: 'ok',
        quality: {
          input: 8,
          kept: 7,
          suppressed: { confidence: 1, weak: 0, cap: 0 },
          bySource: { manual: 2, agent: 3, extractor: 2, system: 1 },
          byKind: { sentiment: 2, currentThought: 3, desiredImage: 1, phantom: 1, belief: 1 },
        },
        items: [
          {
            id: manualProposal?.id,
            holderEntityId: currentDefaultParticipantId,
            targetEntityId: max.id,
            kind: 'sentiment',
            stateKey: 'toward-max',
            summary: 'The hero trusts Max more but keeps it hidden.',
            confidence: 0.78,
            source: 'manual',
            rationale: 'Direct player-character self-report.',
            status: 'pending',
          },
          {
            id: manualThoughtProposal?.id,
            holderEntityId: currentDefaultParticipantId,
            targetEntityId: null,
            kind: 'currentThought',
            stateKey: 'default',
            summary: 'The hero thinks she must keep her growing trust hidden.',
            confidence: 0.76,
            source: 'manual',
            rationale: 'Direct player-character current thought.',
            status: 'pending',
          },
          {
            id: signalProposal?.id,
            holderEntityId: max.id,
            targetEntityId: currentDefaultParticipantId,
            kind: 'sentiment',
            stateKey: 'toward-hero',
            summary: 'Max is less hostile toward the hero but hides it.',
            confidence: 0.82,
            source: 'agent',
            rationale: 'Self-report from Max.',
            status: 'pending',
          },
          {
            id: signalThoughtProposal?.id,
            holderEntityId: max.id,
            targetEntityId: null,
            kind: 'currentThought',
            stateKey: 'default',
            summary: 'Max thinks the hero may notice his nerves.',
            confidence: 0.69,
            source: 'agent',
            rationale: 'Max self-reports a private current thought.',
            status: 'pending',
          },
          {
            id: imageIntentProposal?.id,
            holderEntityId: max.id,
            targetEntityId: observer.id,
            kind: 'desiredImage',
            stateKey: 'default',
            summary: 'appear indifferent to Nora',
            confidence: 0.65,
            source: 'agent',
            rationale: 'NPC image intent addressed a present scene entity.',
            status: 'pending',
          },
          {
            id: imagePoiseProposal?.id,
            holderEntityId: observer.id,
            targetEntityId: max.id,
            kind: 'phantom',
            stateKey: `image:${max.id}`,
            summary: 'Nora may read Max as appear indifferent to Nora',
            confidence: 0.64,
            source: 'system',
            rationale: 'Visible image management may shape an audience phantom.',
            status: 'pending',
          },
          {
            id: extractorProposal?.id,
            holderEntityId: observer.id,
            targetEntityId: null,
            kind: 'currentThought',
            stateKey: 'default',
            summary: 'The observer wonders why Max sounds so clipped.',
            confidence: 0.66,
            source: 'extractor',
            currentThoughtLifecycle: 'refocused',
            rationale: 'The extractor infers a separate current thought from the final prose.',
            status: 'pending',
          },
        ],
      });
      expect(JSON.stringify(result.assistantMessage.metadata)).not.toContain(
        'SECRET_LIFECYCLE_REASON',
      );
      expect(JSON.stringify(result.assistantMessage.metadata)).not.toContain('lifecycleReason');
    } finally {
      await fixture.cleanup();
    }
  });

  it('suppresses image poise duplicates from existing non-actor audience phantom rows', async () => {
    let createdObserverId = '';
    const completeChat = vi.fn(async (input) => {
      const text = JSON.stringify(input.messages);

      if (text.includes('story agentic planner request')) {
        return {
          content: JSON.stringify({
            beat: 'Max tries to look unmoved while Nora watches.',
            focusActors: ['CH_MAX_1'],
            constraints: [],
            tone: 'restrained',
            orderHints: ['max'],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('story character agent intent request')) {
        return {
          content: JSON.stringify({
            intent: 'look unbothered for Nora',
            line: 'It is fine.',
            feeling: 'controlled calm',
            noticed: 'Nora watches from the stairs',
            imageIntent: {
              audience: 'Nora',
              targetEntityId: createdObserverId,
              about: 'self',
              aboutEntityId: null,
              desiredShift: 'appear indifferent to Nora',
              method: 'short answer',
            },
            psycheSignals: [],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('story agentic composer request')) {
        return {
          content: JSON.stringify({
            eventSummary: 'Max answers shortly while Nora watches.',
            orderedEvents: ['max answers shortly'],
            characterBeats: [
              {
                actor: 'Max',
                outcome: 'keeps his image controlled',
                line: 'It is fine.',
                visibleEmotion: 'controlled calm',
              },
            ],
            writerInstructions: ['Keep the action visible.'],
            unresolvedConflicts: [],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('subjective state proposals only')) {
        return {
          content: JSON.stringify({ proposals: [] }),
          finishReason: 'stop',
        };
      }

      if (text.includes('scene-state continuity extraction pass')) {
        return {
          content:
            '{"version":1,"stats":[],"flags":[],"debug":{"mechanicsUsed":["none"],"rationale":"No mechanics change."}}',
          finishReason: 'stop',
        };
      }

      throw new Error(`Unexpected hidden story completeChat request: ${text}`);
    });
    const streamChat = vi.fn(async function* () {
      yield { type: 'delta', delta: 'Max says it is fine while Nora watches.' };
      yield { type: 'completed', finishReason: 'stop' };
    });
    const fixture = await createBackendFixture({
      get: () => ({
        kind: 'mock',
        listModels: async () => [],
        completeChat,
        streamChat,
      }),
    });

    try {
      const project = await createMockStoryProject(fixture.backend);
      const storyRepos = createStoryRepositories(fixture.backend.db);
      const max = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Max',
        summary: 'A guarded neighbor.',
      });
      const observer = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Nora',
        summary: 'A quiet neighbor watching from the stairs.',
      });
      createdObserverId = observer.id;

      await fixture.backend.repositories.storySubjective.upsertState({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        holderEntityId: observer.id,
        targetEntityId: max.id,
        kind: 'phantom',
        stateKey: `image:${max.id}`,
        value: subjectiveValue({
          summary: 'SECRET_NON_ACTOR_PHANTOM_ROW: Nora may read Max as appear indifferent to Nora.',
          evidence: ['Earlier reviewed image poise.'],
          confidence: 0.6,
          polarity: 0,
          band: null,
          details: { source: 'existing-audience-phantom' },
        }),
        source: 'system',
      });
      await fixture.backend.services.storyCharacterAgents.updateCharacterAgent({
        projectId: project.project.id,
        entityId: max.id,
        config: {
          enabled: true,
          displayName: 'Max',
          publicPersona: 'Guarded and sharp.',
          privateNotes: '',
          goals: ['look unbothered'],
          boundaries: [],
        },
      });
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...readySceneSettings().sceneSetup!,
            participants: [currentDefaultParticipantId, max.id, observer.id],
            actors: [
              {
                entityId: currentDefaultParticipantId,
                controller: 'player',
                roleLabel: 'Hero',
                instructions: 'Player controls Hero.',
              },
              {
                entityId: max.id,
                controller: 'ai-personal',
                roleLabel: 'Max',
                instructions: '',
              },
            ],
            npcAgents: [],
          },
        }),
      );

      await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'I watch Max answer Nora.',
        },
        vi.fn(),
      );
      const pending = await fixture.backend.repositories.storySubjective.listPendingProposals({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(pending).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            source: 'agent',
            holder_entity_id: max.id,
            target_entity_id: observer.id,
            kind: 'desiredImage',
            state_key: 'default',
          }),
        ]),
      );
      expect(
        pending.some(
          (proposal) =>
            proposal.source === 'system' &&
            proposal.holder_entity_id === observer.id &&
            proposal.target_entity_id === max.id &&
            proposal.kind === 'phantom' &&
            proposal.state_key === `image:${max.id}`,
        ),
      ).toBe(false);
      const subjectivePromptText = JSON.stringify(
        completeChat.mock.calls.find((call) =>
          JSON.stringify(call[0].messages).includes('subjective state proposals only'),
        )?.[0].messages ?? [],
      );

      expect(subjectivePromptText).toContain('Current subjective rows JSON:');
      expect(subjectivePromptText).not.toContain('SECRET_NON_ACTOR_PHANTOM_ROW');
    } finally {
      await fixture.cleanup();
    }
  });
});
