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
} from './story-runtime-service.test-harness';

describe('story runtime service subjective extraction gating', () => {
  it('keeps an agentic narrator turn complete when subjective extraction fails', async () => {
    const completeChat = vi.fn(async (input) => {
      const text = JSON.stringify(input.messages);

      if (text.includes('запрос планировщика интерактивной сцены')) {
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

      if (text.includes('запрос намерения агента персонажа')) {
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

      if (text.includes('запрос компоновщика интерактивной сцены')) {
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
