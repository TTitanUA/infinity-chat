// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type {
  ProviderAdapter,
  ProviderChatMessage,
  ProviderChatStreamInput,
} from '@main/providers/types';
import { createStoryRepositories } from '@main/story/story-repositories';
import {
  createBackendFixture,
  createMockStoryProject,
  currentDefaultParticipantId,
  readySceneSettings,
  setStorySettings,
} from './story-runtime-service.test-harness';

describe('story runtime service agentic pipeline', () => {
  it('runs selected character agents before narrator and redacts private context from narrator metadata', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    const capturedProviderInputs: Array<Pick<ProviderChatStreamInput, 'providerId' | 'model'>> = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        capturedProviderInputs.push({ providerId: input.providerId, model: input.model });
        const text = JSON.stringify(input.messages);

        if (text.includes('запрос намерения агента персонажа')) {
          if (text.includes('PRIVATE_ANNA_SECRET')) {
            yield {
              type: 'delta',
              delta: JSON.stringify({
                intent: 'Offer tea without explaining why.',
                line: 'Хочешь чаю? PRIVATE_ANNA_SECRET',
                action: 'подвигает чашку ближе PRIVATE_ANNA_SECRET',
                feeling: 'осторожная забота PRIVATE_ANNA_SECRET',
                noticed: 'PRIVATE_ANNA_SECRET на столе',
                imageIntent: {
                  audience: 'игрок PRIVATE_ANNA_SECRET',
                  targetEntityId: '',
                  about: 'self',
                  aboutEntityId: '',
                  desiredShift: 'казаться спокойной PRIVATE_ANNA_SECRET',
                  method: 'чай без объяснений PRIVATE_ANNA_SECRET',
                  privateReasoning: 'PRIVATE_ANNA_SECRET should stay hidden',
                },
                publicConstraints: 'не раскрывать письмо PRIVATE_ANNA_SECRET',
                privateReasoning: 'PRIVATE_ANNA_SECRET should stay hidden',
              }),
            };
          } else {
            yield {
              type: 'delta',
              delta:
                '{"publicIntent":"Watch the player from the doorway.","speech":null,"action":"задерживается у двери","visibleEmotion":"настороженность","publicConstraints":["говорить мало"],"privateReasoning":"PRIVATE_BORIS_SECRET should stay hidden"}',
            };
          }
        } else if (text.includes('scene-state continuity extraction pass')) {
          yield {
            type: 'delta',
            delta:
              '{"version":1,"stats":[],"flags":[],"debug":{"mechanicsUsed":["none"],"rationale":"No mechanics change."}}',
          };
        } else {
          yield {
            type: 'delta',
            delta: 'Анна придвигает чашку, а Борис задерживается в дверях.',
          };
        }

        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      const storyRepos = createStoryRepositories(fixture.backend.db);
      const anna = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Анна',
        summary: 'Соседка с теплой чашкой.',
      });
      const boris = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Борис',
        summary: 'Сосед, который редко говорит.',
      });

      await fixture.backend.services.storyCharacterAgents.updateCharacterAgent({
        projectId: project.project.id,
        entityId: anna.id,
        config: {
          enabled: true,
          displayName: 'Анна',
          publicPersona: 'Теплая и наблюдательная.',
          privateNotes: 'PRIVATE_ANNA_SECRET хранит старое письмо.',
          goals: ['поддержать игрока'],
          boundaries: ['не раскрывать письмо'],
        },
      });
      await fixture.backend.services.storyCharacterAgents.updateCharacterAgent({
        projectId: project.project.id,
        entityId: boris.id,
        config: {
          enabled: true,
          displayName: 'Борис',
          publicPersona: 'Молчаливый и осторожный.',
          privateNotes: 'PRIVATE_BORIS_SECRET видел ночной свет.',
          goals: ['понять, опасен ли игрок'],
          boundaries: ['не говорить первым'],
        },
      });

      const sceneSetup = readySceneSettings().sceneSetup!;
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...sceneSetup,
            participants: [anna.id, boris.id],
            npcAgents: [
              { entityId: anna.id, enabled: true, agentMode: 'manual' },
              { entityId: boris.id, enabled: true, agentMode: 'manual' },
            ],
          },
        }),
      );

      const result = await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я спрашиваю, почему все собрались на кухне.',
        },
        vi.fn(),
      );
      const serializedCalls = capturedMessages.map((messages) => JSON.stringify(messages));
      const agentCallIndexes = serializedCalls
        .map((text, index) => ({ index, text }))
        .filter(({ text }) => text.includes('запрос намерения агента персонажа'));
      const agentCalls = agentCallIndexes.map(({ text }) => text);
      const narratorCallIndex = serializedCalls.findIndex((text) =>
        text.includes('Очищенные намерения агентов персонажей'),
      );
      const narratorCall = serializedCalls[narratorCallIndex];
      const storedRuns =
        await fixture.backend.repositories.storyCharacterAgents.listRunsForAssistantMessage(
          result.assistantMessage.id,
        );
      const serializedMetadata = JSON.stringify(result.assistantMessage.metadata);

      expect(agentCalls).toHaveLength(2);
      expect(agentCalls[0]).toContain('PRIVATE_ANNA_SECRET');
      expect(agentCalls[0]).not.toContain('PRIVATE_BORIS_SECRET');
      expect(agentCalls[0]).toContain(`Анна (${anna.ref_slug})`);
      expect(agentCalls[0]).toContain(`Борис (${boris.ref_slug})`);
      expect(agentCalls[0]).not.toContain(anna.id);
      expect(agentCalls[0]).not.toContain(boris.id);
      expect(agentCalls[1]).toContain('PRIVATE_BORIS_SECRET');
      expect(agentCalls[1]).not.toContain('PRIVATE_ANNA_SECRET');
      expect(agentCalls[1]).toContain(`Анна (${anna.ref_slug})`);
      expect(agentCalls[1]).toContain(`Борис (${boris.ref_slug})`);
      expect(agentCalls[1]).not.toContain(anna.id);
      expect(agentCalls[1]).not.toContain(boris.id);
      expect(narratorCall).toContain('Offer tea without explaining why.');
      expect(narratorCall).toContain('Watch the player from the doorway.');
      expect(narratorCall).toContain(`Анна (${anna.ref_slug})`);
      expect(narratorCall).toContain(`Борис (${boris.ref_slug})`);
      expect(narratorCall).not.toContain(anna.id);
      expect(narratorCall).not.toContain(boris.id);
      expect(narratorCall).not.toContain('PRIVATE_ANNA_SECRET');
      expect(narratorCall).not.toContain('PRIVATE_BORIS_SECRET');
      expect(agentCallIndexes.map(({ index }) => capturedProviderInputs[index])).toEqual([
        {
          providerId: result.assistantMessage.metadata.providerId,
          model: result.assistantMessage.metadata.providerModelId,
        },
        {
          providerId: result.assistantMessage.metadata.providerId,
          model: result.assistantMessage.metadata.providerModelId,
        },
      ]);
      expect(capturedProviderInputs[narratorCallIndex]).toEqual({
        providerId: result.assistantMessage.metadata.providerId,
        model: result.assistantMessage.metadata.providerModelId,
      });
      expect(storedRuns).toHaveLength(2);
      expect(storedRuns).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            status: 'ok',
            sanitized_intent_json: expect.objectContaining({
              publicIntent: 'Offer tea without explaining why.',
              intent: 'Offer tea without explaining why.',
              speech: 'Хочешь чаю? [redacted]',
              line: 'Хочешь чаю? [redacted]',
              action: 'подвигает чашку ближе [redacted]',
              visibleEmotion: 'осторожная забота [redacted]',
              feeling: 'осторожная забота [redacted]',
              noticed: '[redacted] на столе',
              imageIntent: {
                audience: 'игрок [redacted]',
                targetEntityId: null,
                about: 'self',
                aboutEntityId: null,
                desiredShift: 'казаться спокойной [redacted]',
                method: 'чай без объяснений [redacted]',
              },
              publicConstraints: ['не раскрывать письмо [redacted]'],
            }),
          }),
          expect.objectContaining({
            status: 'ok',
            sanitized_intent_json: expect.objectContaining({
              publicIntent: 'Watch the player from the doorway.',
              intent: 'Watch the player from the doorway.',
              line: null,
              visibleEmotion: 'настороженность',
              feeling: 'настороженность',
            }),
          }),
        ]),
      );
      expect(result.assistantMessage.metadata).toMatchObject({
        story: {
          characterAgents: {
            runs: expect.arrayContaining([
              expect.objectContaining({ entityId: anna.id, refSlug: anna.ref_slug }),
              expect.objectContaining({ entityId: boris.id, refSlug: boris.ref_slug }),
            ]),
          },
        },
      });
      expect(serializedMetadata).toContain('characterAgents');
      expect(serializedMetadata).toContain('Offer tea without explaining why.');
      expect(serializedMetadata).not.toContain('PRIVATE_ANNA_SECRET');
      expect(serializedMetadata).not.toContain('PRIVATE_BORIS_SECRET');
      expect(serializedMetadata).not.toContain('privateNotes');
      expect(serializedMetadata).not.toContain('privateReasoning');
      expect(serializedMetadata).not.toContain('запрос намерения агента персонажа');
    } finally {
      await fixture.cleanup();
    }
  });

  it('runs agentic actor scenes through planner agents composer and final writer', async () => {
    const capturedCalls: string[] = [];
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        const text = JSON.stringify(input.messages);

        if (text.includes('запрос планировщика интерактивной сцены')) {
          capturedCalls.push('planner');
          yield {
            type: 'delta',
            delta: JSON.stringify({
              beat: 'Макс проверяет, насколько героиня спокойна.',
              focusActors: ['CH_MAX_1'],
              constraints: ['не выводить OOC как реплику'],
              tone: 'quiet tension',
              orderHints: ['player before max'],
            }),
          };
        } else if (text.includes('запрос намерения агента персонажа')) {
          capturedCalls.push('agent');
          yield {
            type: 'delta',
            delta: JSON.stringify({
              intent: 'сделать вид, что он не ждал вопроса',
              line: 'Ты поздно.',
              feeling: 'нервничает',
              noticed: 'героиня улыбается слишком спокойно',
              imageIntent: {
                audience: 'hero',
                about: 'self',
                desiredShift: 'казаться равнодушным',
                method: 'короткая реплика',
              },
            }),
          };
        } else if (text.includes('запрос компоновщика интерактивной сцены')) {
          capturedCalls.push('composer');
          yield {
            type: 'delta',
            delta: JSON.stringify({
              eventSummary: 'Героиня улыбается, Макс отвечает коротко и скрывает нервозность.',
              orderedEvents: ['player smiles', 'max answers'],
              characterBeats: [
                {
                  actor: 'Макс',
                  outcome: 'скрывает нервозность',
                  line: 'Ты поздно.',
                  visibleEmotion: 'сдержанность',
                },
              ],
              writerInstructions: ['держать OOC как режиссерскую поправку'],
              unresolvedConflicts: [],
            }),
          };
        } else if (text.includes('story player self-report proposal extraction request')) {
          capturedCalls.push('player-self-report');
          yield { type: 'delta', delta: '{"proposals":[]}' };
        } else if (text.includes('subjective state proposals only')) {
          capturedCalls.push('subjective');
          yield { type: 'delta', delta: '{"proposals":[]}' };
        } else if (text.includes('scene-state continuity extraction pass')) {
          capturedCalls.push('mechanics');
          yield {
            type: 'delta',
            delta:
              '{"version":1,"stats":[],"flags":[],"debug":{"mechanicsUsed":["none"],"rationale":"No mechanics change."}}',
          };
        } else {
          capturedCalls.push('writer');
          yield {
            type: 'delta',
            delta: 'Ты улыбаешься Максу, и он отвечает коротко, будто это ничего не значит.',
          };
        }

        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      const storyRepos = createStoryRepositories(fixture.backend.db);
      const max = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Макс',
        summary: 'Сдержанный сосед.',
      });
      await fixture.backend.services.storyCharacterAgents.updateCharacterAgent({
        projectId: project.project.id,
        entityId: max.id,
        config: {
          enabled: true,
          displayName: 'Макс',
          publicPersona: 'Сдержанный и резкий.',
          privateNotes: 'PRIVATE_MAX_SECRET ждал героиню.',
          goals: ['скрыть ожидание'],
          boundaries: ['не признаться прямо'],
        },
      });
      const sceneSetup = readySceneSettings().sceneSetup!;

      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...sceneSetup,
            participants: [currentDefaultParticipantId, max.id],
            actors: [
              {
                entityId: currentDefaultParticipantId,
                controller: 'player',
                roleLabel: 'Героиня',
                instructions: 'Игрок действует через героиню.',
              },
              {
                entityId: max.id,
                controller: 'ai-personal',
                roleLabel: 'Макс',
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
            'Я улыбаюсь Максу.\n(Я: Я не показываю Максу, что начинаю ему доверять.)\n(OOC: Сделай сцену напряженнее, но без ссоры.)',
        },
        vi.fn(),
      );
      const writerCall = capturedMessages.find((messages) =>
        JSON.stringify(messages).includes('Event frame сцены'),
      );
      const plannerCall = capturedMessages.find((messages) =>
        JSON.stringify(messages).includes('запрос планировщика интерактивной сцены'),
      );
      const composerCall = capturedMessages.find((messages) =>
        JSON.stringify(messages).includes('запрос компоновщика интерактивной сцены'),
      );

      expect(capturedCalls).toEqual([
        'planner',
        'agent',
        'composer',
        'writer',
        'player-self-report',
        'subjective',
      ]);
      expect(JSON.stringify(plannerCall)).toContain('Сделай сцену напряженнее');
      expect(JSON.stringify(plannerCall)).toContain('не показываю Максу');
      expect(JSON.stringify(composerCall)).toContain('Сделай сцену напряженнее');
      expect(JSON.stringify(composerCall)).toContain('не показываю Максу');
      expect(JSON.stringify(writerCall)).toContain('playerAction: Я улыбаюсь Максу.');
      expect(JSON.stringify(writerCall)).toContain(
        'playerSelfReport: Я не показываю Максу, что начинаю ему доверять.',
      );
      expect(JSON.stringify(writerCall)).toContain('oocDirective: Сделай сцену напряженнее');
      expect(JSON.stringify(writerCall)).not.toContain('playerAction: Я улыбаюсь Максу.\\n(OOC:');
      expect(JSON.stringify(writerCall)).not.toContain('playerAction: Я улыбаюсь Максу.\\n(Я:');
      expect(result.userMessage.metadata).toMatchObject({
        story: {
          inputSplit: {
            playerAction: 'Я улыбаюсь Максу.',
            playerSelfReport: 'Я не показываю Максу, что начинаю ему доверять.',
            oocDirective: 'Сделай сцену напряженнее, но без ссоры.',
          },
        },
      });
      expect(result.assistantMessage.metadata).toMatchObject({
        story: {
          agentic: {
            inputSplit: {
              playerAction: 'Я улыбаюсь Максу.',
              playerSelfReport: 'Я не показываю Максу, что начинаю ему доверять.',
              oocDirective: 'Сделай сцену напряженнее, но без ссоры.',
            },
            planner: {
              beat: 'Макс проверяет, насколько героиня спокойна.',
            },
            composer: {
              eventSummary: 'Героиня улыбается, Макс отвечает коротко и скрывает нервозность.',
            },
            writer: {
              status: 'complete',
              contentLength: expect.any(Number),
            },
          },
        },
      });
      expect(JSON.stringify(result.assistantMessage.metadata)).toContain('казаться равнодушным');
      expect(JSON.stringify(result.assistantMessage.metadata)).not.toContain('PRIVATE_MAX_SECRET');
    } finally {
      await fixture.cleanup();
    }
  });
});
