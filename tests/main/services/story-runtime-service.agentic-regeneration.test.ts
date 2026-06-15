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

describe('story runtime service agentic regeneration', () => {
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

        if (text.includes('запрос планировщика интерактивной сцены')) {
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
        } else if (text.includes('запрос намерения агента персонажа')) {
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
        } else if (text.includes('запрос компоновщика интерактивной сцены')) {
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
      expect(JSON.stringify(regenerateInstructionCall)).toContain('Event frame сцены');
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
