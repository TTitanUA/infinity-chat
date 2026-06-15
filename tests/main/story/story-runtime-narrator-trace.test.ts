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
} from '@main/story/story-runtime-narrator-trace';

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
});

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
