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

describe('story runtime service subjective proposals', () => {
  it('applies a pending subjective proposal into state and assistant metadata', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);
      const max = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Max',
        summary: 'A guarded neighbor.',
      });
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...readySceneSettings().sceneSetup!,
            participants: [currentDefaultParticipantId, max.id],
          },
        }),
      );
      const assistantMessage = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Max notices the hero returned the key.',
        metadata: {
          story: {
            scene: { mood: 'watchful' },
          },
          retained: true,
        },
      });
      const { proposals } =
        await fixture.backend.repositories.storySubjective.createProposalsForAssistantMessage({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          assistantMessageId: assistantMessage.id,
          proposals: [
            {
              holderEntityId: max.id,
              targetEntityId: currentDefaultParticipantId,
              kind: 'belief',
              stateKey: 'hero-keeps-promises',
              proposedValue: subjectiveValue({
                summary: 'Max believes the hero keeps promises.',
                confidence: 0.84,
                details: { cue: 'returned key' },
              }),
              source: 'extractor',
              rationale: 'The narrated action confirms the promise.',
            },
          ],
          buildAssistantMetadata: (createdProposals) => ({
            story: {
              scene: { mood: 'watchful' },
              subjectiveProposals: {
                status: 'ok',
                items: createdProposals.map((proposal) => ({
                  id: proposal.id,
                  holderEntityId: proposal.holder_entity_id,
                  targetEntityId: proposal.target_entity_id,
                  kind: proposal.kind,
                  stateKey: proposal.state_key,
                  summary: 'Max believes the hero keeps promises.',
                  confidence: 0.84,
                  rationale: proposal.rationale,
                  status: proposal.status,
                })),
              },
            },
            retained: true,
          }),
        });
      const [proposal] = proposals;

      const result = await fixture.backend.services.storyRuntime.applySubjectiveProposal({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        proposalId: proposal.id,
      });
      const states = await fixture.backend.repositories.storySubjective.listStatesForHolders({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        holderEntityIds: [max.id],
      });

      expect(result.proposal).toMatchObject({
        id: proposal.id,
        holderEntityId: max.id,
        targetEntityId: currentDefaultParticipantId,
        kind: 'belief',
        stateKey: 'hero-keeps-promises',
        status: 'applied',
        proposedValue: expect.objectContaining({
          summary: 'Max believes the hero keeps promises.',
          confidence: 0.84,
          details: { cue: 'returned key' },
        }),
      });
      expect(result.state).toMatchObject({
        holderEntityId: max.id,
        targetEntityId: currentDefaultParticipantId,
        kind: 'belief',
        stateKey: 'hero-keeps-promises',
        sourceMessageId: assistantMessage.id,
        source: 'extractor',
        value: expect.objectContaining({
          summary: 'Max believes the hero keeps promises.',
          confidence: 0.84,
          details: { cue: 'returned key' },
        }),
      });
      expect(states).toHaveLength(1);
      expect(result.assistantMessage?.id).toBe(assistantMessage.id);
      expect(readStorySubjectiveProposalsMetadata(result.assistantMessage!)).toMatchObject({
        status: 'ok',
        items: [
          {
            id: proposal.id,
            status: 'applied',
            summary: 'Max believes the hero keeps promises.',
          },
        ],
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('approves and rejects pending subjective proposals without creating state', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);
      const max = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Max',
        summary: 'A guarded neighbor.',
      });
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...readySceneSettings().sceneSetup!,
            participants: [currentDefaultParticipantId, max.id],
          },
        }),
      );
      const assistantMessage = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Max weighs two impressions at once.',
      });
      const { proposals } =
        await fixture.backend.repositories.storySubjective.createProposalsForAssistantMessage({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          assistantMessageId: assistantMessage.id,
          proposals: [
            {
              holderEntityId: max.id,
              targetEntityId: currentDefaultParticipantId,
              kind: 'sentiment',
              stateKey: 'toward-hero',
              proposedValue: subjectiveValue({
                summary: 'Max warms to the hero.',
                confidence: 0.63,
              }),
              rationale: 'Max saw a reassuring gesture.',
            },
            {
              holderEntityId: max.id,
              targetEntityId: null,
              kind: 'currentThought',
              stateKey: 'surface',
              proposedValue: subjectiveValue({
                summary: 'Max thinks the hero is hiding something.',
                confidence: 0.51,
                polarity: -0.2,
                band: -1,
              }),
              rationale: 'This is only a weak read.',
            },
          ],
          buildAssistantMetadata: (createdProposals) => ({
            story: {
              subjectiveProposals: {
                status: 'ok',
                items: createdProposals.map((proposal) => ({
                  id: proposal.id,
                  holderEntityId: proposal.holder_entity_id,
                  targetEntityId: proposal.target_entity_id,
                  kind: proposal.kind,
                  stateKey: proposal.state_key,
                  summary:
                    proposal.state_key === 'toward-hero'
                      ? 'Max warms to the hero.'
                      : 'Max thinks the hero is hiding something.',
                  confidence: proposal.confidence,
                  rationale: proposal.rationale,
                  status: proposal.status,
                })),
              },
            },
          }),
        });
      const [approvedProposal, rejectedProposal] = proposals;

      const approved = await fixture.backend.services.storyRuntime.approveSubjectiveProposal({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        proposalId: approvedProposal.id,
      });
      const rejected = await fixture.backend.services.storyRuntime.rejectSubjectiveProposal({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        proposalId: rejectedProposal.id,
      });
      const states = await fixture.backend.repositories.storySubjective.listStatesForHolders({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        holderEntityIds: [max.id],
      });

      expect(approved.proposal.status).toBe('approved');
      expect(approved.state).toBeNull();
      expect(rejected.proposal.status).toBe('rejected');
      expect(rejected.state).toBeNull();
      expect(states).toEqual([]);
      expect(readStorySubjectiveProposalsMetadata(rejected.assistantMessage!)).toMatchObject({
        status: 'ok',
        items: [
          { id: approvedProposal.id, status: 'approved' },
          { id: rejectedProposal.id, status: 'rejected' },
        ],
      });
      await expect(
        fixture.backend.services.storyRuntime.rejectSubjectiveProposal({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          proposalId: approvedProposal.id,
        }),
      ).rejects.toThrow();
    } finally {
      await fixture.cleanup();
    }
  });

  it('lists pending subjective proposals for the validated story scene only', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);
      const playerId = currentDefaultParticipantId;
      const max = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Max',
        summary: 'A guarded neighbor.',
      });
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...readySceneSettings().sceneSetup!,
            participants: [playerId, max.id],
          },
        }),
      );
      const assistantMessage = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Max keeps watching the player.',
      });
      const { proposals } =
        await fixture.backend.repositories.storySubjective.createProposalsForAssistantMessage({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          assistantMessageId: assistantMessage.id,
          proposals: [
            {
              holderEntityId: max.id,
              targetEntityId: playerId,
              kind: 'belief',
              stateKey: 'hero-keeps-promises',
              proposedValue: subjectiveValue({
                summary: 'Max believes the hero keeps promises.',
                confidence: 0.84,
                details: { cue: 'returned key' },
              }),
              source: 'extractor',
              rationale: 'The narrated action confirms the promise.',
            },
            {
              holderEntityId: max.id,
              targetEntityId: playerId,
              kind: 'sentiment',
              stateKey: 'toward-hero',
              proposedValue: subjectiveValue({
                summary: 'Max feels warmer toward the hero.',
                confidence: 0.67,
              }),
              source: 'agent',
              rationale: 'A new directed subjective slot from the same scene.',
            },
            {
              holderEntityId: max.id,
              targetEntityId: null,
              kind: 'currentThought',
              stateKey: 'surface',
              proposedValue: subjectiveValue({
                summary: 'Max thinks the hero is hiding something.',
                confidence: 0.51,
              }),
              source: 'agent',
              rationale: 'This weak read was already handled.',
            },
          ],
          buildAssistantMetadata: () => ({
            story: {
              subjectiveProposals: {
                status: 'ok',
                items: [],
              },
            },
          }),
        });
      const [overwriteProposal, createProposal, resolvedProposal] = proposals;
      await fixture.backend.repositories.storySubjective.resolveProposal({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        proposalId: resolvedProposal.id,
        status: 'rejected',
      });
      await fixture.backend.repositories.storySubjective.upsertState({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        holderEntityId: max.id,
        targetEntityId: playerId,
        kind: 'belief',
        stateKey: 'hero-keeps-promises',
        value: subjectiveValue({
          summary: 'Existing private state must not be exposed in the hint.',
          confidence: 0.61,
          details: { privateCurrentDetails: 'CURRENT_STATE_SECRET' },
        }),
        source: 'manual',
      });
      const otherScene = await fixture.backend.services.storyScenes.create({
        projectId: project.project.id,
        title: 'Сцена 2',
      });
      const otherSceneProposal = await fixture.backend.repositories.storySubjective.createProposal({
        projectId: project.project.id,
        sessionId: otherScene.id,
        holderEntityId: max.id,
        targetEntityId: playerId,
        kind: 'sentiment',
        stateKey: 'toward-hero',
        proposedValue: subjectiveValue({ summary: 'Other scene proposal.' }),
        source: 'manual',
        rationale: 'Belongs to another scene.',
      });
      const otherProject = await createMockStoryProject(fixture.backend);
      const otherProjectHolderId = currentDefaultParticipantId;
      const otherProjectProposal =
        await fixture.backend.repositories.storySubjective.createProposal({
          projectId: otherProject.project.id,
          sessionId: otherProject.defaultSession.id,
          holderEntityId: otherProjectHolderId,
          targetEntityId: null,
          kind: 'currentThought',
          stateKey: 'surface',
          proposedValue: subjectiveValue({ summary: 'Other project proposal.' }),
          source: 'extractor',
          rationale: 'Belongs to another project.',
        });

      const result = await fixture.backend.services.storyRuntime.listPendingSubjectiveProposals({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(result).toHaveLength(2);
      expect(result).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: overwriteProposal.id,
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            holderEntityId: max.id,
            targetEntityId: playerId,
            kind: 'belief',
            stateKey: 'hero-keeps-promises',
            source: 'extractor',
            rationale: 'The narrated action confirms the promise.',
            status: 'pending',
            resolvedAt: null,
            applyHint: { effect: 'overwrite' },
            proposedValue: expect.objectContaining({
              summary: 'Max believes the hero keeps promises.',
              confidence: 0.84,
              details: { cue: 'returned key' },
            }),
          }),
          expect.objectContaining({
            id: createProposal.id,
            holderEntityId: max.id,
            targetEntityId: playerId,
            kind: 'sentiment',
            stateKey: 'toward-hero',
            source: 'agent',
            status: 'pending',
            applyHint: { effect: 'create' },
            proposedValue: expect.objectContaining({
              summary: 'Max feels warmer toward the hero.',
              confidence: 0.67,
            }),
          }),
        ]),
      );
      expect(JSON.stringify(result)).not.toContain('CURRENT_STATE_SECRET');
      expect(JSON.stringify(result)).not.toContain('Existing private state must not be exposed');
      expect(result.map((proposal) => proposal.id)).not.toContain(resolvedProposal.id);
      expect(result.map((proposal) => proposal.id)).not.toContain(otherSceneProposal.id);
      expect(result.map((proposal) => proposal.id)).not.toContain(otherProjectProposal.id);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects pending subjective proposal listing for non-story projects', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Chat Provider',
      });
      const chatModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'chat-model',
        providerId: provider.id,
      });
      const project = await fixture.backend.services.projects.createChat({
        title: 'Обычный чат',
        providerId: provider.id,
        chatModelId: chatModel.id,
      });

      await expect(
        fixture.backend.services.storyRuntime.listPendingSubjectiveProposals({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
        }),
      ).rejects.toThrow('Проект не является интерактивной историей.');
    } finally {
      await fixture.cleanup();
    }
  });

  it('keeps an agentic narrator turn complete when subjective extraction fails', async () => {
    const completeChat = vi.fn(async (input) => {
      const text = JSON.stringify(input.messages);

      if (text.includes('story agentic planner request')) {
        return {
          content: JSON.stringify({
            beat: 'Mila watches the room.',
            focusActors: ['CH_MILA_1'],
            constraints: [],
            tone: 'quiet',
            orderHints: [],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('story character agent intent request')) {
        return {
          content: JSON.stringify({
            intent: 'watch carefully',
            feeling: 'alert',
            noticed: 'the player stops at the door',
            psycheSignals: [
              {
                targetEntityId: null,
                kind: 'currentThought',
                stateKey: 'default',
                summary: 'Mila focuses on why the player stopped at the door.',
                evidence: ['The player stops at the door.'],
                confidence: 0.71,
                polarity: 0,
                band: null,
                rationale: 'NPC self-report before subjective extractor failure.',
              },
            ],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('story agentic composer request')) {
        return {
          content: JSON.stringify({
            eventSummary: 'Mila notices the player pause.',
            orderedEvents: ['player pauses', 'mila watches'],
            characterBeats: [],
            writerInstructions: [],
            unresolvedConflicts: [],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('subjective state proposals only')) {
        throw new Error('PRIVATE_PROVIDER_STACK should not leak');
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
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat,
      async *streamChat() {
        yield { type: 'delta', delta: 'Visible agentic prose survives.' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      const storyRepos = createStoryRepositories(fixture.backend.db);
      const mila = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Mila',
        summary: 'An observant neighbor.',
      });
      await fixture.backend.services.storyCharacterAgents.updateCharacterAgent({
        projectId: project.project.id,
        entityId: mila.id,
        config: {
          enabled: true,
          displayName: 'Mila',
          publicPersona: 'Observant.',
          privateNotes: 'PRIVATE_MILA_SECRET knows why the door is locked.',
          goals: ['notice the player'],
          boundaries: [],
        },
      });
      const sceneSetup = readySceneSettings().sceneSetup!;
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...sceneSetup,
            participants: [currentDefaultParticipantId, mila.id],
            actors: [
              {
                entityId: currentDefaultParticipantId,
                controller: 'player',
                roleLabel: 'Hero',
                instructions: 'Player controls Hero.',
              },
              {
                entityId: mila.id,
                controller: 'ai-personal',
                roleLabel: 'Mila',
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
          content: 'I stop at the door.',
        },
        vi.fn(),
      );
      const pending = await fixture.backend.repositories.storySubjective.listPendingProposals({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });
      const serializedMetadata = JSON.stringify(result.assistantMessage.metadata);

      expect(result.assistantMessage).toMatchObject({
        status: 'complete',
        content: 'Visible agentic prose survives.',
      });
      expect(pending).toEqual([]);
      expect(readStorySubjectiveProposalsMetadata(result.assistantMessage)).toMatchObject({
        status: 'error',
        items: [],
        error: 'Subjective proposal extraction failed.',
        quality: {
          input: 1,
          kept: 1,
          suppressed: { confidence: 0, weak: 0, cap: 0 },
          bySource: { manual: 0, agent: 1, extractor: 0, system: 0 },
          byKind: { currentThought: 1 },
        },
      });
      expect(serializedMetadata).not.toContain('PRIVATE_PROVIDER_STACK');
      expect(serializedMetadata).not.toContain('PRIVATE_MILA_SECRET');
    } finally {
      await fixture.cleanup();
    }
  });

  it('skips subjective proposal extraction for legacy non-agentic story turns', async () => {
    const completeChat = vi.fn(async (input) => {
      const text = JSON.stringify(input.messages);

      if (text.includes('subjective state proposals only')) {
        throw new Error('Non-agentic turns must not run subjective proposal extraction.');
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
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat,
      async *streamChat() {
        yield { type: 'delta', delta: 'Legacy narrator prose.' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());

      const result = await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'I look at the fountain.',
        },
        vi.fn(),
      );
      const pending = await fixture.backend.repositories.storySubjective.listPendingProposals({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(pending).toEqual([]);
      expect(completeChat).not.toHaveBeenCalled();
      expect(readStorySubjectiveProposalsMetadata(result.assistantMessage)).toMatchObject({
        status: 'skipped',
        items: [],
        quality: {
          input: 0,
          kept: 0,
          suppressed: { confidence: 0, weak: 0, cap: 0 },
          bySource: { manual: 0, agent: 0, extractor: 0, system: 0 },
          byKind: {},
        },
      });
    } finally {
      await fixture.cleanup();
    }
  });
});
