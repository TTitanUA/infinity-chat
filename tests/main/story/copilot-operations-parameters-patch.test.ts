// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import type { ProjectRow } from '@main/db/schema';
import type { Repositories } from '@main/db/repositories';
import { runParametersPatchOperation } from '@main/story/copilot-operations/parameters-patch';
import { CopilotOperationError } from '@main/story/copilot-operations/types';
import type { CopilotOperationContext } from '@main/story/copilot-operations/types';
import type { CopilotProjectSnapshot } from '@main/story/copilot-project-snapshot';
import type { StoryStageCall } from '@main/story/story-stage-model-selection';

function adapterReturning(...contents: string[]): ProviderAdapter {
  const queue = [...contents];
  const completeChat = vi.fn(
    async (): Promise<ProviderChatCompletionResult> => ({
      content: queue.shift() ?? '{}',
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
    storySettingsBlock: 'Жанры: Слайс-оф-лайф. Тон: Тёплый, Уютный.',
    entityDirectory: [],
    entityDirectoryTruncated: false,
    checklist: [],
    threadDigest: [],
    ...overrides,
  };
}

function projectRow(input: {
  readonly draftMarkdown?: string;
  readonly parameters?: Record<string, unknown>;
}): ProjectRow {
  return {
    id: 'project-1',
    settings_json: {
      story: {
        setupPhase: 'drafting',
        templateId: 'slice-of-life',
        draftMarkdown: input.draftMarkdown ?? 'Тихий приморский город. Анна ищет пропавшее письмо.',
        ...(input.parameters === undefined ? {} : { parameters: input.parameters }),
      },
    },
  } as unknown as ProjectRow;
}

function createContext(input: {
  readonly adapter: ProviderAdapter;
  readonly draftMarkdown?: string;
  readonly instruction?: string;
  readonly parameters?: Record<string, unknown>;
}): CopilotOperationContext {
  return {
    call: stageCall(input.adapter),
    repositories: {} as Repositories,
    project: projectRow({ draftMarkdown: input.draftMarkdown, parameters: input.parameters }),
    snapshot: snapshot(),
    recall: async () => ({ canonContext: null, memories: [] }),
    instruction: input.instruction ?? 'Сделай историю тревожнее и ускорь темп.',
  };
}

describe('runParametersPatchOperation', () => {
  it('returns a parameters.patch proposal for a two-field patch (happy path)', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ pace: 'Быстрый', toneTags: ['Тревожный'] }),
    );

    const result = await runParametersPatchOperation(createContext({ adapter }));

    expect(result.kind).toBe('parameters.patch');
    expect(result.payload).toMatchObject({
      patch: { pace: 'Быстрый', toneTags: ['Тревожный'] },
    });
    expect((result.payload as { summary: string }).summary).toContain('Настройка параметров:');
    expect(result.summaryText).toContain('Предлагаю изменить параметры:');
    expect(result.summaryText).toContain('pace');
    expect(result.summaryText).toContain('toneTags');
  });

  it('drops a single field with an invalid enum value but keeps the rest of the patch', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ pace: 'Сверхбыстрый', rating: 'mature' }),
    );

    const result = await runParametersPatchOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ patch: { rating: 'mature' } });
    expect((result.payload as { patch: Record<string, unknown> }).patch.pace).toBeUndefined();
  });

  it('throws CopilotOperationError when the model proposes an empty patch', async () => {
    const adapter = adapterReturning(JSON.stringify({}));

    await expect(runParametersPatchOperation(createContext({ adapter }))).rejects.toBeInstanceOf(
      CopilotOperationError,
    );
  });

  it('throws CopilotOperationError when every field is invalid (patch reduces to empty)', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ pace: 'Сверхбыстрый', rating: 'адское пламя' }),
    );

    await expect(runParametersPatchOperation(createContext({ adapter }))).rejects.toBeInstanceOf(
      CopilotOperationError,
    );
  });

  // Live-гейт Ф7a: точка с запятой между парами объекта чинится препроцессором до парсинга.
  it('repairs semicolon-separated JSON pairs from the first attempt', async () => {
    const adapter = adapterReturning('{"pace":"Быстрый";"rating":"mature"}');

    const result = await runParametersPatchOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ patch: { pace: 'Быстрый', rating: 'mature' } });
    expect((adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
  });

  // Мусор НЕ маскируется в «валидное пусто» — стадия ретраит и падает ошибкой парсинга (не путать
  // с валидным {} от модели, который приводит к отдельной доменной ошибке «нет изменений»).
  it('retries on unparsable non-JSON responses and fails after exhausting attempts', async () => {
    const adapter = adapterReturning('это не json', 'снова не json', 'опять мимо');

    await expect(runParametersPatchOperation(createContext({ adapter }))).rejects.toBeInstanceOf(
      CopilotOperationError,
    );
    expect((adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls.length).toBe(3);
  });

  it('merges a partial genreDynamics patch instead of replacing the whole block', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ genreDynamics: { narratorRule: 'Не нагнетать хоррор без триггера.' } }),
    );

    const result = await runParametersPatchOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({
      patch: { genreDynamics: { narratorRule: 'Не нагнетать хоррор без триггера.' } },
    });
  });

  it('includes a truncated instruction in the summary payload', async () => {
    const adapter = adapterReturning(JSON.stringify({ pace: 'Медленный' }));
    const longInstruction = 'Замедли темп '.repeat(30);

    const result = await runParametersPatchOperation(
      createContext({ adapter, instruction: longInstruction }),
    );

    expect(result.payload).toMatchObject({
      summary: expect.stringContaining('Настройка параметров:'),
    });
    expect((result.payload as { summary: string }).summary.length).toBeLessThanOrEqual(
      'Настройка параметров: '.length + 200 + 1,
    );
  });
});
