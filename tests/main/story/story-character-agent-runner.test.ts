// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { runStoryCharacterAgents } from '@main/story/story-character-agent-runner';
import type { Repositories } from '@main/db/repositories';
import type { StorySubjectiveStateRow } from '@main/db/schema';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import {
  actorSceneSetup,
  actorStoryEntityRefs,
  agent,
  ariAgent,
  beaAgent,
  createAdapter,
  createRunMock,
  getSystemPrompt,
  getUserPrompt,
  project,
  recentMessages,
  sceneSetup,
  session,
  state,
  storyEntityRefs,
  subjectiveStateRow,
  userMessage,
} from './story-character-agent-runner-test-utils';

describe('runStoryCharacterAgents', () => {
  it('selects ai-personal actors in actor order before legacy npc agents', async () => {
    const createRun = createRunMock();
    const repositories = {
      storyCharacterAgents: {
        listEnabledByEntityIds: vi.fn(async () => [beaAgent, ariAgent]),
        createRun,
      },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
      },
    } as unknown as Repositories;
    const adapter = createAdapter();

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
      sceneSetup: {
        ...actorSceneSetup,
        npcAgents: [{ entityId: 'actor-player', enabled: true, agentMode: 'manual' }],
      },
      state,
      storyEntityRefs: actorStoryEntityRefs,
    });

    expect(repositories.storyCharacterAgents.listEnabledByEntityIds).toHaveBeenCalledWith({
      projectId: 'project-1',
      entityIds: ['actor-ari', 'actor-bea'],
    });
    expect(repositories.storySubjective.listStatesForHolders).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'session-1',
      holderEntityIds: ['actor-ari', 'actor-bea'],
    });
    expect(result.intents.map((intent) => intent.entityId)).toEqual(['actor-ari', 'actor-bea']);
    expect(result.intents.map((intent) => intent.displayName)).toEqual(['Ari', 'Bea']);
    expect(adapter.completeChat).toHaveBeenCalledTimes(2);
  });

  it('feeds each selected actor only its own subjective context', async () => {
    const createRun = createRunMock();
    const subjectiveRows = [
      subjectiveStateRow({
        holderEntityId: 'actor-ari',
        targetEntityId: 'actor-bea',
        kind: 'sentiment',
        stateKey: 'toward-bea',
        summary: 'Ari trusts Bea with the locked bag',
      }),
      subjectiveStateRow({
        holderEntityId: 'actor-bea',
        targetEntityId: 'actor-ari',
        kind: 'phantom',
        stateKey: 'ari-shadow',
        summary: 'Bea imagines Ari is about to accuse her',
      }),
      subjectiveStateRow({
        holderEntityId: 'actor-bea',
        targetEntityId: null,
        kind: 'currentThought',
        stateKey: 'active-thought',
        summary: 'Bea wants to leave before questions sharpen',
      }),
      subjectiveStateRow({
        holderEntityId: 'actor-ari',
        targetEntityId: 'actor-dina',
        kind: 'belief',
        stateKey: 'dina-plan',
        summary: 'Dina already knows the bag is missing',
      }),
    ];
    const repositories = {
      storyCharacterAgents: {
        listEnabledByEntityIds: vi.fn(async () => [ariAgent, beaAgent]),
        createRun,
      },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => subjectiveRows),
      },
    } as unknown as Repositories;
    const capturedMessages: ProviderChatMessage[][] = [];
    const adapter = createAdapter(capturedMessages);

    await runStoryCharacterAgents({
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
      sceneSetup: actorSceneSetup,
      state,
      storyEntityRefs: actorStoryEntityRefs,
    });

    const ariPrompt = getSystemPrompt(capturedMessages[0]);
    const beaPrompt = getSystemPrompt(capturedMessages[1]);

    expect(ariPrompt).toContain('Субъективный контекст персонажа:');
    expect(ariPrompt).toContain('Ari trusts Bea with the locked bag');
    expect(ariPrompt).not.toContain('Bea imagines Ari is about to accuse her');
    expect(ariPrompt).not.toContain('Bea wants to leave before questions sharpen');
    expect(ariPrompt).not.toContain('Dina already knows the bag is missing');
    expect(beaPrompt).toContain('Bea imagines Ari is about to accuse her');
    expect(beaPrompt).toContain('Bea wants to leave before questions sharpen');
    expect(createRun).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        entityId: 'actor-ari',
        trace: { redacted: true, responseLength: expect.any(Number), subjectiveContextItems: 1 },
      }),
    );
    expect(JSON.stringify(createRun.mock.calls[0]?.[0].trace)).not.toContain('Ari trusts Bea');
  });

  it('does not expose player private self-report or OOC in NPC public transcript context', async () => {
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
    const adapter = createAdapter(capturedMessages);

    await runStoryCharacterAgents({
      repositories,
      adapter,
      providerId: 'provider-1',
      model: 'model-1',
      settings: {},
      project,
      session,
      userMessage: {
        ...userMessage,
        content: 'Hero glances at Max.\n(Я: SECRET_PLAYER_SELF)\n(OOC: SECRET_DIRECTOR_NOTE)',
      },
      narratorAssistantMessageId: 'message-assistant-1',
      turnRunId: 'turn-run-1',
      recentMessages: [
        ...recentMessages,
        {
          ...userMessage,
          id: 'message-old-user-1',
          content: 'Hero closes the bag.\n(Я: SECRET_OLD_SELF)\n(OOC: SECRET_OLD_OOC)',
        },
      ],
      sceneSetup,
      state,
      storyEntityRefs,
    });

    const userPrompt = getUserPrompt(capturedMessages[0]);

    expect(userPrompt).toContain('Действие игрока: Hero glances at Max.');
    expect(userPrompt).toContain('user: Hero closes the bag.');
    expect(userPrompt).not.toContain('SECRET_PLAYER_SELF');
    expect(userPrompt).not.toContain('SECRET_DIRECTOR_NOTE');
    expect(userPrompt).not.toContain('SECRET_OLD_SELF');
    expect(userPrompt).not.toContain('SECRET_OLD_OOC');
  });

  it('passes sectioned subjective read-path context with private prompt semantics and count-only trace', async () => {
    const subjectiveRows = [
      subjectiveStateRow({
        holderEntityId: 'actor-max',
        targetEntityId: null,
        kind: 'currentThought',
        stateKey: 'active-thought',
        summary: 'Max needs to keep the conversation gentle',
      }),
      subjectiveStateRow({
        holderEntityId: 'actor-max',
        targetEntityId: null,
        kind: 'drive',
        stateKey: 'default',
        summary: 'Max wants to keep control without starting a fight',
      }),
      subjectiveStateRow({
        holderEntityId: 'actor-max',
        targetEntityId: 'actor-player',
        kind: 'desiredImage',
        stateKey: 'mask',
        summary: 'Max wants Hero to read him as calm, not relieved',
      }),
      subjectiveStateRow({
        holderEntityId: 'actor-max',
        targetEntityId: 'actor-player',
        kind: 'phantom',
        stateKey: 'hero-suspicion',
        summary: 'Max imagines Hero is reading every pause as guilt',
      }),
      subjectiveStateRow({
        holderEntityId: 'actor-max',
        targetEntityId: 'actor-player',
        kind: 'belief',
        stateKey: 'hero-knows',
        summary: 'Max believes Hero may know the bag matters',
      }),
      subjectiveStateRow({
        holderEntityId: 'actor-max',
        targetEntityId: 'actor-player',
        kind: 'sentiment',
        stateKey: 'trust',
        summary: 'Max trusts Hero a little more',
      }),
    ];
    const sectionedSubjectiveBlock = [
      'Subjective context for this character:',
      'Current private thought:',
      '- [active-thought, confidence 0.82, polarity +0.4, band +1]: Max needs to keep the conversation gentle',
      '  evidence: from prior turn',
      'Drive / motivation:',
      '- [default, confidence 0.8, polarity +0.3, band +1]: Max wants to keep control without starting a fight',
      '  evidence: prior scene',
      'Desired image / image management:',
      '- toward Hero (CH_HERO_1) [mask, confidence 0.7, polarity 0]: Max wants Hero to read him as calm, not relieved',
      '  evidence: kept his voice level',
      'Phantoms / perceived images:',
      '- toward Hero (CH_HERO_1) [hero-suspicion, confidence 0.8, polarity +0.3, band +1]: Max imagines Hero is reading every pause as guilt',
      'Beliefs:',
      '- toward Hero (CH_HERO_1) [hero-knows, confidence 0.8, polarity +0.3, band +1]: Max believes Hero may know the bag matters',
      'Sentiments:',
      '- toward Hero (CH_HERO_1) [trust, confidence 0.68, polarity +0.4]: Max trusts Hero a little more',
    ].join('\n');
    const buildStorySubjectiveContextByHolder = vi.fn(
      (input: {
        readonly holderEntityIds: readonly string[];
        readonly rows: readonly StorySubjectiveStateRow[];
      }) => {
        expect(input.rows).toEqual(subjectiveRows);
        expect(input.holderEntityIds).toEqual(['actor-max']);

        return new Map([['actor-max', sectionedSubjectiveBlock]]);
      },
    );

    vi.resetModules();
    vi.doMock('@main/story/story-subjective-context', () => ({
      buildStorySubjectiveContextByHolder,
    }));

    try {
      const { runStoryCharacterAgents: runWithMockedSubjectiveContext } =
        await import('@main/story/story-character-agent-runner');
      const createRun = createRunMock();
      const repositories = {
        storyCharacterAgents: {
          listEnabledByEntityIds: vi.fn(async () => [agent]),
          createRun,
        },
        storySubjective: {
          listStatesForHolders: vi.fn(async () => subjectiveRows),
        },
      } as unknown as Repositories;
      const capturedMessages: ProviderChatMessage[][] = [];
      const adapter = createAdapter(capturedMessages);

      await runWithMockedSubjectiveContext({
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

      const systemPrompt = getSystemPrompt(capturedMessages[0]);

      expect(systemPrompt).toContain(sectionedSubjectiveBlock);
      expect(systemPrompt).toContain(
        'currentThought — приватная подсказка намерения: используй ее для вывода намерения, но не раскрывай дословно в публичной прозе, пока персонаж не выберет видимое поведение или реплику.',
      );
      expect(systemPrompt).toContain(
        'drive — приватный внутренний контекст: используй для устойчивой мотивации, намерения, сдержанности, выбора реплики/действия и будущего самоотчета, не раскрывая дословно.',
      );
      expect(systemPrompt).toContain(
        'desiredImage и phantoms — состояние управления образом/восприятия: desiredImage — то, каким этот персонаж хочет казаться другим, а phantoms — то, что этот персонаж воспринимает или воображает о других.',
      );
      expect(systemPrompt).toContain(
        'beliefs и sentiments субъективны и могут быть ошибочны; пусть влияют на поведение, но не считай их объективными фактами сцены.',
      );
      expect(systemPrompt).toContain(
        'Никогда не раскрывай приватный субъективный контекст, приватные заметки или скрытые подсказки прямо в публичных полях.',
      );
      expect(systemPrompt).toContain(
        'Все текстовые поля ответа JSON пиши на русском языке проекта; JSON-ключи остаются как в схеме.',
      );
      expect(systemPrompt).toContain(
        'В psycheSignals.summary, evidence и rationale не оставляй безымянные местоимения про присутствующих персонажей: называй цель именем или refSlug.',
      );
      expect(systemPrompt).toContain(
        'currentThought и drive остаются внутренними self/default слотами; если мысль или мотивация фактически описывает отношение к другому персонажу, дополнительно верни направленный sentiment, belief, phantom или desiredImage с targetEntityId этого персонажа.',
      );
      expect(createRun).toHaveBeenCalledWith(
        expect.objectContaining({
          trace: { redacted: true, responseLength: expect.any(Number), subjectiveContextItems: 6 },
        }),
      );

      const traceJson = JSON.stringify(createRun.mock.calls[0]?.[0].trace);

      expect(traceJson).toContain('"redacted":true');
      expect(traceJson).not.toContain('Max needs to keep the conversation gentle');
      expect(traceJson).not.toContain('Max wants to keep control without starting a fight');
      expect(traceJson).not.toContain('Max wants Hero to read him as calm, not relieved');
      expect(traceJson).not.toContain('Max imagines Hero is reading every pause as guilt');
      expect(traceJson).not.toContain('Max believes Hero may know the bag matters');
      expect(traceJson).not.toContain('Max trusts Hero a little more');
    } finally {
      vi.doUnmock('@main/story/story-subjective-context');
      vi.resetModules();
    }
  });

  it('does not load subjective rows when no personal agents are selected', async () => {
    const repositories = {
      storyCharacterAgents: {
        listEnabledByEntityIds: vi.fn(async () => []),
        createRun: createRunMock(),
      },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
      },
    } as unknown as Repositories;
    const adapter = createAdapter();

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
      sceneSetup: { ...sceneSetup, npcAgents: [] },
      state,
      storyEntityRefs,
    });

    expect(result).toEqual({ intents: [], debugRuns: [] });
    expect(repositories.storySubjective.listStatesForHolders).not.toHaveBeenCalled();
    expect(adapter.completeChat).not.toHaveBeenCalled();
  });

  it('isolates a failed actor pass while keeping deterministic order for the rest', async () => {
    const createRun = createRunMock();
    const repositories = {
      storyCharacterAgents: {
        listEnabledByEntityIds: vi.fn(async () => [ariAgent, beaAgent]),
        createRun,
      },
      storySubjective: {
        listStatesForHolders: vi.fn(async () => []),
      },
    } as unknown as Repositories;
    const completeChat = vi.fn(async (input: { readonly messages: ProviderChatMessage[] }) => {
      if (JSON.stringify(input.messages).includes('agent.displayName: Ari')) {
        return { content: 'not valid character-agent json', finishReason: 'stop' as const };
      }

      return {
        content: JSON.stringify({
          intent: 'Bea stays composed.',
          publicIntent: 'Bea keeps the room calm.',
          speech: null,
          action: 'glances at the door',
          visibleEmotion: 'steady',
          publicConstraints: [],
        }),
        finishReason: 'stop' as const,
      };
    });
    const adapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat,
      streamChat() {
        throw new Error('Hidden character agent passes should not use streamChat.');
      },
    } as unknown as ProviderAdapter;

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
      sceneSetup: actorSceneSetup,
      state,
      storyEntityRefs: actorStoryEntityRefs,
    });

    expect(completeChat).toHaveBeenCalledTimes(2);
    expect(result.intents.map((intent) => intent.entityId)).toEqual(['actor-bea']);
    expect(result.debugRuns.map((run) => run.refSlug)).toEqual(['CH_ARI_1', 'CH_BEA_1']);
    expect(result.debugRuns[0]?.status).toBe('error');
    expect(result.debugRuns[1]?.status).toBe('ok');
  });
});
