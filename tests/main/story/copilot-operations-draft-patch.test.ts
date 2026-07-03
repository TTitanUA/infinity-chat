// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import type { ProjectRow } from '@main/db/schema';
import type { Repositories } from '@main/db/repositories';
import { runDraftPatchOperation } from '@main/story/copilot-operations/draft-patch';
import { CopilotOperationError } from '@main/story/copilot-operations/types';
import type { CopilotOperationContext } from '@main/story/copilot-operations/types';
import type { CopilotProjectSnapshot } from '@main/story/copilot-project-snapshot';
import type { StoryStageCall } from '@main/story/story-stage-model-selection';

function adapterReturning(...contents: string[]): ProviderAdapter {
  const queue = [...contents];
  const completeChat = vi.fn(
    async (): Promise<ProviderChatCompletionResult> => ({
      content: queue.shift() ?? '',
      finishReason: 'stop',
    }),
  );

  return { kind: 'mock', listModels: vi.fn(), completeChat, streamChat: vi.fn() } as never;
}

function stageCall(adapter: ProviderAdapter): StoryStageCall {
  return { adapter, providerId: 'provider-1', model: 'model-1', settings: {} };
}

function snapshot(overrides: Partial<CopilotProjectSnapshot> = {}): CopilotProjectSnapshot {
  return {
    storySettingsBlock: 'Жанры: драма. Тон: меланхоличный.',
    entityDirectory: [],
    entityDirectoryTruncated: false,
    checklist: [],
    threadDigest: [],
    ...overrides,
  };
}

function projectRowWithDraft(draftMarkdown: string): ProjectRow {
  return {
    id: 'project-1',
    settings_json: {
      story: {
        setupPhase: 'drafting',
        templateId: 'slice-of-life',
        draftMarkdown,
      },
    },
  } as unknown as ProjectRow;
}

function createContext(input: {
  readonly adapter: ProviderAdapter;
  readonly draftMarkdown?: string;
  readonly instruction?: string;
}): CopilotOperationContext {
  return {
    call: stageCall(input.adapter),
    repositories: {} as Repositories,
    project: projectRowWithDraft(input.draftMarkdown ?? '# Тихий город\n\nАнна слышит шаги.'),
    snapshot: snapshot(),
    recall: async () => ({ canonContext: null, memories: [] }),
    instruction: input.instruction ?? 'Усиль напряжение в первой сцене.',
  };
}

describe('runDraftPatchOperation', () => {
  it('returns a draft.patch proposal from a raw markdown response (happy path)', async () => {
    const adapter = adapterReturning('# Тихий город\n\nАнна слышит тяжёлые шаги на лестнице и замирает.');

    const result = await runDraftPatchOperation(createContext({ adapter }));

    expect(result.kind).toBe('draft.patch');
    expect(result.payload).toMatchObject({
      revisedMarkdown: '# Тихий город\n\nАнна слышит тяжёлые шаги на лестнице и замирает.',
    });
    expect(result.summaryText).toContain('Предлагаю новую редакцию черновика');
  });

  it('strips surrounding markdown code fences from the raw response', async () => {
    const adapter = adapterReturning('```markdown\n# Тихий город\n\nАнна ждёт.\n```');

    const result = await runDraftPatchOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ revisedMarkdown: '# Тихий город\n\nАнна ждёт.' });
  });

  it('strips plain ``` fences without a language tag', async () => {
    const adapter = adapterReturning('```\nТекст черновика без языка в ограждении.\n```');

    const result = await runDraftPatchOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({
      revisedMarkdown: 'Текст черновика без языка в ограждении.',
    });
  });

  it('throws CopilotOperationError after repeated empty responses', async () => {
    const adapter = adapterReturning('', '   ', '```\n```');

    await expect(runDraftPatchOperation(createContext({ adapter }))).rejects.toBeInstanceOf(
      CopilotOperationError,
    );
  });

  it('retries on an empty response and succeeds on a later attempt', async () => {
    const adapter = adapterReturning('', 'Черновик написан со второй попытки.');

    const result = await runDraftPatchOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ revisedMarkdown: 'Черновик написан со второй попытки.' });
  });

  it('works with an empty draft and a write-from-scratch instruction', async () => {
    const adapter = adapterReturning('# Новый город\n\nИстория начинается с пустого места.');

    const result = await runDraftPatchOperation(
      createContext({
        adapter,
        draftMarkdown: '',
        instruction: 'Напиши завязку с нуля: маленький город у моря.',
      }),
    );

    expect(result.payload).toMatchObject({
      revisedMarkdown: '# Новый город\n\nИстория начинается с пустого места.',
    });
  });

  it('includes a truncated instruction in the summary payload', async () => {
    const adapter = adapterReturning('Обновлённый текст черновика.');
    const longInstruction = 'Правка '.repeat(60);

    const result = await runDraftPatchOperation(
      createContext({ adapter, instruction: longInstruction }),
    );

    expect(result.payload).toMatchObject({
      summary: expect.stringContaining('Правка черновика:'),
    });
    expect((result.payload as { summary: string }).summary.length).toBeLessThanOrEqual(
      'Правка черновика: '.length + 200 + 1,
    );
  });
});
