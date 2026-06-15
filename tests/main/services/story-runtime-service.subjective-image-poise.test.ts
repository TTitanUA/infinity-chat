// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createStoryRepositories } from '@main/story/story-repositories';
import {
  createBackendFixture,
  createMockStoryProject,
  currentDefaultParticipantId,
  readySceneSettings,
  setStorySettings,
  subjectiveValue,
} from './story-runtime-service.test-harness';

describe('story runtime service subjective image poise', () => {
  it('suppresses image poise duplicates from existing non-actor audience phantom rows', async () => {
    let createdObserverId = '';
    const completeChat = vi.fn(async (input) => {
      const text = JSON.stringify(input.messages);

      if (text.includes('запрос планировщика интерактивной сцены')) {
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

      if (text.includes('запрос намерения агента персонажа')) {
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

      if (text.includes('запрос компоновщика интерактивной сцены')) {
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
