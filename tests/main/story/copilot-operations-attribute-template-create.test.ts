// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import type { ProjectRow } from '@main/db/schema';
import type { Repositories } from '@main/db/repositories';
import { runAttributeTemplateCreateOperation } from '@main/story/copilot-operations/attribute-template-create';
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

function createRepositories(
  input: {
    readonly existingTemplates?: readonly { readonly key: string; readonly label: string; readonly field_type: string; readonly value_format: string; readonly is_nsfw: boolean }[];
    readonly libraryGroups?: readonly { readonly key: string; readonly label: string }[];
  } = {},
): Repositories {
  return {
    storyAttributeLibrary: { listTemplates: vi.fn(async () => input.existingTemplates ?? []) },
    storyAttributeLibraryGroups: { listGroups: vi.fn(async () => input.libraryGroups ?? []) },
  } as unknown as Repositories;
}

function createContext(input: {
  readonly adapter: ProviderAdapter;
  readonly repositories?: Repositories;
  readonly instruction?: string;
}): CopilotOperationContext {
  return {
    call: stageCall(input.adapter),
    repositories: input.repositories ?? createRepositories(),
    project: { id: 'project-1' } as ProjectRow,
    snapshot: snapshot(),
    recall: async () => ({ canonContext: null, memories: [] }),
    instruction: input.instruction ?? 'Предложи шаблон атрибута «боевой стиль».',
  };
}

describe('runAttributeTemplateCreateOperation', () => {
  it('produces a valid attribute-template.create proposal (happy path)', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        kindId: 'character',
        key: 'combat_style',
        label: 'Боевой стиль',
        fieldType: 'select',
        valueFormat: 'enum_one',
        settings: { options: ['Фехтование', 'Магия'] },
      }),
    );

    const result = await runAttributeTemplateCreateOperation(createContext({ adapter }));

    expect(result.kind).toBe('attribute-template.create');
    expect(result.payload).toMatchObject({
      template: {
        kindId: 'character',
        key: 'combat_style',
        label: 'Боевой стиль',
        fieldType: 'select',
        valueFormat: 'enum_one',
        settings: { options: ['Фехтование', 'Магия'] },
      },
    });
    expect(result.summaryText).toContain('Боевой стиль');
    expect(result.summaryText).toContain('combat_style');
  });

  it('does not call recall (metatask, no scene/canon context needed)', async () => {
    const adapter = adapterReturning(JSON.stringify({ key: 'combat_style', label: 'Боевой стиль' }));
    const recall = vi.fn(async () => ({ canonContext: null, memories: [] }));
    const ctx = { ...createContext({ adapter }), recall };

    await runAttributeTemplateCreateOperation(ctx);

    expect(recall).not.toHaveBeenCalled();
  });

  it('includes existing template keys in the prompt so the model can avoid them', async () => {
    const adapter = adapterReturning(JSON.stringify({ key: 'new_template', label: 'Новый шаблон' }));
    const repositories = createRepositories({
      existingTemplates: [
        { key: 'combat_style', label: 'Боевой стиль', field_type: 'select', value_format: 'enum_one', is_nsfw: false },
      ],
    });

    await runAttributeTemplateCreateOperation(createContext({ adapter, repositories }));

    const [callInput] = (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls[0] as [
      { messages: readonly { content: string }[] },
    ];
    expect(callInput.messages[0]?.content).toContain('combat_style');
  });

  it('mentions the library category catalog in the prompt when it is non-empty', async () => {
    const adapter = adapterReturning(JSON.stringify({ key: 'gear', label: 'Снаряжение' }));
    const repositories = createRepositories({
      libraryGroups: [{ key: 'appearance', label: 'Облик' }],
    });

    await runAttributeTemplateCreateOperation(createContext({ adapter, repositories }));

    const [callInput] = (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls[0] as [
      { messages: readonly { content: string }[] },
    ];
    expect(callInput.messages[0]?.content).toContain('appearance — Облик');
    expect(callInput.messages[0]?.content).toContain('settings.group');
  });

  it('omits the category block from the prompt when the catalog is empty', async () => {
    const adapter = adapterReturning(JSON.stringify({ key: 'gear', label: 'Снаряжение' }));

    await runAttributeTemplateCreateOperation(createContext({ adapter }));

    const [callInput] = (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls[0] as [
      { messages: readonly { content: string }[] },
    ];
    expect(callInput.messages[0]?.content).not.toContain('settings.group');
  });

  it('keeps a valid category key and drops a hallucinated one', async () => {
    const repositories = createRepositories({
      libraryGroups: [{ key: 'appearance', label: 'Облик' }],
    });

    const okAdapter = adapterReturning(
      JSON.stringify({ key: 'gear', label: 'Снаряжение', settings: { group: 'appearance' } }),
    );
    const okResult = await runAttributeTemplateCreateOperation(
      createContext({ adapter: okAdapter, repositories }),
    );
    expect((okResult.payload as { template: { settings: Record<string, unknown> } }).template.settings.group).toBe('appearance');

    const badAdapter = adapterReturning(
      JSON.stringify({
        key: 'gear2',
        label: 'Снаряжение 2',
        settings: { separator: '; ', group: 'not_a_real_category' },
      }),
    );
    const badResult = await runAttributeTemplateCreateOperation(
      createContext({ adapter: badAdapter, repositories: createRepositories({
        libraryGroups: [{ key: 'appearance', label: 'Облик' }],
      }) }),
    );
    // separator '.trim()'-ится draft-схемой — здесь важно только то, что group вычищен.
    expect((badResult.payload as { template: { settings: Record<string, unknown> } }).template.settings).toEqual({ separator: ';' });
  });

  // Та же болезнь локалки, что у profile-field-create (live-трасса): категория на верхнем уровне
  // черновика вместо settings.group — санитайзер перекладывает.
  it('lifts a top-level group into settings.group (local-model misplacement)', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ key: 'gear', label: 'Снаряжение', group: 'appearance' }),
    );
    const repositories = createRepositories({
      libraryGroups: [{ key: 'appearance', label: 'Облик' }],
    });

    const result = await runAttributeTemplateCreateOperation(
      createContext({ adapter, repositories }),
    );

    expect((result.payload as { template: { settings: Record<string, unknown> } }).template.settings.group).toBe('appearance');
  });

  // Библиотека — character-only: kindId в финальном payload всегда 'character', что бы модель ни
  // вернула (живой прогон: модель выбрала kindId:"species" → шаблон осел в невидимом бакете).
  // Валидность категории при этом зависит ТОЛЬКО от того, известен ли её ключ справочнику — не от
  // kindId черновика (справочник и так character-only, а kindId теперь всегда character).
  it('forces kindId to character regardless of what the model returned', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        kindId: 'species',
        key: 'ambience',
        label: 'Атмосфера',
      }),
    );

    const result = await runAttributeTemplateCreateOperation(createContext({ adapter }));

    expect((result.payload as { template: { kindId: string } }).template.kindId).toBe('character');
  });

  it('keeps a valid category even when the model tagged the draft with a non-character kindId', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        kindId: 'location',
        key: 'ambience',
        label: 'Атмосфера',
        settings: { group: 'appearance' },
      }),
    );
    const repositories = createRepositories({
      libraryGroups: [{ key: 'appearance', label: 'Облик' }],
    });

    const result = await runAttributeTemplateCreateOperation(
      createContext({ adapter, repositories }),
    );

    expect((result.payload as { template: { kindId: string; settings: Record<string, unknown> } }).template.kindId).toBe(
      'character',
    );
    expect((result.payload as { template: { settings: Record<string, unknown> } }).template.settings.group).toBe(
      'appearance',
    );
  });

  it('drops an invalid enum fieldType but keeps the rest of the draft', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ key: 'combat_style', label: 'Боевой стиль', fieldType: 'not-a-type' }),
    );

    const result = await runAttributeTemplateCreateOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({
      template: { key: 'combat_style', label: 'Боевой стиль' },
    });
  });

  // Live-гейт Ф7a: точка с запятой между парами объекта чинится препроцессором до парсинга.
  it('repairs semicolon-separated JSON pairs from the first attempt', async () => {
    const adapter = adapterReturning('{"key":"combat_style";"label":"Боевой стиль"}');

    const result = await runAttributeTemplateCreateOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({
      template: { key: 'combat_style', label: 'Боевой стиль' },
    });
    expect((adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
  });

  // Мусор НЕ маскируется в «валидное пусто» — стадия ретраит и падает ошибкой парсинга.
  it('retries on unparsable non-JSON responses and fails after exhausting attempts', async () => {
    const adapter = adapterReturning('это не json', 'снова не json', 'опять мимо');

    await expect(
      runAttributeTemplateCreateOperation(createContext({ adapter })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
    expect((adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls.length).toBe(3);
  });

  it('fails after exhausting attempts when the model omits the required label', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ key: 'combat_style' }),
      JSON.stringify({ key: 'combat_style' }),
      JSON.stringify({ key: 'combat_style' }),
    );

    await expect(
      runAttributeTemplateCreateOperation(createContext({ adapter })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
  });
});
