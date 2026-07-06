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
  readonly instruction?: string;
  readonly userMessage?: string;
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
    // Нейтральная инструкция без названия вида → извлекаются все виды (см. resolveDraftExtractKinds).
    // Тесты фильтра по видам передают свою instruction явно.
    instruction: input.instruction ?? 'Извлеки новых сущностей из черновика.',
    // Виды резолвятся по userMessage (сообщение автора); по умолчанию = instruction, чтобы прежние
    // тесты фильтра работали без изменений. Тест приоритета передаёт userMessage отдельно.
    userMessage: input.userMessage ?? input.instruction ?? 'Извлеки новых сущностей из черновика.',
  };
}

// Две крупные секции (~15.6k символов каждая) → чанкер (24k) режет черновик ровно на 2 куска.
function twoChunkDraft(): string {
  const filler = 'слово '.repeat(2600);

  return [`## Первая часть\n${filler}`, `## Вторая часть\n${filler}`].join('\n\n');
}

function callCount(adapter: ProviderAdapter): number {
  return (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls.length;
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

  // Инцидент «попросил персонажей — потащил всё»: инструкция с названием вида сужает извлечение,
  // прочие виды отбрасываются детерминированным пост-фильтром (на промпт локалка не полагается).
  it('restricts extraction to the requested kind and drops other kinds', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        entities: [
          { kindId: 'character', name: 'Макс', attributes: {} },
          { kindId: 'location', name: 'Площадь', attributes: {} },
          { kindId: 'faction', name: 'Гильдия', attributes: {} },
        ],
      }),
    );

    const result = await runDraftExtractOperation(
      createContext({
        adapter,
        instruction: 'Извлеки всех персонажей из черновика.',
        snapshot: snapshot({ entityDirectory: [] }),
      }),
    );

    expect(asMulti(result).names).toEqual(['Макс']);
    expect(result.extraProposals).toBeUndefined();
    // Промпт стадии сущностей ограничен запрошенным видом.
    const systemPrompt = (
      (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as {
        messages: readonly { role: string; content: string }[];
      }
    ).messages[0]?.content;
    expect(systemPrompt).toContain('ТОЛЬКО сущности этих видов: character (персонаж)');
    expect(systemPrompt).not.toContain('location');
  });

  it('extracts several requested kinds when the instruction names more than one', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        entities: [
          { kindId: 'character', name: 'Макс', attributes: {} },
          { kindId: 'location', name: 'Площадь', attributes: {} },
          { kindId: 'faction', name: 'Гильдия', attributes: {} },
        ],
      }),
    );

    const result = await runDraftExtractOperation(
      createContext({
        adapter,
        instruction: 'Извлеки персонажей и локации из черновика.',
        snapshot: snapshot({ entityDirectory: [] }),
      }),
    );

    // character + location оставлены, faction отброшен.
    expect(asMulti(result).names).toEqual(['Макс', 'Площадь']);
  });

  it('defaults a missing kindId to the sole requested kind, not character', async () => {
    const adapter = adapterReturning(
      // Модель забыла проставить kindId — при запросе локаций считаем это локацией.
      JSON.stringify({ entities: [{ name: 'Портовый док', attributes: {} }] }),
    );

    const result = await runDraftExtractOperation(
      createContext({
        adapter,
        instruction: 'Извлеки локации из черновика.',
        snapshot: snapshot({ entityDirectory: [] }),
      }),
    );

    expect(result.payload).toMatchObject({ kindId: 'location', name: 'Портовый док' });
  });

  // Решение автора 2026-07-05: все 8 видов извлекаемы, но канон/линии/виды/магсистемы — ТОЛЬКО по
  // явному запросу (в набор по умолчанию не входят).
  it('extracts canon (rule) when explicitly requested and drops non-requested kinds', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        entities: [
          { kindId: 'rule', name: 'Природа маны', attributes: {} },
          { kindId: 'character', name: 'Эл', attributes: {} },
        ],
      }),
    );

    const result = await runDraftExtractOperation(
      createContext({
        adapter,
        instruction: 'Извлеки канон из черновика.',
        snapshot: snapshot({ entityDirectory: [] }),
      }),
    );

    expect(asMulti(result).names).toEqual(['Природа маны']);
  });

  it('does NOT extract canon/quest under a generic instruction (default kinds only)', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        entities: [
          { kindId: 'character', name: 'Эл', attributes: {} },
          { kindId: 'rule', name: 'Природа маны', attributes: {} },
          { kindId: 'quest', name: 'Поиск истока', attributes: {} },
        ],
      }),
    );

    // Дефолтная инструкция createContext нейтральна → набор по умолчанию (4 базовых вида).
    const result = await runDraftExtractOperation(
      createContext({ adapter, snapshot: snapshot({ entityDirectory: [] }) }),
    );

    // rule и quest не в наборе по умолчанию — отброшены; character остаётся.
    expect(asMulti(result).names).toEqual(['Эл']);
  });

  // Инцидент 2026-07-05: диспетчер разворачивает «извлеки канон» в инструкцию с локациями/фракциями/
  // магсистемами, поэтому виды берём из СООБЩЕНИЯ АВТОРА, а не из перефраза диспетчера в instruction.
  it('resolves kinds from the author message, not the dispatcher instruction rephrase', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        entities: [
          { kindId: 'rule', name: 'Природа маны', attributes: {} },
          { kindId: 'location', name: 'Люциум', attributes: {} },
          { kindId: 'faction', name: 'Асуры', attributes: {} },
        ],
      }),
    );

    const result = await runDraftExtractOperation(
      createContext({
        adapter,
        userMessage: 'Извлеки канон из черновика.',
        // Диспетчер развернул «канон» в локации/фракции/правила — но виды берём из userMessage.
        instruction:
          'Извлеки локации (location), фракции (faction) и правила/магсистемы (rule/magic-system).',
        snapshot: snapshot({ entityDirectory: [] }),
      }),
    );

    // userMessage «канон» → только rule; location и faction из instruction НЕ подтянуты.
    expect(asMulti(result).names).toEqual(['Природа маны']);
  });

  it('extracts species (a wiki-less kind) when explicitly requested', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ entities: [{ kindId: 'species', name: 'Магические звери', attributes: {} }] }),
    );

    const result = await runDraftExtractOperation(
      createContext({
        adapter,
        instruction: 'Извлеки виды существ из черновика.',
        snapshot: snapshot({ entityDirectory: [] }),
      }),
    );

    expect(result.payload).toMatchObject({ kindId: 'species', name: 'Магические звери' });
  });

  // Свип: большой черновик режется на несколько кусков, стадия сущностей обходит КАЖДЫЙ — сущности
  // из хвоста черновика больше не теряются (раньше всё за 24k молча обрезалось).
  it('sweeps entities across every chunk of a large draft and merges them', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ entities: [{ kindId: 'character', name: 'Алекс', attributes: {} }] }),
      JSON.stringify({ entities: [{ kindId: 'location', name: 'Гавань', attributes: {} }] }),
    );

    const result = await runDraftExtractOperation(
      createContext({
        adapter,
        draftMarkdown: twoChunkDraft(),
        snapshot: snapshot({ entityDirectory: [] }),
      }),
    );
    const { names } = asMulti(result);

    // По одной сущности из каждого куска — обе попали в результат.
    expect(names).toEqual(['Алекс', 'Гавань']);
    // 2 вызова по кускам (стадия сущностей) + 1 вызов стадии консолидации (≥2 сущности); стадия связей
    // пропущена — директория пуста. Мок консолидации отдаёт '{}' → «дублей нет», список не меняется.
    expect(callCount(adapter)).toBe(3);
  });

  // Стадия-консолидатор: детерминированный дедуп по имени НЕ схлопывает вариант одного носителя под
  // разными формами («Элидас»/«Эл»), а финальный LLM-проход по списку — схлопывает под каноничное имя.
  it('consolidates variant-name duplicates of one entity via the final pass', async () => {
    const adapter = adapterReturning(
      // Стадия сущностей: обе формы одного персонажа (имена не совпадают → детерминированный дедуп их
      // не тронет).
      JSON.stringify({
        entities: [
          { kindId: 'character', name: 'Элидас', summary: 'Бывший воин, ныне трактирщик.', attributes: {} },
          { kindId: 'character', name: 'Эл', summary: 'Краткая форма имени Элидаса.', attributes: {} },
        ],
      }),
      // Стадия консолидации: keep=1 (Элидас), drop=[2] (Эл — дубль).
      JSON.stringify({ groups: [{ keep: 1, drop: [2] }] }),
    );

    const result = await runDraftExtractOperation(
      createContext({ adapter, snapshot: snapshot({ entityDirectory: [] }) }),
    );
    const { names } = asMulti(result);

    // Вариант «Эл» схлопнут в каноничного «Элидаса».
    expect(names).toEqual(['Элидас']);
  });

  it('keeps entities intact when the consolidation pass reports no duplicates', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        entities: [
          { kindId: 'character', name: 'Элидас', attributes: {} },
          { kindId: 'character', name: 'Сайра', attributes: {} },
        ],
      }),
      JSON.stringify({ groups: [] }),
    );

    const result = await runDraftExtractOperation(
      createContext({ adapter, snapshot: snapshot({ entityDirectory: [] }) }),
    );
    const { names } = asMulti(result);

    expect(names).toEqual(['Элидас', 'Сайра']);
  });

  it('dedupes across chunks an entity that appears in more than one part', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        entities: [
          { kindId: 'character', name: 'Алекс', attributes: {} },
          { kindId: 'character', name: 'Борис', attributes: {} },
        ],
      }),
      JSON.stringify({
        entities: [
          // «Алекс» повторяется из соседнего куска — второе вхождение отбрасывается дедупом.
          { kindId: 'character', name: 'Алекс', attributes: {} },
          { kindId: 'character', name: 'Вера', attributes: {} },
        ],
      }),
    );

    const result = await runDraftExtractOperation(
      createContext({
        adapter,
        draftMarkdown: twoChunkDraft(),
        snapshot: snapshot({ entityDirectory: [] }),
      }),
    );

    expect(asMulti(result).names).toEqual(['Алекс', 'Борис', 'Вера']);
  });

  it('dedupes across chunks the same name spelled with ё vs е', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ entities: [{ kindId: 'location', name: 'Звёздный Скиталец', attributes: {} }] }),
      // Тот же топоним через «е» из соседнего куска — схлопывается нормализацией ё→е.
      JSON.stringify({ entities: [{ kindId: 'location', name: 'Звездный Скиталец', attributes: {} }] }),
    );

    const result = await runDraftExtractOperation(
      createContext({
        adapter,
        draftMarkdown: twoChunkDraft(),
        snapshot: snapshot({ entityDirectory: [] }),
      }),
    );

    expect(asMulti(result).names).toEqual(['Звёздный Скиталец']);
    expect(result.extraProposals).toBeUndefined();
  });

  it('feeds names found in earlier chunks into the next chunk prompt (anti-duplication)', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ entities: [{ kindId: 'character', name: 'Алекс', attributes: {} }] }),
      JSON.stringify({ entities: [{ kindId: 'location', name: 'Гавань', attributes: {} }] }),
    );

    await runDraftExtractOperation(
      createContext({
        adapter,
        draftMarkdown: twoChunkDraft(),
        snapshot: snapshot({ entityDirectory: [] }),
      }),
    );

    const completeChat = adapter.completeChat as ReturnType<typeof vi.fn>;
    // Первый кусок — без подсказки; второй получает уже извлечённое имя из первого.
    const firstUserPrompt = (
      completeChat.mock.calls[0]?.[0] as { messages: readonly { role: string; content: string }[] }
    ).messages[1]?.content;
    const secondUserPrompt = (
      completeChat.mock.calls[1]?.[0] as { messages: readonly { role: string; content: string }[] }
    ).messages[1]?.content;

    expect(firstUserPrompt).not.toContain('Уже извлечено');
    expect(secondUserPrompt).toContain('Уже извлечено');
    expect(secondUserPrompt).toContain('Алекс');
  });

  // Пер-чанковая устойчивость стадии сущностей: провал ОДНОГО куска не роняет весь свип, если другие
  // куски дали сущности (fail-loud остаётся только когда провалились ВСЕ куски).
  it('keeps entities from successful chunks when one entities chunk fails to parse', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ entities: [{ kindId: 'character', name: 'Алекс', attributes: {} }] }),
      'мусор',
      'мусор',
      'мусор',
    );

    const result = await runDraftExtractOperation(
      createContext({
        adapter,
        draftMarkdown: twoChunkDraft(),
        snapshot: snapshot({ entityDirectory: [] }),
      }),
    );

    expect(asMulti(result).names).toEqual(['Алекс']);
    // 1-й кусок (1 вызов) + 2-й кусок (3 провальные попытки); стадия связей пропущена (директория пуста).
    expect(callCount(adapter)).toBe(4);
  });

  it('sweeps the relations stage across chunks and dedupes the same relation from multiple parts', async () => {
    const adapter = adapterReturning(
      // Стадия сущностей по кускам: новая «Макс» в первой части, во второй — ничего нового.
      JSON.stringify({ entities: [{ kindId: 'character', name: 'Макс', attributes: {} }] }),
      JSON.stringify({ entities: [] }),
      // Стадия связей по кускам: обе части предлагают одну и ту же связь Макс→Анна — дедуп цели.
      JSON.stringify({
        relations: [{ sourceName: 'Макс', targetEntityId: 'entity-anna', relationType: 'знает' }],
      }),
      JSON.stringify({
        relations: [{ sourceName: 'Макс', targetEntityId: 'entity-anna', relationType: 'знает' }],
      }),
    );

    const result = await runDraftExtractOperation(
      createContext({ adapter, draftMarkdown: twoChunkDraft() }),
    );

    // Связь одна, не задублирована из двух кусков.
    expect(result.payload).toMatchObject({
      name: 'Макс',
      relations: [{ targetEntityId: 'entity-anna', relationType: 'знает' }],
    });
    // 2 куска сущностей + 2 куска связей.
    expect(callCount(adapter)).toBe(4);
  });

  it('keeps one failed relations chunk from losing relations found in other chunks', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ entities: [{ kindId: 'character', name: 'Макс', attributes: {} }] }),
      JSON.stringify({ entities: [] }),
      // Первый кусок связей — мусор во всех 3 попытках (стадия этого куска падает и пропускается).
      'мусор',
      'мусор',
      'мусор',
      // Второй кусок связей отдаёт валидную связь — она должна выжить.
      JSON.stringify({
        relations: [{ sourceName: 'Макс', targetEntityId: 'entity-anna', relationType: 'знает' }],
      }),
    );

    const result = await runDraftExtractOperation(
      createContext({ adapter, draftMarkdown: twoChunkDraft() }),
    );

    expect(result.payload).toMatchObject({
      name: 'Макс',
      relations: [{ targetEntityId: 'entity-anna', relationType: 'знает' }],
    });
    // 2 куска сущностей + (3 провальные попытки первого куска связей) + 1 успешный второй кусок.
    expect(callCount(adapter)).toBe(6);
  });
});
