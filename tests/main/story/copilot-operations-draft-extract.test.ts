// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import type { ProjectRow } from '@main/db/schema';
import type { Repositories } from '@main/db/repositories';
import { runDraftExtractOperation } from '@main/story/copilot-operations/draft-extract';
import { CopilotOperationError } from '@main/story/copilot-operations/types';
import type { CopilotOperationContext, CopilotOperationResult } from '@main/story/copilot-operations/types';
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
    storySettingsBlock: 'Параметры не заданы.',
    entityDirectory: [
      { id: 'entity-anna', refSlug: 'anna', label: 'Анна', kindId: 'character', importance: 5, summary: '' },
    ],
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
  readonly snapshot?: CopilotProjectSnapshot;
  readonly profileFieldKeysByKind?: Readonly<Record<string, readonly string[]>>;
}): CopilotOperationContext {
  // Операция читает у полей профиля только .key (подсказка ключей в промпте + алиас-перекладка) —
  // мок отдаёт строки-ключи per-вид без остальной формы StoryEntityProfileFieldRow.
  const fieldKeysByKind = input.profileFieldKeysByKind ?? {};
  const repositories = {
    storyProfileFields: {
      listFields: vi.fn(async ({ kindId }: { kindId: string }) =>
        (fieldKeysByKind[kindId] ?? []).map((key) => ({ key })),
      ),
    },
  } as unknown as Repositories;

  return {
    call: stageCall(input.adapter),
    repositories,
    project: projectRowWithDraft(
      input.draftMarkdown ?? '# Тихий город\n\nМакс и Ольга встречаются на площади у фонтана.',
    ),
    snapshot: input.snapshot ?? snapshot(),
    recall: async () => ({ canonContext: null, memories: [] }),
    instruction: 'Извлеки новых персонажей из черновика.',
  };
}

function asMulti(result: CopilotOperationResult): {
  readonly kind: CopilotOperationResult['kind'];
  readonly names: readonly string[];
} {
  const mainName = (result.payload as { name?: string }).name;
  const extraNames = (result.extraProposals ?? []).map(
    (extra) => (extra.payload as { name?: string }).name,
  );

  return { kind: result.kind, names: [mainName, ...extraNames].filter((name): name is string => name !== undefined) };
}

describe('runDraftExtractOperation', () => {
  it('throws CopilotOperationError on an empty draft', async () => {
    const adapter = adapterReturning();

    await expect(
      runDraftExtractOperation(createContext({ adapter, draftMarkdown: '' })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
  });

  it('extracts a single new entity with no directory (relations stage skipped)', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        entities: [
          { kindId: 'character', name: 'Макс', summary: 'Новый в городе.', attributes: { role: 'приезжий' } },
        ],
      }),
    );

    const result = await runDraftExtractOperation(
      createContext({ adapter, snapshot: snapshot({ entityDirectory: [] }) }),
    );

    expect(result.kind).toBe('entity.create');
    expect(result.payload).toMatchObject({ kindId: 'character', name: 'Макс' });
    expect(result.extraProposals).toBeUndefined();
    expect(result.summaryText).toContain('Макс');
    // Только 1 вызов адаптера — стадия связей пропускается, когда директория проекта пуста.
    expect((adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
  });

  it('produces a multi-proposal result: first entity is main, rest are extraProposals', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        entities: [
          { kindId: 'character', name: 'Макс', attributes: {} },
          { kindId: 'location', name: 'Площадь', attributes: {} },
        ],
      }),
      JSON.stringify({ relations: [] }),
    );

    const result = await runDraftExtractOperation(createContext({ adapter }));

    expect(result.kind).toBe('entity.create');
    expect(result.payload).toMatchObject({ name: 'Макс' });
    expect(result.extraProposals).toHaveLength(1);
    expect(result.extraProposals?.[0]).toMatchObject({
      kind: 'entity.create',
      payload: { name: 'Площадь' },
    });
    expect(result.summaryText).toContain('2 сущностей');
    expect(result.summaryText).toContain('Макс');
    expect(result.summaryText).toContain('Площадь');
  });

  it('dedupes an extracted entity that already resolves against the project directory', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        entities: [
          // "Анна" уже есть в директории (entity-anna) — должна быть отброшена дедупом.
          { kindId: 'character', name: 'Анна', attributes: {} },
          { kindId: 'character', name: 'Макс', attributes: {} },
        ],
      }),
      JSON.stringify({ relations: [] }),
    );

    const result = await runDraftExtractOperation(createContext({ adapter }));
    const { names } = asMulti(result);

    expect(names).toEqual(['Макс']);
    expect(result.extraProposals).toBeUndefined();
  });

  it('throws CopilotOperationError when every candidate entity is deduped away', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ entities: [{ kindId: 'character', name: 'Анна', attributes: {} }] }),
    );

    await expect(runDraftExtractOperation(createContext({ adapter }))).rejects.toBeInstanceOf(
      CopilotOperationError,
    );
  });

  it('drops a relation pointing at a non-existent target entity', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ entities: [{ kindId: 'character', name: 'Макс', attributes: {} }] }),
      JSON.stringify({
        relations: [
          { sourceName: 'Макс', targetEntityId: 'кто-то несуществующий', relationType: 'знает' },
          { sourceName: 'Макс', targetEntityId: 'entity-anna', relationType: 'знает' },
        ],
      }),
    );

    const result = await runDraftExtractOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({
      relations: [{ targetEntityId: 'entity-anna', relationType: 'знает' }],
    });
  });

  it('drops a relation whose target is another newly extracted entity (new-to-new unsupported)', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        entities: [
          { kindId: 'character', name: 'Макс', attributes: {} },
          { kindId: 'location', name: 'Площадь', attributes: {} },
        ],
      }),
      JSON.stringify({
        relations: [
          // targetEntityId — имя новой сущности, а не id из директории; резолвится в null.
          { sourceName: 'Макс', targetEntityId: 'Площадь', relationType: 'находится в' },
        ],
      }),
    );

    const result = await runDraftExtractOperation(createContext({ adapter }));

    expect(result.payload).not.toHaveProperty('relations');
  });

  // Live-гейт Ф7a: локалка разделяет пары объекта точкой с запятой («"age":"старик";"occupation":…»)
  // — препроцессор fixCopilotJsonSemicolons чинит это ДО парсинга, без сжигания retry-попытки.
  it('repairs semicolon-separated JSON pairs from the first attempt (no retry burned)', async () => {
    const adapter = adapterReturning(
      '{"entities":[{"kindId":"character","name":"Ансельм","attributes":{"age":"старик";"occupation":"смотритель маяка"}}]}',
    );

    const result = await runDraftExtractOperation(
      createContext({ adapter, snapshot: snapshot({ entityDirectory: [] }) }),
    );

    expect(result.payload).toMatchObject({
      name: 'Ансельм',
      attributes: { age: 'старик', occupation: 'смотритель маяка' },
    });
    expect((adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
  });

  // Не-JSON ответ НЕ должен маскироваться санитайзером в «валидное пусто» (ложное «сущностей не
  // нашлось») — стадия обязана ретраить и после всех попыток упасть ошибкой парсинга.
  it('retries on unparseable output instead of degrading into an empty entities list', async () => {
    const adapter = adapterReturning('вообще не JSON', 'снова мусор', 'и опять');

    await expect(
      runDraftExtractOperation(createContext({ adapter, snapshot: snapshot({ entityDirectory: [] }) })),
    ).rejects.toThrow(/валидный JSON/u);
    expect((adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls.length).toBe(3);
  });

  // Политика извлечённых атрибутов (2026-07-05): вольные LLM-ключи перекладываются алиасами в
  // активные поля своего вида, и ВСЁ извлечённое помечается private в payload.attributeVisibility.
  it('remaps alias keys into active profile fields and marks every attribute private', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        entities: [
          {
            kindId: 'character',
            name: 'Ивга',
            attributes: { goal: 'вернуть лавку', role: 'травница', abilities: 'знает яды' },
          },
        ],
      }),
    );

    const result = await runDraftExtractOperation(
      createContext({
        adapter,
        snapshot: snapshot({ entityDirectory: [] }),
        profileFieldKeysByKind: { character: ['name', 'role', 'goals'] },
      }),
    );

    expect(result.payload).toMatchObject({
      name: 'Ивга',
      // goal→goals (алиас в существующее поле), role — точное совпадение, abilities — поля нет,
      // остаётся приватной сиротой с исходным ключом.
      attributes: { goals: 'вернуть лавку', role: 'травница', abilities: 'знает яды' },
      attributeVisibility: { goals: 'private', role: 'private', abilities: 'private' },
    });
  });

  // Поле label хранится в entity.label, а не в attributes.label — присланный моделью ключ label
  // поднимается в верхнеуровневый лейбл сущности, иначе он повис бы невидимым мёртвым грузом.
  it('lifts attributes.label into the entity label', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        entities: [
          {
            kindId: 'character',
            name: 'Тихон Верба',
            attributes: { label: 'сторож', role: 'ночной сторож' },
          },
        ],
      }),
    );

    const result = await runDraftExtractOperation(
      createContext({
        adapter,
        snapshot: snapshot({ entityDirectory: [] }),
        profileFieldKeysByKind: { character: ['name', 'label', 'role'] },
      }),
    );

    expect(result.payload).toMatchObject({
      name: 'Тихон Верба',
      label: 'сторож',
      attributes: { role: 'ночной сторож' },
      attributeVisibility: { role: 'private' },
    });
    expect((result.payload as { attributes: Record<string, string> }).attributes).not.toHaveProperty(
      'label',
    );
  });

  it('sends the active field keys hint to the entities stage and omits visibility for empty attributes', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ entities: [{ kindId: 'character', name: 'Макс', attributes: {} }] }),
    );

    const result = await runDraftExtractOperation(
      createContext({
        adapter,
        snapshot: snapshot({ entityDirectory: [] }),
        profileFieldKeysByKind: { character: ['name', 'goals'], item: ['type'] },
      }),
    );

    const completeChat = adapter.completeChat as ReturnType<typeof vi.fn>;
    const systemPrompt = (
      completeChat.mock.calls[0]?.[0] as {
        messages: readonly { role: string; content: string }[];
      }
    ).messages[0]?.content;

    expect(systemPrompt).toContain('character: name, goals');
    expect(systemPrompt).toContain('item: type');
    // Пустые attributes → карта видимости не кладётся вовсе (нечего помечать).
    expect(result.payload).not.toHaveProperty('attributeVisibility');
  });

  // Полный провал стадии связей — НЕ повод терять извлечённые сущности: операция деградирует в
  // «без связей».
  it('degrades to no relations when the relations stage fails entirely', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ entities: [{ kindId: 'character', name: 'Макс', attributes: {} }] }),
      'мусор',
      'мусор',
      'мусор',
    );

    const result = await runDraftExtractOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ name: 'Макс' });
    expect(result.payload).not.toHaveProperty('relations');
    // 1 вызов стадии сущностей + 3 попытки стадии связей.
    expect((adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls.length).toBe(4);
  });
});
