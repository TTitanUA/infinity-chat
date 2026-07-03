// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createMessageTraceRecorder } from '@main/chat';
import { recordCopilotTraceGraph } from '@main/story/copilot-trace';
import type { StoryStageTrace } from '@main/story/story-llm-json';

function recorder() {
  return createMessageTraceRecorder({
    mode: 'development',
    projectId: 'project-1',
    sessionId: 'thread-1',
    runId: 'run-1',
    assistantMessageId: 'message-1',
  });
}

function stageTrace(overrides: Partial<StoryStageTrace> = {}): StoryStageTrace {
  return {
    systemPrompt: 'system prompt',
    userPrompt: 'user prompt',
    rawResponse: '{"ok":true}',
    model: { providerId: 'provider-1', model: 'model-1' },
    ...overrides,
  };
}

describe('recordCopilotTraceGraph', () => {
  it('records userInput -> storyRetrieval(skipped) -> copilotDispatcher for a reply decision without recall', () => {
    const trace = recorder();

    recordCopilotTraceGraph(trace, {
      userMessage: 'Уточни, о ком речь.',
      dispatcherTraces: [stageTrace()],
      decision: { action: 'reply', text: 'Уточни, о каком персонаже речь.' },
    });

    const graph = trace.graph();

    expect(graph).not.toBeNull();
    const nodeIds = graph!.nodes.map((node) => node.id);

    expect(nodeIds).toEqual(['userInput', 'storyRetrieval', 'copilotDispatcher']);
    expect(graph!.nodes.find((node) => node.id === 'storyRetrieval')?.status).toBe('skipped');
    expect(graph!.nodes.find((node) => node.id === 'copilotDispatcher')?.status).toBe('success');
    expect(graph!.edges).toEqual([
      { from: 'userInput', to: 'storyRetrieval' },
      { from: 'storyRetrieval', to: 'copilotDispatcher' },
    ]);
  });

  it('marks storyRetrieval as success with stats when recall was performed', () => {
    const trace = recorder();

    recordCopilotTraceGraph(trace, {
      userMessage: 'Создай персонажа.',
      recall: { query: 'Создай персонажа.', canonFound: true, memoryCount: 3 },
      dispatcherTraces: [stageTrace()],
      decision: { action: 'reply', text: 'Ок.' },
    });

    const graph = trace.graph();
    const retrievalNode = graph!.nodes.find((node) => node.id === 'storyRetrieval');

    expect(retrievalNode?.status).toBe('success');
    expect(retrievalNode?.details).toMatchObject({ canonFound: true, memoryCount: 3 });
  });

  it('marks copilotDispatcher as error and records the error message when the decision is null', () => {
    const trace = recorder();

    recordCopilotTraceGraph(trace, {
      userMessage: 'Мусор мусор мусор.',
      dispatcherTraces: [stageTrace(), stageTrace()],
      decision: null,
      dispatcherError: 'Диспетчер соавтора не вернул валидное решение после 3 попыток.',
    });

    const graph = trace.graph();
    const dispatcherNode = graph!.nodes.find((node) => node.id === 'copilotDispatcher');

    expect(dispatcherNode?.status).toBe('error');
    expect(dispatcherNode?.details).toMatchObject({
      attempts: 2,
      error: 'Диспетчер соавтора не вернул валидное решение после 3 попыток.',
    });
  });

  it('chains operation stages after the dispatcher node, one node per stage trace', () => {
    const trace = recorder();

    recordCopilotTraceGraph(trace, {
      userMessage: 'Создай Ольгу и свяжи с Анной.',
      dispatcherTraces: [stageTrace()],
      decision: {
        action: 'operation',
        operation: 'entity.create',
        kindId: 'character',
        instruction: 'Создай Ольгу.',
      },
      operation: {
        kind: 'entity.create',
        traces: [stageTrace({ rawResponse: '{"name":"Ольга"}' }), stageTrace({ rawResponse: '{"relations":[]}' })],
        proposalId: 'proposal-1',
      },
    });

    const graph = trace.graph();
    const nodeIds = graph!.nodes.map((node) => node.id);

    expect(nodeIds).toEqual([
      'userInput',
      'storyRetrieval',
      'copilotDispatcher',
      'copilotOperationStage:0',
      'copilotOperationStage:1',
    ]);
    expect(graph!.edges).toEqual([
      { from: 'userInput', to: 'storyRetrieval' },
      { from: 'storyRetrieval', to: 'copilotDispatcher' },
      { from: 'copilotDispatcher', to: 'copilotOperationStage:0' },
      { from: 'copilotOperationStage:0', to: 'copilotOperationStage:1' },
    ]);
    expect(graph!.nodes.every((node) => node.status !== 'error')).toBe(true);

    const lastStage = graph!.nodes.find((node) => node.id === 'copilotOperationStage:1');

    expect(lastStage?.details).toMatchObject({ proposalId: 'proposal-1' });
  });

  it('marks only the last operation stage as error when the operation failed', () => {
    const trace = recorder();

    recordCopilotTraceGraph(trace, {
      userMessage: 'Правка сущности.',
      dispatcherTraces: [stageTrace()],
      decision: {
        action: 'operation',
        operation: 'entity.patch',
        targetEntityId: 'entity-anna',
        instruction: 'Заполни характер.',
      },
      operation: {
        kind: 'entity.patch',
        traces: [stageTrace(), stageTrace()],
        error: 'Модель не предложила изменений.',
      },
    });

    const graph = trace.graph();
    const firstStage = graph!.nodes.find((node) => node.id === 'copilotOperationStage:0');
    const secondStage = graph!.nodes.find((node) => node.id === 'copilotOperationStage:1');

    expect(firstStage?.status).toBe('success');
    expect(secondStage?.status).toBe('error');
    expect(secondStage?.details).toMatchObject({ error: 'Модель не предложила изменений.' });
  });

  it('records a single error stage node when the operation failed before any LLM call', () => {
    const trace = recorder();

    recordCopilotTraceGraph(trace, {
      userMessage: 'Заполни пропуски.',
      dispatcherTraces: [stageTrace()],
      decision: {
        action: 'operation',
        operation: 'audit.fill',
        instruction: 'Заполни пропуски.',
      },
      operation: { kind: 'audit.fill', traces: [], error: 'В чек-листе нет пропусков.' },
    });

    const graph = trace.graph();

    // Ошибка операции, упавшей ДО первого LLM-вызова, должна быть видна в графе отдельным
    // error-узлом — иначе трасса выглядит как успешный ход диспетчера без следа провала.
    expect(graph!.nodes.map((node) => node.id)).toEqual([
      'userInput',
      'storyRetrieval',
      'copilotDispatcher',
      'copilotOperationStage:0',
    ]);

    const earlyFailNode = graph!.nodes.find((node) => node.id === 'copilotOperationStage:0');

    expect(earlyFailNode?.status).toBe('error');
    expect(earlyFailNode?.details).toMatchObject({
      operation: 'audit.fill',
      error: 'В чек-листе нет пропусков.',
    });
    expect(graph!.edges).toContainEqual({ from: 'copilotDispatcher', to: 'copilotOperationStage:0' });
  });
});
