// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ChatContextAssemblyReport } from '@main/chat';
import type { Repositories } from '@main/db/repositories';
import type { ProviderChatMessage } from '@main/providers/types';
import {
  createStoryNarratorTraceRecorder,
  persistStoryTraceSafely,
  recordStoryTraceContextAssembly,
  recordStoryTraceProviderError,
  recordStoryTraceProviderRequest,
  recordStoryTraceProviderResponse,
  recordStoryV2TraceGraph,
} from '@main/story/story-runtime-narrator-trace';
import type { StoryTurnV2Debug } from '@main/story/story-turn-v2-pipeline';

describe('story runtime narrator trace diagnostics', () => {
  it('records narrator trace nodes while redacting Story canon and provider secrets', async () => {
    const recorder = createStoryNarratorTraceRecorder({
      traceMode: 'development',
      projectId: 'project-1',
      sessionId: 'session-1',
      runId: 'run-1',
      assistantMessageId: 'assistant-1',
      userMessage: {
        id: 'user-1',
        content: 'Я спрашиваю Анну о фонтане.',
        order_index: 7,
      },
      modelSelection: modelSelectionFixture(),
    });

    recordStoryTraceContextAssembly(recorder, {
      modelSelection: modelSelectionFixture(),
      report: contextReportFixture(),
    });
    recordStoryTraceProviderRequest(recorder, {
      messages: providerMessagesFixture(),
      modelSelection: modelSelectionFixture(),
      providerSettings: {
        apiKey: 'super-secret-key',
        nested: { safeHeader: 'Bearer visible-token' },
      },
      runId: 'run-1',
    });
    recordStoryTraceProviderResponse(recorder, {
      content: 'Анна отвечает тише.',
      modelSelection: modelSelectionFixture(),
      runId: 'run-1',
    });
    recordStoryTraceProviderError(recorder, {
      error: new Error('provider broke'),
      partialContent: 'partial text',
      modelSelection: modelSelectionFixture(),
      runId: 'run-1',
    });

    const graph = recorder.graph();
    const graphText = JSON.stringify(graph);

    expect(graph?.edges).toEqual(
      expect.arrayContaining([
        { from: 'userInput', to: 'modelSelection' },
        { from: 'modelSelection', to: 'contextAssembly' },
        { from: 'contextAssembly', to: 'providerRequest' },
        { from: 'providerRequest', to: 'providerResponse' },
        { from: 'providerRequest', to: 'providerError' },
      ]),
    );
    expect(graph?.nodes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'userInput', kind: 'userInput' }),
        expect.objectContaining({ id: 'modelSelection', kind: 'modelSelection' }),
        expect.objectContaining({ id: 'contextAssembly', kind: 'contextAssembly' }),
        expect.objectContaining({ id: 'providerRequest', kind: 'providerRequest' }),
        expect.objectContaining({ id: 'providerResponse', kind: 'providerResponse' }),
        expect.objectContaining({ id: 'providerError', kind: 'providerError' }),
      ]),
    );
    expect(graphText).toContain('[redacted:story-canon]');
    expect(graphText).toContain('[redacted]');
    expect(graphText).toContain('[redacted:credential]');
    expect(graphText).not.toContain('CANON_SECRET_SUMMARY');
    expect(graphText).not.toContain('super-secret-key');
    expect(graphText).not.toContain('visible-token');

    const upsertTrace = vi.fn(async () => null);

    await persistStoryTraceSafely(
      { messageTraces: { upsertTrace } } as unknown as Repositories,
      recorder,
    );

    expect(upsertTrace).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'project-1',
        sessionId: 'session-1',
        assistantMessageId: 'assistant-1',
        runId: 'run-1',
        graph: expect.objectContaining({ version: 1 }),
      }),
    );
  });

  it('builds the v2 agentic pipeline graph (RAG → planner → NPC×N → writer → extraction)', () => {
    const recorder = createStoryNarratorTraceRecorder({
      traceMode: 'development',
      projectId: 'project-1',
      sessionId: 'session-1',
      runId: 'run-1',
      assistantMessageId: 'assistant-1',
      userMessage: { id: 'user-1', content: 'Я захожу на кухню.', order_index: 3 },
      modelSelection: modelSelectionFixture(),
      variant: 'v2',
    });

    recordStoryV2TraceGraph(recorder, {
      debug: storyTurnV2DebugFixture(),
      writerOutput: 'Финальная проза хода.',
      writerModel: { providerId: 'writer-provider', model: 'writer-model' },
      extractMetadata: {
        status: 'ok',
        perceptionLogged: 2,
        applied: { beatsAdded: 1 },
        trace: {
          systemPrompt: 'EXTRACT_SYSTEM',
          userPrompt: 'EXTRACT_USER',
          rawResponse: 'EXTRACT_RAW',
          model: { providerId: 'extraction-provider', model: 'extraction-model' },
        },
      },
      subjectiveExtractMetadata: {
        status: 'ok',
        pipeline: {},
        traces: [
          {
            holderEntityId: 'anna',
            systemPrompt: 'PSY_ANNA_SYS',
            userPrompt: 'PSY_ANNA_USER',
            rawResponse: 'PSY_ANNA_RAW',
            model: { providerId: 'extraction-provider', model: 'extraction-model' },
          },
          {
            holderEntityId: 'max',
            systemPrompt: 'PSY_MAX_SYS',
            userPrompt: 'PSY_MAX_USER',
            rawResponse: 'PSY_MAX_RAW',
            model: { providerId: 'extraction-provider', model: 'extraction-model' },
          },
        ],
      },
    });

    const graph = recorder.graph();
    const nodeById = new Map((graph?.nodes ?? []).map((node) => [node.id, node] as const));

    expect([...nodeById.keys()]).toEqual(
      expect.arrayContaining([
        'userInput',
        'storyRetrieval',
        'storyPlanner',
        'npcAgent:anna',
        'npcAgent:max',
        'storyWriter',
        'sceneExtraction',
        'psycheExtract:anna',
        'psycheExtract:max',
      ]),
    );
    // The v2 graph replaces the legacy writer/provider chain: those nodes must not appear.
    expect(nodeById.has('modelSelection')).toBe(false);
    expect(nodeById.has('providerRequest')).toBe(false);
    expect(nodeById.has('providerResponse')).toBe(false);

    expect(nodeById.get('npcAgent:anna')?.kind).toBe('storyNpcAgent');
    expect(nodeById.get('npcAgent:anna')?.status).toBe('success');
    // A degraded NPC agent maps to a 'skipped' node.
    expect(nodeById.get('npcAgent:max')?.status).toBe('skipped');
    expect(nodeById.get('sceneExtraction')?.kind).toBe('storySceneExtraction');
    expect(nodeById.get('psycheExtract:max')?.kind).toBe('storyPsycheExtraction');

    expect(graph?.edges).toEqual(
      expect.arrayContaining([
        { from: 'userInput', to: 'storyRetrieval' },
        { from: 'storyRetrieval', to: 'storyPlanner' },
        { from: 'storyPlanner', to: 'npcAgent:anna' },
        { from: 'storyPlanner', to: 'npcAgent:max' },
        // Real DAG dependency: max dependsOn anna.
        { from: 'npcAgent:anna', to: 'npcAgent:max' },
        { from: 'npcAgent:anna', to: 'storyWriter' },
        { from: 'npcAgent:max', to: 'storyWriter' },
        { from: 'storyWriter', to: 'sceneExtraction' },
        { from: 'sceneExtraction', to: 'psycheExtract:anna' },
        { from: 'sceneExtraction', to: 'psycheExtract:max' },
      ]),
    );

    const plannerPayload = nodeById.get('storyPlanner')?.payload as {
      input: { systemPrompt: string };
      output: { rawResponse: string };
    };
    expect(plannerPayload.input.systemPrompt).toBe('PLANNER_SYSTEM');
    expect(plannerPayload.output.rawResponse).toBe('{"dag":[]}');

    const writerPayload = nodeById.get('storyWriter')?.payload as {
      input: { turnInstruction: string };
      output: { prose: string };
    };
    expect(writerPayload.input.turnInstruction).toBe('WRITER_INSTRUCTION');
    expect(writerPayload.output.prose).toBe('Финальная проза хода.');

    // Author-owned agent prompts are shown in full (consistent with the v2 turn debug intent).
    const annaPayload = nodeById.get('npcAgent:anna')?.payload as {
      input: { systemPrompt: string };
      output: { rawResponse: string };
    };
    expect(annaPayload.input.systemPrompt).toBe('ANNA_SYSTEM');
    expect(annaPayload.output.rawResponse).toBe('ANNA_RAW');

    // Ф1 model roles (live-gate condition): planner/npc/writer/extraction/psyche узлы должны нести
    // ФАКТИЧЕСКУЮ модель этой стадии в details — иначе трасса не отличима от общей модели проекта.
    expect(nodeById.get('storyPlanner')?.details).toMatchObject({
      model: { providerId: 'planner-provider', model: 'planner-model' },
    });
    expect(nodeById.get('npcAgent:anna')?.details).toMatchObject({
      model: { providerId: 'anna-provider', model: 'anna-model' },
    });
    // Max degraded → trace null → узел не несёт model (fail-soft: нет данных, не выдумываем).
    expect(nodeById.get('npcAgent:max')?.details).not.toHaveProperty('model');
    expect(nodeById.get('storyWriter')?.details).toMatchObject({
      model: { providerId: 'writer-provider', model: 'writer-model' },
    });
    expect(nodeById.get('sceneExtraction')?.details).toMatchObject({
      model: { providerId: 'extraction-provider', model: 'extraction-model' },
    });
    expect(nodeById.get('psycheExtract:anna')?.details).toMatchObject({
      model: { providerId: 'extraction-provider', model: 'extraction-model' },
    });
  });
});

function storyTurnV2DebugFixture(): StoryTurnV2Debug {
  return {
    activeNpcEntityIds: ['anna', 'max'],
    candidatePoolSize: 12,
    sceneState: {
      location: 'Кухня',
      present: ['anna', 'max'],
      timeBlock: null,
      currentThread: null,
      beats: [],
      openQuestions: [],
      positions: [],
      objectStates: [],
    },
    planner: {
      beatHint: 'к ссоре',
      dag: [
        { npcEntityId: 'anna', dependsOn: [] },
        { npcEntityId: 'max', dependsOn: ['anna'] },
      ],
      trace: {
        systemPrompt: 'PLANNER_SYSTEM',
        userPrompt: 'PLANNER_USER',
        rawResponse: '{"dag":[]}',
        model: { providerId: 'planner-provider', model: 'planner-model' },
      },
    },
    npcs: [
      {
        entityId: 'anna',
        label: 'Анна',
        status: 'ok',
        topKCount: 5,
        query: 'agenda anna',
        public: { entityId: 'anna', action: null, line: 'Доброе утро.', visibleEmotion: null },
        proposal: { entityId: 'anna', psycheSignals: [], perceptionDeltas: [] },
        trace: {
          systemPrompt: 'ANNA_SYSTEM',
          userPrompt: 'ANNA_USER',
          rawResponse: 'ANNA_RAW',
          model: { providerId: 'anna-provider', model: 'anna-model' },
        },
      },
      {
        entityId: 'max',
        label: 'Макс',
        status: 'degraded',
        topKCount: 0,
        query: 'agenda max',
        public: { entityId: 'max', action: null, line: null, visibleEmotion: null },
        proposal: { entityId: 'max', psycheSignals: [], perceptionDeltas: [] },
        trace: null,
        error: 'JSON parse failed',
      },
    ],
    writer: { rerankQuery: 'writer-q', turnInstruction: 'WRITER_INSTRUCTION' },
  } as StoryTurnV2Debug;
}

function modelSelectionFixture() {
  return {
    source: 'project',
    provider: {
      id: 'provider-1',
      kind: 'mock',
    },
    chatModel: {
      id: 'model-1',
      display_name: 'Story Model',
      provider_model_id: 'gemma4-story',
      context_window: 4096,
    },
  } as const;
}

function contextReportFixture(): ChatContextAssemblyReport {
  return {
    version: 1,
    totalInputTokens: 42,
    inputBudget: 1000,
    outputHeadroom: 200,
    contextWindow: 1200,
    source: 'estimated',
    tokenizerProfile: { kind: 'estimated' },
    tokenizer: { id: 'estimated', source: 'estimated' },
    segments: [
      {
        id: 'storyCanon',
        label: 'Story canon',
        tokenCountBefore: 20,
        tokenCountAfter: 20,
        budget: 100,
        source: 'estimated',
        included: true,
      },
    ],
    decisions: [{ segmentId: 'storyCanon', action: 'include', reason: 'within budget' }],
  };
}

function providerMessagesFixture(): ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: 'Контекст канона истории:\nCANON_SECRET_SUMMARY must not leak into traces.',
    },
    {
      role: 'user',
      content: 'Visible player action.',
    },
  ];
}
