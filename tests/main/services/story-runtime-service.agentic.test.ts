// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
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
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        const text = JSON.stringify(input.messages);

        if (text.includes('story character agent intent request')) {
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
                  about: 'self',
                  desiredShift: 'казаться спокойной PRIVATE_ANNA_SECRET',
                  method: 'чай без объяснений PRIVATE_ANNA_SECRET',
                  privateReasoning: 'PRIVATE_ANNA_SECRET should stay hidden',
                },
                publicConstraints: ['не раскрывать письмо', 'PRIVATE_ANNA_SECRET'],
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
      const agentCalls = serializedCalls.filter((text) =>
        text.includes('story character agent intent request'),
      );
      const narratorCall = serializedCalls.find((text) =>
        text.includes('Sanitized character agent intents'),
      );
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
      expect(serializedMetadata).not.toContain('story character agent intent request');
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

        if (text.includes('story agentic planner request')) {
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
        } else if (text.includes('story character agent intent request')) {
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
        } else if (text.includes('story agentic composer request')) {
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
        JSON.stringify(messages).includes('Agentic scene event frame'),
      );
      const plannerCall = capturedMessages.find((messages) =>
        JSON.stringify(messages).includes('story agentic planner request'),
      );
      const composerCall = capturedMessages.find((messages) =>
        JSON.stringify(messages).includes('story agentic composer request'),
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

  it('reruns agentic stages when rollback and regenerate replace narrator branches', async () => {
    const stageOrder: string[] = [];
    const capturedMessages: ProviderChatMessage[][] = [];
    let cycle = 0;
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        const text = JSON.stringify(input.messages);

        if (text.includes('story agentic planner request')) {
          cycle += 1;
          stageOrder.push(`planner:${cycle}`);
          yield {
            type: 'delta',
            delta: JSON.stringify({
              beat: `planner-cycle-${cycle}`,
              focusActors: ['CH_MILA_1'],
              constraints: [`constraint-cycle-${cycle}`],
              tone: `tone-cycle-${cycle}`,
              orderHints: [`order-cycle-${cycle}`],
            }),
          };
        } else if (text.includes('story character agent intent request')) {
          stageOrder.push(`agent:${cycle}`);
          yield {
            type: 'delta',
            delta: JSON.stringify({
              intent: `agent-intent-cycle-${cycle}`,
              line: `agent-line-cycle-${cycle}`,
              feeling: `agent-feeling-cycle-${cycle}`,
              noticed: `agent-noticed-cycle-${cycle}`,
              imageIntent: {
                audience: 'hero',
                about: 'self',
                desiredShift: `agent-shift-cycle-${cycle}`,
                method: `agent-method-cycle-${cycle}`,
              },
            }),
          };
        } else if (text.includes('story agentic composer request')) {
          stageOrder.push(`composer:${cycle}`);
          yield {
            type: 'delta',
            delta: JSON.stringify({
              eventSummary: `composer-cycle-${cycle}`,
              orderedEvents: [`event-cycle-${cycle}`],
              characterBeats: [
                {
                  actor: 'Мила',
                  outcome: `outcome-cycle-${cycle}`,
                  line: `line-cycle-${cycle}`,
                  visibleEmotion: `emotion-cycle-${cycle}`,
                },
              ],
              writerInstructions: [`writer-instruction-cycle-${cycle}`],
              unresolvedConflicts: [],
            }),
          };
        } else if (text.includes('subjective state proposals only')) {
          stageOrder.push(`subjective:${cycle}`);
          yield { type: 'delta', delta: '{"proposals":[]}' };
        } else if (text.includes('scene-state continuity extraction pass')) {
          stageOrder.push(`mechanics:${cycle}`);
          yield {
            type: 'delta',
            delta:
              '{"version":1,"stats":[],"flags":[],"debug":{"mechanicsUsed":["none"],"rationale":"No mechanics change."}}',
          };
        } else {
          stageOrder.push(`writer:${cycle}`);
          yield { type: 'delta', delta: `Ответ replacement ${cycle}` };
        }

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
        label: 'Мила',
        summary: 'Соседка, которая замечает детали.',
      });
      await fixture.backend.services.storyCharacterAgents.updateCharacterAgent({
        projectId: project.project.id,
        entityId: mila.id,
        config: {
          enabled: true,
          displayName: 'Мила',
          publicPersona: 'Внимательная и осторожная.',
          privateNotes: 'PRIVATE_MILA_SECRET знает больше, чем говорит.',
          goals: ['проверить настроение игрока'],
          boundaries: ['не раскрывать секрет прямо'],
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
                roleLabel: 'Героиня',
                instructions: 'Игрок действует через героиню.',
              },
              {
                entityId: mila.id,
                controller: 'ai-personal',
                roleLabel: 'Мила',
                instructions: '',
              },
            ],
            npcAgents: [],
          },
        }),
      );
      const targetUser = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Старое действие',
      });
      const oldAssistant = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Старый ответ',
        metadata: {
          story: {
            agentic: {
              planner: { beat: 'stale-planner' },
              composer: { eventSummary: 'stale-composer' },
            },
          },
        },
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Позже будет удалено',
      });

      await fixture.backend.services.storyRuntime.rollbackToMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          targetUserMessageId: targetUser.id,
          content: 'Действие после отката',
        },
        vi.fn(),
      );
      const afterRollback = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      expect(afterRollback.map((message) => message.content)).toEqual([
        'Действие после отката',
        'Ответ replacement 1',
      ]);
      expect(afterRollback[1]?.id).not.toBe(oldAssistant.id);
      expect(afterRollback[1]?.metadata).toMatchObject({
        story: {
          agentic: {
            planner: { beat: 'planner-cycle-1' },
            personalAgents: expect.arrayContaining([
              expect.objectContaining({ entityId: mila.id, status: 'ok' }),
            ]),
            composer: { eventSummary: 'composer-cycle-1' },
            writer: {
              status: 'complete',
              contentLength: expect.any(Number),
            },
          },
        },
      });
      expect(
        (
          afterRollback[1]?.metadata as {
            story?: { agentic?: { writer?: { contentLength?: unknown } } };
          }
        ).story?.agentic?.writer?.contentLength,
      ).toBeGreaterThan(0);
      expect(JSON.stringify(afterRollback[1]?.metadata)).not.toContain('stale-planner');
      expect(JSON.stringify(afterRollback[1]?.metadata)).not.toContain('stale-composer');
      expect(JSON.stringify(afterRollback[1]?.metadata)).not.toContain('PRIVATE_MILA_SECRET');

      await fixture.backend.services.storyRuntime.regenerateAssistantMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          assistantMessageId: afterRollback[1]!.id,
          instructions: 'DISTINCTIVE_REGENERATE оставить больше пауз',
        },
        vi.fn(),
      );
      const afterRegenerate = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });
      const regenerateInstructionCall = capturedMessages.find((messages) =>
        JSON.stringify(messages).includes('DISTINCTIVE_REGENERATE оставить больше пауз'),
      );

      expect(afterRegenerate.map((message) => message.content)).toEqual([
        'Действие после отката',
        'Ответ replacement 2',
      ]);
      expect(afterRegenerate[1]?.id).not.toBe(afterRollback[1]?.id);
      expect(afterRegenerate[1]?.metadata).toMatchObject({
        story: {
          agentic: {
            planner: { beat: 'planner-cycle-2' },
            personalAgents: expect.arrayContaining([
              expect.objectContaining({ entityId: mila.id, status: 'ok' }),
            ]),
            composer: { eventSummary: 'composer-cycle-2' },
            writer: {
              status: 'complete',
              contentLength: expect.any(Number),
            },
          },
        },
      });
      expect(
        (
          afterRegenerate[1]?.metadata as {
            story?: { agentic?: { writer?: { contentLength?: unknown } } };
          }
        ).story?.agentic?.writer?.contentLength,
      ).toBeGreaterThan(0);
      expect(JSON.stringify(afterRegenerate)).not.toContain('DISTINCTIVE_REGENERATE');
      expect(JSON.stringify(afterRegenerate[1]?.metadata)).not.toContain('PRIVATE_MILA_SECRET');
      expect(JSON.stringify(regenerateInstructionCall)).toContain(
        'Инструкция для перегенерации ответа: DISTINCTIVE_REGENERATE оставить больше пауз',
      );
      expect(JSON.stringify(regenerateInstructionCall)).toContain('Agentic scene event frame');
      expect(stageOrder).toEqual([
        'planner:1',
        'agent:1',
        'composer:1',
        'writer:1',
        'subjective:1',
        'planner:2',
        'agent:2',
        'composer:2',
        'writer:2',
        'subjective:2',
      ]);
    } finally {
      await fixture.cleanup();
    }
  });
});
