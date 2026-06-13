// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import { generateStoryChoices } from '@main/story/story-runtime-choices';
import {
  createBackendFixture,
  createMockStoryProject,
  readySceneSettings,
  setStorySettings,
} from '../services/story-runtime-service.test-harness';

describe('story runtime choices use case', () => {
  it('generates action choices and persists them as assistant metadata without changing prose', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    const completeChat = vi.fn(async (input) => {
      capturedMessages.push([...input.messages]);

      return {
        content:
          '```json\n{"choices":[{"label":"Постучать","actionText":"Я тихо стучу в дверь.","tags":["careful"],"risk":null,"tone":"quiet","mechanicHooks":{"trust":1},"rationale":"Мягкий бытовой ход."},{"label":"Позвать Анну","actionText":"Я зову Анну из коридора.","tags":["social"]}]}\n```',
        finishReason: 'stop',
      };
    });
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat,
      streamChat() {
        throw new Error('Choice generation must use completeChat.');
      },
    };
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);

      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content:
          'Я подхожу к двери.\n(Я: SECRET_PLAYER_SELF_FOR_CHOICES)\n(OOC: SECRET_DIRECTOR_FOR_CHOICES)',
      });
      const assistant = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'За дверью слышно, как кто-то ставит чашку на стол.',
        metadata: {
          story: {
            mechanics: {
              stateAfterSnapshotId: 'snapshot-after-turn',
            },
          },
        },
      });

      const result = await generateStoryChoices({
        repositories: fixture.backend.repositories,
        adapterRegistry: { get: () => fakeAdapter },
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        assistantMessageId: assistant.id,
      });

      expect(completeChat).toHaveBeenCalledTimes(1);
      expect(capturedMessages[0]?.some((message) => message.content.includes('JSON'))).toBe(true);
      expect(JSON.stringify(capturedMessages[0])).toContain('Я подхожу к двери.');
      expect(JSON.stringify(capturedMessages[0])).not.toContain('SECRET_PLAYER_SELF_FOR_CHOICES');
      expect(JSON.stringify(capturedMessages[0])).not.toContain('SECRET_DIRECTOR_FOR_CHOICES');
      expect(JSON.stringify(capturedMessages[0])).toContain(
        'mechanicHooks - legacy compatibility field',
      );
      expect(result.assistantMessage.content).toBe(
        'За дверью слышно, как кто-то ставит чашку на стол.',
      );
      expect(result.choices).toEqual([
        expect.objectContaining({
          id: expect.any(String),
          label: 'Постучать',
          actionText: 'Я тихо стучу в дверь.',
          tags: ['careful'],
          risk: null,
          tone: 'quiet',
          mechanicHooks: {},
          rationale: 'Мягкий бытовой ход.',
          createdAt: expect.any(String),
        }),
        expect.objectContaining({
          id: expect.any(String),
          label: 'Позвать Анну',
          actionText: 'Я зову Анну из коридора.',
          tags: ['social'],
          mechanicHooks: {},
          createdAt: expect.any(String),
        }),
      ]);
      expect(result.assistantMessage.metadata_json).toMatchObject({
        story: {
          mechanics: {
            stateAfterSnapshotId: 'snapshot-after-turn',
          },
          choices: {
            sourceAssistantMessageId: assistant.id,
            stateSnapshotId: 'snapshot-after-turn',
            generatedAt: expect.any(String),
            rawText: expect.stringContaining('"choices"'),
            choices: [
              expect.objectContaining({
                id: result.choices[0]?.id,
                actionText: 'Я тихо стучу в дверь.',
                mechanicHooks: {},
              }),
              expect.objectContaining({
                id: result.choices[1]?.id,
                actionText: 'Я зову Анну из коридора.',
                mechanicHooks: {},
              }),
            ],
          },
        },
      });
    } finally {
      await fixture.cleanup();
    }
  });
});
