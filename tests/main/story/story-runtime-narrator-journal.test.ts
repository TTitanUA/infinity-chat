// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ChatContextAssemblyReport } from '@main/chat';
import {
  recordStoryContextAssemblyJournal,
  recordStoryMemoryExtractionPolicyFailureJournal,
} from '@main/story/story-runtime-narrator-journal';

describe('story runtime narrator journal diagnostics', () => {
  it('records Story context assembly reports with canon counts', async () => {
    const journal = { record: vi.fn(async () => null) };
    const report = contextReportFixture();

    await recordStoryContextAssemblyJournal(journal, {
      project: { id: 'project-1' },
      session: { id: 'session-1' },
      providerId: 'provider-1',
      runId: 'run-1',
      modelSelection: modelSelectionFixture(),
      report,
      storyCanonContext: {
        message: { role: 'system', content: 'Story canon context:\nVisible canon.' },
        entityCount: 2,
        eventCount: 3,
        relationCount: 4,
      },
    });

    expect(journal.record).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'info',
        source: 'main',
        area: 'story',
        event: 'story.context_assembled',
        projectId: 'project-1',
        sessionId: 'session-1',
        providerId: 'provider-1',
        runId: 'run-1',
        payload: report,
        details: {
          modelId: 'model-1',
          providerModelId: 'gemma4-story',
          storyCanon: {
            entityCount: 2,
            eventCount: 3,
            relationCount: 4,
            included: true,
          },
          totalInputTokens: 42,
          segmentCount: 1,
          decisionCount: 1,
        },
      }),
    );
  });

  it('records memory extraction failures safely and swallows journal write failures', async () => {
    const journal = { record: vi.fn(async () => null) };

    await recordStoryMemoryExtractionPolicyFailureJournal(journal, {
      input: {
        projectId: 'project-1',
        sessionId: 'session-1',
        runId: 'run-1',
        userMessageId: 'user-1',
        assistantMessageId: 'assistant-1',
        memoryEnabled: true,
      },
      error: new Error('memory worker failed'),
    });

    expect(journal.record).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'warn',
        source: 'job',
        area: 'story',
        event: 'story.memory_extraction_policy.failed',
        projectId: 'project-1',
        sessionId: 'session-1',
        runId: 'run-1',
        error: {
          name: 'Error',
          message: 'memory worker failed',
        },
      }),
    );

    await expect(
      recordStoryMemoryExtractionPolicyFailureJournal(
        { record: vi.fn(async () => Promise.reject(new Error('journal failed'))) },
        {
          input: {
            projectId: 'project-1',
            sessionId: 'session-1',
            runId: 'run-2',
            userMessageId: 'user-2',
            assistantMessageId: 'assistant-2',
            memoryEnabled: false,
          },
          error: 'plain failure',
        },
      ),
    ).resolves.toBeUndefined();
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
