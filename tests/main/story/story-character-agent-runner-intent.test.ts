// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { runStoryCharacterAgents } from '@main/story/story-character-agent-runner';
import type { Repositories } from '@main/db/repositories';
import type { StoryCharacterAgentRunRow } from '@main/db/schema';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import {
  agent,
  createRunMock,
  getSystemPrompt,
  getUserPrompt,
  project,
  recentMessages,
  sceneSetup,
  session,
  state,
  storyEntityRefs,
  userMessage,
} from './story-character-agent-runner-test-utils';

describe('runStoryCharacterAgents intent parsing', () => {
  it('uses non-streaming completions for hidden personal NPC agent passes', async () => {
    const createRun = vi.fn(async (input) => {
      return {
        id: 'run-1',
        turn_run_id: input.turnRunId,
        project_id: input.projectId,
        session_id: input.sessionId,
        agent_id: input.agentId,
        entity_id: input.entityId,
        user_message_id: input.userMessageId,
        narrator_assistant_message_id: input.narratorAssistantMessageId,
        status: input.status,
        sanitized_intent_json: input.sanitizedIntent,
        trace_json: input.trace,
        error_json: input.error,
        created_at: '2026-06-05T10:01:00.000Z',
      } as StoryCharacterAgentRunRow;
    });
    const repositories = {
      storyCharacterAgents: {
        listEnabledByEntityIds: vi.fn(async () => [agent]),
        createRun,
      },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
      },
    } as unknown as Repositories;
    const capturedMessages: ProviderChatMessage[][] = [];
    const completeChat = vi.fn(async (input) => {
      capturedMessages.push([...input.messages]);

      return {
        content: JSON.stringify({
          intent: 'Max keeps his relaxed mask and blocks attention from the bag.',
          publicIntent: 'Max tries to look calm and prepared.',
          speech: 'Just being prepared.',
          action: 'keeps one hand on the bag',
          visibleEmotion: 'controlled calm',
          publicConstraints: ['do not reveal the secret'],
        }),
        finishReason: 'stop',
      };
    });
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat,
      streamChat() {
        throw new Error('Hidden character agent passes should not use streamChat.');
      },
    };

    const result = await runStoryCharacterAgents({
      repositories,
      adapter,
      providerId: 'provider-1',
      model: 'model-1',
      settings: {},
      project,
      session,
      userMessage,
      narratorAssistantMessageId: 'message-assistant-1',
      turnRunId: 'turn-run-1',
      recentMessages,
      sceneSetup,
      state,
      storyEntityRefs,
    });

    expect(result.intents).toHaveLength(1);
    expect(result.intents[0]).toMatchObject({
      entityId: 'actor-max',
      displayName: 'Max',
      status: 'ok',
      publicIntent: 'Max tries to look calm and prepared.',
      speech: 'Just being prepared.',
    });
    expect(result.intents[0]?.intent).not.toContain('spare key');
    expect(result.debugRuns[0]).toMatchObject({ runId: 'run-1', refSlug: 'CH_MAX_1' });
    expect(completeChat).toHaveBeenCalledTimes(1);
    expect(createRun).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'ok',
        trace: { redacted: true, responseLength: expect.any(Number), subjectiveContextItems: 0 },
      }),
    );
    const systemPrompt = getSystemPrompt(capturedMessages[0]);
    expect(systemPrompt).toContain('запрос намерения агента персонажа');
    expect(systemPrompt).toContain('CH_MAX_1');
    expect(systemPrompt).toContain('Субъективный контекст персонажа:\nnone');
  });

  it('parses and stores structured psyche self-report signals', async () => {
    const createRun = createRunMock();
    const repositories = {
      storyCharacterAgents: {
        listEnabledByEntityIds: vi.fn(async () => [agent]),
        createRun,
      },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
      },
    } as unknown as Repositories;
    const capturedMessages: ProviderChatMessage[][] = [];
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat: vi.fn(async (input) => {
        capturedMessages.push([...input.messages]);

        return {
          content: JSON.stringify({
            intent: 'Max keeps the relaxed mask while reassessing Hero.',
            publicIntent: 'Max tries to stay calm.',
            speech: 'Fine. You remembered.',
            visibleEmotion: 'controlled relief',
            psycheSignals: [
              {
                targetEntityId: 'actor-player',
                kind: 'sentiment',
                stateKey: 'warmth',
                summary: 'Max warms toward Hero after the returned key.',
                evidence: ['Hero returned the key.'],
                confidence: 0.78,
                polarity: 0.5,
                band: 1,
                rationale: 'This is Max reporting his own reaction.',
              },
              {
                targetEntityId: 'actor-player',
                kind: 'desiredImage',
                stateKey: 'mask',
                summary: 'Max wants Hero to see him as calm, not relieved.',
                evidence: ['Max keeps his relaxed mask.'],
                confidence: 0.7,
                polarity: 0,
                band: null,
                rationale: 'Image management is intentional.',
              },
            ],
          }),
          finishReason: 'stop',
        };
      }),
      streamChat() {
        throw new Error('Hidden character agent passes should not use streamChat.');
      },
    };

    const result = await runStoryCharacterAgents({
      repositories,
      adapter,
      providerId: 'provider-1',
      model: 'model-1',
      settings: {},
      project,
      session,
      userMessage,
      narratorAssistantMessageId: 'message-assistant-1',
      turnRunId: 'turn-run-1',
      recentMessages,
      sceneSetup,
      state,
      storyEntityRefs,
    });

    expect(result.intents[0]?.psycheSignals).toEqual([
      expect.objectContaining({ kind: 'sentiment', targetEntityId: 'actor-player' }),
      expect.objectContaining({ kind: 'desiredImage', stateKey: 'mask' }),
    ]);
    expect(result.debugRuns[0]?.psycheSignals).toEqual(result.intents[0]?.psycheSignals);
    expect(createRun).toHaveBeenCalledWith(
      expect.objectContaining({
        sanitizedIntent: expect.objectContaining({
          psycheSignals: expect.arrayContaining([
            expect.objectContaining({
              summary: 'Max warms toward Hero after the returned key.',
              rationale: 'This is Max reporting his own reaction.',
            }),
          ]),
        }),
      }),
    );
    expect(getSystemPrompt(capturedMessages[0])).toContain('psycheSignals');
  });

  it('parses typed image intent entity ids and prompts ambiguity rules', async () => {
    const createRun = createRunMock();
    const repositories = {
      storyCharacterAgents: {
        listEnabledByEntityIds: vi.fn(async () => [agent]),
        createRun,
      },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
      },
    } as unknown as Repositories;
    const capturedMessages: ProviderChatMessage[][] = [];
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat: vi.fn(async (input) => {
        capturedMessages.push([...input.messages]);

        return {
          content: JSON.stringify({
            intent: 'Max tries to seem unaffected.',
            publicIntent: 'Max keeps his voice clipped.',
            imageIntent: {
              audience: 'Hero',
              targetEntityId: 'actor-player',
              about: 'self',
              aboutEntityId: null,
              desiredShift: 'Hero should read Max as indifferent.',
              method: 'short answer',
            },
          }),
          finishReason: 'stop',
        };
      }),
      streamChat() {
        throw new Error('Hidden character agent passes should not use streamChat.');
      },
    };

    const result = await runStoryCharacterAgents({
      repositories,
      adapter,
      providerId: 'provider-1',
      model: 'model-1',
      settings: {},
      project,
      session,
      userMessage,
      narratorAssistantMessageId: 'message-assistant-1',
      turnRunId: 'turn-run-1',
      recentMessages,
      sceneSetup,
      state,
      storyEntityRefs,
    });

    expect(result.intents[0]?.imageIntent).toEqual({
      audience: 'Hero',
      targetEntityId: 'actor-player',
      about: 'self',
      aboutEntityId: null,
      desiredShift: 'Hero should read Max as indifferent.',
      method: 'short answer',
    });
    expect(createRun).toHaveBeenCalledWith(
      expect.objectContaining({
        sanitizedIntent: expect.objectContaining({
          imageIntent: expect.objectContaining({
            targetEntityId: 'actor-player',
            aboutEntityId: null,
          }),
        }),
      }),
    );

    const systemPrompt = getSystemPrompt(capturedMessages[0]);
    const userPrompt = getUserPrompt(capturedMessages[0]);

    expect(systemPrompt).toContain(
      'imageIntent.targetEntityId должен быть известным id присутствующей сущности сцены или null.',
    );
    expect(systemPrompt).toContain(
      'imageIntent.aboutEntityId равен null для себя либо известному id присутствующей сущности сцены.',
    );
    expect(systemPrompt).toContain(
      'Если цель/аудитория imageIntent неоднозначна, оставь imageIntent null, а не угадывай.',
    );
    expect(userPrompt).toContain('"targetEntityId":null');
    expect(userPrompt).toContain('"aboutEntityId":null');
  });

  it('redacts private fragments from structured psyche signals', async () => {
    const createRun = createRunMock();
    const repositories = {
      storyCharacterAgents: {
        listEnabledByEntityIds: vi.fn(async () => [agent]),
        createRun,
      },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
      },
    } as unknown as Repositories;
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat: vi.fn(async () => ({
        content: JSON.stringify({
          intent: 'Max hides the bag.',
          publicIntent: 'Max keeps things quiet.',
          psycheSignals: [
            {
              targetEntityId: 'actor-player',
              kind: 'belief',
              stateKey: 'hero-saw-secret',
              summary: 'Max worries Hero noticed The bag contains the spare key.',
              evidence: ['Hero looked at The bag contains the spare key.'],
              confidence: 0.8,
              polarity: -0.4,
              band: -1,
              rationale: 'The bag contains the spare key. should remain hidden.',
            },
          ],
        }),
        finishReason: 'stop',
      })),
      streamChat() {
        throw new Error('Hidden character agent passes should not use streamChat.');
      },
    };

    const result = await runStoryCharacterAgents({
      repositories,
      adapter,
      providerId: 'provider-1',
      model: 'model-1',
      settings: {},
      project,
      session,
      userMessage,
      narratorAssistantMessageId: 'message-assistant-1',
      turnRunId: 'turn-run-1',
      recentMessages,
      sceneSetup,
      state,
      storyEntityRefs,
    });

    const signal = result.intents[0]?.psycheSignals[0];

    expect(signal).toMatchObject({
      summary: 'Max worries Hero noticed [redacted]',
      evidence: ['Hero looked at [redacted]'],
      rationale: '[redacted] should remain hidden.',
    });
    expect(JSON.stringify(createRun.mock.calls[0]?.[0].sanitizedIntent)).not.toContain('spare key');
  });

  it('redacts private image intent text while preserving entity ids', async () => {
    const createRun = createRunMock();
    const repositories = {
      storyCharacterAgents: {
        listEnabledByEntityIds: vi.fn(async () => [agent]),
        createRun,
      },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
      },
    } as unknown as Repositories;
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat: vi.fn(async () => ({
        content: JSON.stringify({
          intent: 'Max hides the bag.',
          publicIntent: 'Max keeps things quiet.',
          imageIntent: {
            audience: 'Hero who noticed The bag contains the spare key.',
            targetEntityId: 'actor-player',
            about: 'self',
            aboutEntityId: null,
            desiredShift: 'Hero should forget The bag contains the spare key.',
            method: 'Deflect from The bag contains the spare key.',
          },
        }),
        finishReason: 'stop',
      })),
      streamChat() {
        throw new Error('Hidden character agent passes should not use streamChat.');
      },
    };

    const result = await runStoryCharacterAgents({
      repositories,
      adapter,
      providerId: 'provider-1',
      model: 'model-1',
      settings: {},
      project,
      session,
      userMessage,
      narratorAssistantMessageId: 'message-assistant-1',
      turnRunId: 'turn-run-1',
      recentMessages,
      sceneSetup,
      state,
      storyEntityRefs,
    });

    expect(result.intents[0]?.imageIntent).toEqual({
      audience: 'Hero who noticed [redacted]',
      targetEntityId: 'actor-player',
      about: 'self',
      aboutEntityId: null,
      desiredShift: 'Hero should forget [redacted]',
      method: 'Deflect from [redacted]',
    });
    expect(JSON.stringify(createRun.mock.calls[0]?.[0].sanitizedIntent)).not.toContain('spare key');
  });
});
