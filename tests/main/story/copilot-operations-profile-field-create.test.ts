// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import type { ProjectRow } from '@main/db/schema';
import type { Repositories } from '@main/db/repositories';
import { runProfileFieldCreateOperation } from '@main/story/copilot-operations/profile-field-create';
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

function snapshot(): CopilotProjectSnapshot {
  return {
    storySettingsBlock: 'Параметры не заданы.',
    entityDirectory: [],
    entityDirectoryTruncated: false,
    sceneDirectory: [],
    checklist: [],
    threadDigest: [],
  };
}

function createRepositories(input: { readonly existingKeys?: readonly string[] } = {}): Repositories {
  const existingFields = (input.existingKeys ?? []).map((key) => ({ key }));

  return {
    storyProfileFields: { listFields: vi.fn(async () => existingFields) },
  } as unknown as Repositories;
}

function createContext(input: {
  readonly adapter: ProviderAdapter;
  readonly kindId?: CopilotOperationContext['kindId'];
  readonly repositories?: Repositories;
  readonly instruction?: string;
}): CopilotOperationContext {
  return {
    call: stageCall(input.adapter),
    repositories: input.repositories ?? createRepositories(),
    project: { id: 'project-1' } as ProjectRow,
    snapshot: snapshot(),
    recall: async () => ({ canonContext: null, memories: [] }),
    instruction: input.instruction ?? 'Предложи поле «боевой стиль» для персонажей.',
    ...(input.kindId === undefined ? {} : { kindId: input.kindId }),
  };
}

describe('runProfileFieldCreateOperation', () => {
  it('produces a valid profile-field.create proposal (happy path)', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        key: 'combat_style',
        label: 'Боевой стиль',
        fieldType: 'select',
        valueFormat: 'enum_one',
        settings: { options: ['Фехтование', 'Магия'] },
      }),
    );

    const result = await runProfileFieldCreateOperation(createContext({ adapter, kindId: 'character' }));

    expect(result.kind).toBe('profile-field.create');
    expect(result.payload).toMatchObject({
      kindId: 'character',
      key: 'combat_style',
      label: 'Боевой стиль',
      fieldType: 'select',
      valueFormat: 'enum_one',
      settings: { options: ['Фехтование', 'Магия'] },
    });
    expect(result.summaryText).toContain('Боевой стиль');
    expect(result.summaryText).toContain('combat_style');
    expect(result.summaryText).toContain('character');
  });

  it('defaults kindId to character when the dispatcher did not provide one', async () => {
    const adapter = adapterReturning(JSON.stringify({ key: 'combat_style', label: 'Боевой стиль' }));

    const result = await runProfileFieldCreateOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ kindId: 'character' });
  });

  it('does not call recall (metatask, no scene/canon context needed)', async () => {
    const adapter = adapterReturning(JSON.stringify({ key: 'combat_style', label: 'Боевой стиль' }));
    const recall = vi.fn(async () => ({ canonContext: null, memories: [] }));
    const ctx = { ...createContext({ adapter }), recall };

    await runProfileFieldCreateOperation(ctx);

    expect(recall).not.toHaveBeenCalled();
  });

  it('includes occupied keys in the prompt so the model can avoid them', async () => {
    const adapter = adapterReturning(JSON.stringify({ key: 'new_field', label: 'Новое поле' }));
    const repositories = createRepositories({ existingKeys: ['combat_style', 'voice'] });

    await runProfileFieldCreateOperation(createContext({ adapter, repositories }));

    const [callInput] = (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls[0] as [
      { messages: readonly { content: string }[] },
    ];
    expect(callInput.messages[0]?.content).toContain('combat_style');
    expect(callInput.messages[0]?.content).toContain('voice');
  });

  it('rejects an invalid key (uppercase/non-snake_case) via schema — retries and fails', async () => {
    const adapter = adapterReturning(
      'мусор без ключа', // первая попытка — совсем не JSON
      'снова мусор',
      'опять мимо',
    );

    await expect(runProfileFieldCreateOperation(createContext({ adapter }))).rejects.toBeInstanceOf(
      CopilotOperationError,
    );
    expect((adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls.length).toBe(3);
  });

  it('drops an invalid enum fieldType but keeps the rest of the draft', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ key: 'combat_style', label: 'Боевой стиль', fieldType: 'not-a-type' }),
    );

    const result = await runProfileFieldCreateOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ key: 'combat_style', label: 'Боевой стиль' });
  });

  // Live-гейт Ф7a: точка с запятой между парами объекта чинится препроцессором до парсинга.
  it('repairs semicolon-separated JSON pairs from the first attempt', async () => {
    const adapter = adapterReturning('{"key":"combat_style";"label":"Боевой стиль"}');

    const result = await runProfileFieldCreateOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ key: 'combat_style', label: 'Боевой стиль' });
    expect((adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
  });

  // Мусор НЕ маскируется в «валидное пусто» — стадия ретраит и падает ошибкой парсинга.
  it('retries on unparsable non-JSON responses and fails after exhausting attempts', async () => {
    const adapter = adapterReturning('это не json', 'снова не json', 'опять мимо');

    await expect(runProfileFieldCreateOperation(createContext({ adapter }))).rejects.toBeInstanceOf(
      CopilotOperationError,
    );
    expect((adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls.length).toBe(3);
  });

  it('fails after exhausting attempts when the model omits the required label', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ key: 'combat_style' }),
      JSON.stringify({ key: 'combat_style' }),
      JSON.stringify({ key: 'combat_style' }),
    );

    await expect(runProfileFieldCreateOperation(createContext({ adapter }))).rejects.toBeInstanceOf(
      CopilotOperationError,
    );
  });
});
