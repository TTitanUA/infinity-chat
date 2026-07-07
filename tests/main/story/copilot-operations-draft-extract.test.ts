// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import type { ProjectRow, StoryEntityProfileFieldRow } from '@main/db/schema';
import type { Repositories } from '@main/db/repositories';
import {
  runDraftExtractOperation,
  runDraftPreviewOperation,
} from '@main/story/copilot-operations/draft-extract';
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
      { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character', importance: 5, summary: '' },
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

// Реалистичный небольшой набор полей профиля character для стадии заполнения (formatStoryProfile-
// FieldPromptBlock нужна полная форма StoryEntityProfileFieldRow, а не просто ключ).
function profileField(overrides: Partial<StoryEntityProfileFieldRow> = {}): StoryEntityProfileFieldRow {
  return {
    id: `field-${overrides.key ?? 'role'}`,
    project_id: 'project-1',
    kind_id: 'character',
    key: 'role',
    label: 'Роль',
    description: '',
    field_type: 'short_text',
    value_format: 'free_text',
    storage_path: 'role',
    is_system: false,
    is_enabled: true,
    is_required: false,
    include_in_context: true,
    gender_scope: 'all',
    default_visibility: 'public',
    sort_order: 0,
    prompt_hint: '',
    settings_json: {},
    created_at: '2026-06-01T00:00:00.000Z',
    updated_at: '2026-06-01T00:00:00.000Z',
    ...overrides,
  } as StoryEntityProfileFieldRow;
}

const CHARACTER_PROFILE_FIELDS: readonly StoryEntityProfileFieldRow[] = [
  profileField({ id: 'field-name', key: 'name', label: 'Имя', sort_order: 0 }),
  profileField({ id: 'field-age', key: 'age', label: 'Возраст', sort_order: 1 }),
  profileField({ id: 'field-gender', key: 'gender', label: 'Пол', sort_order: 2 }),
  profileField({
    id: 'field-appearance',
    key: 'appearance',
    label: 'Внешность',
    field_type: 'tag_list',
    value_format: 'sd_visual_tags',
    sort_order: 3,
  }),
  profileField({ id: 'field-personality', key: 'personality', label: 'Характер', sort_order: 4 }),
  profileField({ id: 'field-role', key: 'role', label: 'Роль', is_required: true, sort_order: 5 }),
];

function createContext(input: {
  readonly adapter: ProviderAdapter;
  readonly draftMarkdown?: string;
  readonly snapshot?: CopilotProjectSnapshot;
  readonly profileFieldsByKind?: Readonly<Record<string, readonly StoryEntityProfileFieldRow[]>>;
  readonly instruction?: string;
  readonly userMessage?: string;
}): CopilotOperationContext {
  const fieldsByKind = input.profileFieldsByKind ?? { character: CHARACTER_PROFILE_FIELDS };
  const repositories = {
    storyProfileFields: {
      listFields: vi.fn(async ({ kindId }: { kindId: string }) => fieldsByKind[kindId] ?? []),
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

  // A (draft.preview): dry-run — только список + консолидация, БЕЗ fill и БЕЗ предложений. Возвращает
  // reply-результат (текст автору), сгруппированный по видам; existing-сущности отсеяны дедупом.
  it('A: draft.preview returns a grouped reply list and creates no proposal', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        entities: [
          { kindId: 'character', name: 'Кайра', summary: '' },
          { kindId: 'location', name: 'Мёртвый Лес', summary: '' },
        ],
      }),
      JSON.stringify({ groups: [] }), // консолидация: дублей нет
    );

    const result = await runDraftPreviewOperation(createContext({ adapter }));

    expect(result).not.toHaveProperty('payload');
    expect(result).not.toHaveProperty('kind');
    const reply = (result as { reply: string }).reply;
    expect(reply).toMatch(/можно извлечь/u);
    expect(reply).toContain('Кайра');
    expect(reply).toContain('Мёртвый Лес');
  });

  // A: existing-сущность (Анна есть в директории снапшота) отсеивается дедупом → «не нашлось».
  it('A: draft.preview reports nothing new when every candidate already exists in the codex', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ entities: [{ kindId: 'character', name: 'Анна', summary: '' }] }),
    );

    const result = await runDraftPreviewOperation(createContext({ adapter }));

    expect(result).not.toHaveProperty('payload');
    expect((result as { reply: string }).reply).toMatch(/не нашлось/u);
  });

  // B2: fill-стадия по умолчанию НЕ выдумывает; когда автор просит «придумай данные», промпт flips
  // в режим домысла. Проверяем содержимое system-промпта fill-стадии (последний вызов модели).
  function lastCallSystemPrompt(adapter: ProviderAdapter): string {
    const calls = (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls;
    const messages = calls[calls.length - 1]?.[0]?.messages as { role: string; content: string }[];

    return messages.find((message) => message.role === 'system')?.content ?? '';
  }

  it('B2: fill stage invents missing fields only when the author asks ("придумай данные")', async () => {
    const listAndFill = [
      JSON.stringify({ entities: [{ kindId: 'character', name: 'Макс', summary: 'Новый в городе.' }] }),
      JSON.stringify({ attributes: { role: 'торговец' } }),
    ];

    const inventAdapter = adapterReturning(...listAndFill);
    await runDraftExtractOperation(
      createContext({
        adapter: inventAdapter,
        instruction: 'Извлеки персонажей. Придумай данные для всех атрибутов, которых нет в черновике.',
      }),
    );
    const inventPrompt = lastCallSystemPrompt(inventAdapter);
    expect(inventPrompt).toContain('ДОМЫСЛИ');
    expect(inventPrompt).not.toContain('факты не выдумывай');

    const plainAdapter = adapterReturning(...listAndFill);
    await runDraftExtractOperation(
      createContext({ adapter: plainAdapter, instruction: 'Извлеки персонажей из черновика.' }),
    );
    const plainPrompt = lastCallSystemPrompt(plainAdapter);
    expect(plainPrompt).toContain('факты не выдумывай');
    expect(plainPrompt).not.toContain('ДОМЫСЛИ');
  });

  it('extracts a single new entity and fills its profile via a separate per-entity call', async () => {
    const adapter = adapterReturning(
      // Стадия 1: список (без атрибутов).
      JSON.stringify({
        entities: [{ kindId: 'character', name: 'Макс', summary: 'Новый в городе.' }],
      }),
      // Стадия 3: заполнение профиля «Макс» отдельным вызовом.
      JSON.stringify({ attributes: { role: 'приезжий', age: '27' } }),
    );

    const result = await runDraftExtractOperation(
      createContext({ adapter, snapshot: snapshot({ entityDirectory: [] }) }),
    );

    expect(result.kind).toBe('entity.create');
    expect(result.payload).toMatchObject({
      kindId: 'character',
      name: 'Макс',
      attributes: { role: 'приезжий', age: '27' },
      attributeVisibility: { role: 'private', age: 'private' },
    });
    expect(result.extraProposals).toBeUndefined();
    expect(result.summaryText).toContain('Макс');
    // 1 вызов списка (нет директории → консолидация с 1 сущностью пропущена) + 1 вызов заполнения.
    expect(callCount(adapter)).toBe(2);
  });

  it('produces a multi-proposal result: first entity is main, rest are extraProposals', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        entities: [
          { kindId: 'character', name: 'Макс' },
          { kindId: 'location', name: 'Площадь' },
        ],
      }),
      JSON.stringify({ groups: [] }), // консолидация: без дублей (2 сущности → стадия вызывается)
      JSON.stringify({ attributes: { role: 'торговец' } }), // заполнение «Макс»
      JSON.stringify({ attributes: { description: 'старая площадь города' } }), // заполнение «Площадь»
    );

    const result = await runDraftExtractOperation(createContext({ adapter }));

    expect(result.kind).toBe('entity.create');
    expect(result.payload).toMatchObject({ name: 'Макс', attributes: { role: 'торговец' } });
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
          { kindId: 'character', name: 'Анна' },
          { kindId: 'character', name: 'Макс' },
        ],
      }),
      JSON.stringify({ attributes: {} }), // заполнение «Макс» (единственная выжившая сущность)
    );

    const result = await runDraftExtractOperation(createContext({ adapter }));
    const { names } = asMulti(result);

    expect(names).toEqual(['Макс']);
    expect(result.extraProposals).toBeUndefined();
  });

  // Кроудаут: Анна вытеснена из capped entityDirectory (importance-кап на большом проекте), но
  // остаётся в fullEntityDirectory — дедуп НОВЫХ извлечённых сущностей против СУЩЕСТВУЮЩИХ обязан
  // матчить и её, иначе на большом проекте вместо дедупа создаётся дубль-сущность.
  it('dedupes an extracted entity that is crowded out of the capped entityDirectory but present in fullEntityDirectory', async () => {
    const filler = {
      id: 'filler',
      refSlug: 'filler',
      label: 'Наполнитель',
      name: 'Наполнитель',
      kindId: 'character',
      importance: 99,
      summary: '',
    };
    const adapter = adapterReturning(
      JSON.stringify({
        entities: [
          // "Анна" уже есть в кодексе (fullEntityDirectory), но не в capped entityDirectory — должна
          // быть отброшена дедупом, а не создана заново.
          { kindId: 'character', name: 'Анна' },
          { kindId: 'character', name: 'Макс' },
        ],
      }),
      JSON.stringify({ attributes: {} }), // заполнение «Макс» (единственная выжившая сущность)
    );

    const result = await runDraftExtractOperation(
      createContext({
        adapter,
        snapshot: snapshot({
          entityDirectory: [filler],
          fullEntityDirectory: [
            filler,
            { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character', importance: 0, summary: '' },
          ],
        }),
      }),
    );
    const { names } = asMulti(result);

    expect(names).toEqual(['Макс']);
    expect(result.extraProposals).toBeUndefined();
  });

  it('throws CopilotOperationError when every candidate entity is deduped away', async () => {
    const adapter = adapterReturning(JSON.stringify({ entities: [{ kindId: 'character', name: 'Анна' }] }));

    await expect(runDraftExtractOperation(createContext({ adapter }))).rejects.toBeInstanceOf(
      CopilotOperationError,
    );
  });

  // Live-гейт Ф7a: локалка разделяет пары объекта точкой с запятой («"age":"старик";"occupation":…»)
  // — препроцессор fixCopilotJsonSemicolons чинит это ДО парсинга, без сжигания retry-попытки. Теперь
  // это может проявиться и в стадии списка, и в стадии заполнения — проверяем стадию заполнения.
  it('repairs semicolon-separated JSON pairs from the first attempt (no retry burned)', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ entities: [{ kindId: 'character', name: 'Ансельм' }] }),
      '{"attributes":{"age":"старик";"role":"смотритель маяка"}}',
    );

    const result = await runDraftExtractOperation(
      createContext({ adapter, snapshot: snapshot({ entityDirectory: [] }) }),
    );

    expect(result.payload).toMatchObject({
      name: 'Ансельм',
      attributes: { age: 'старик', role: 'смотритель маяка' },
    });
    expect(callCount(adapter)).toBe(2);
  });

  // Не-JSON ответ НЕ должен маскироваться санитайзером в «валидное пусто» (ложное «сущностей не
  // нашлось») — стадия обязана ретраить и после всех попыток упасть ошибкой парсинга.
  it('retries on unparseable output instead of degrading into an empty entities list', async () => {
    const adapter = adapterReturning('вообще не JSON', 'снова мусор', 'и опять');

    await expect(
      runDraftExtractOperation(createContext({ adapter, snapshot: snapshot({ entityDirectory: [] }) })),
    ).rejects.toThrow(/валидный JSON/u);
    expect(callCount(adapter)).toBe(3);
  });

  // Политика извлечённых атрибутов (2026-07-05): вольные LLM-ключи перекладываются алиасами в
  // активные поля своего вида, и ВСЁ извлечённое помечается private в payload.attributeVisibility.
  it('remaps alias keys into active profile fields and marks every attribute private', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ entities: [{ kindId: 'character', name: 'Ивга' }] }),
      JSON.stringify({ attributes: { goal: 'вернуть лавку', role: 'травница', abilities: 'знает яды' } }),
    );

    const result = await runDraftExtractOperation(
      createContext({
        adapter,
        snapshot: snapshot({ entityDirectory: [] }),
        profileFieldsByKind: {
          character: [
            profileField({ id: 'field-name', key: 'name', sort_order: 0 }),
            profileField({ id: 'field-role', key: 'role', sort_order: 1 }),
            profileField({ id: 'field-goals', key: 'goals', label: 'Цели', sort_order: 2 }),
          ],
        },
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
      JSON.stringify({ entities: [{ kindId: 'character', name: 'Тихон Верба' }] }),
      JSON.stringify({ attributes: { label: 'сторож', role: 'ночной сторож' } }),
    );

    const result = await runDraftExtractOperation(
      createContext({
        adapter,
        snapshot: snapshot({ entityDirectory: [] }),
        profileFieldsByKind: {
          character: [
            profileField({ id: 'field-name', key: 'name', sort_order: 0 }),
            profileField({ id: 'field-label', key: 'label', sort_order: 1 }),
            profileField({ id: 'field-role', key: 'role', sort_order: 2 }),
          ],
        },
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

  it('omits attributeVisibility entirely when the fill stage returns no attributes', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ entities: [{ kindId: 'character', name: 'Макс' }] }),
      JSON.stringify({ attributes: {} }),
    );

    const result = await runDraftExtractOperation(
      createContext({ adapter, snapshot: snapshot({ entityDirectory: [] }) }),
    );

    // Пустые attributes → карта видимости не кладётся вовсе (нечего помечать).
    expect(result.payload).not.toHaveProperty('attributeVisibility');
  });

  // Пер-сущностная устойчивость новой стадии заполнения: провал ОДНОЙ сущности после ретраев не
  // должен ронять всю операцию — она деградирует в «без атрибутов», другие сущности не затронуты.
  it('degrades a single entity to empty attributes when its fill call fails to parse, others unaffected', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        entities: [
          { kindId: 'character', name: 'Макс' },
          { kindId: 'location', name: 'Площадь' },
        ],
      }),
      JSON.stringify({ groups: [] }), // консолидация: без дублей
      'мусор', // заполнение «Макс» — все 3 попытки мусорные
      'мусор',
      'мусор',
      JSON.stringify({ attributes: { description: 'старая площадь города' } }), // заполнение «Площадь» — ок
    );

    const result = await runDraftExtractOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ name: 'Макс', attributes: {} });
    expect(result.payload).not.toHaveProperty('attributeVisibility');
    expect(result.extraProposals).toHaveLength(1);
    expect(result.extraProposals?.[0]).toMatchObject({
      payload: { name: 'Площадь', attributes: { description: 'старая площадь города' } },
    });
    // 1 (список) + 1 (консолидация) + 3 (провальные попытки «Макс») + 1 (успешное «Площадь») = 6.
    expect(callCount(adapter)).toBe(6);
  });

  // Инцидент «попросил персонажей — потащил всё»: инструкция с названием вида сужает извлечение,
  // прочие виды отбрасываются детерминированным пост-фильтром (на промпт локалка не полагается).
  it('restricts extraction to the requested kind and drops other kinds', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        entities: [
          { kindId: 'character', name: 'Макс' },
          { kindId: 'location', name: 'Площадь' },
          { kindId: 'faction', name: 'Гильдия' },
        ],
      }),
      JSON.stringify({ attributes: {} }), // заполнение «Макс» (единственная выжившая сущность)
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
    // Промпт стадии списка ограничен запрошенным видом.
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
          { kindId: 'character', name: 'Макс' },
          { kindId: 'location', name: 'Площадь' },
          { kindId: 'faction', name: 'Гильдия' },
        ],
      }),
      JSON.stringify({ groups: [] }), // консолидация: 2 сущности выжили (character+location)
      JSON.stringify({ attributes: {} }), // заполнение «Макс»
      JSON.stringify({ attributes: {} }), // заполнение «Площадь»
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
      JSON.stringify({ entities: [{ name: 'Портовый док' }] }),
      JSON.stringify({ attributes: {} }),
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
          { kindId: 'rule', name: 'Природа маны' },
          { kindId: 'character', name: 'Эл' },
        ],
      }),
      JSON.stringify({ attributes: {} }), // заполнение «Природа маны» (единственная выжившая сущность)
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
          { kindId: 'character', name: 'Эл' },
          { kindId: 'rule', name: 'Природа маны' },
          { kindId: 'quest', name: 'Поиск истока' },
        ],
      }),
      JSON.stringify({ attributes: {} }), // заполнение «Эл» (единственный выживший — рода/квесты отброшены)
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
          { kindId: 'rule', name: 'Природа маны' },
          { kindId: 'location', name: 'Люциум' },
          { kindId: 'faction', name: 'Асуры' },
        ],
      }),
      JSON.stringify({ attributes: {} }), // заполнение «Природа маны»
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
      JSON.stringify({ entities: [{ kindId: 'species', name: 'Магические звери' }] }),
      JSON.stringify({ attributes: {} }),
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

  // Свип: большой черновик режется на несколько кусков, стадия списка обходит КАЖДЫЙ — сущности
  // из хвоста черновика больше не теряются (раньше всё за 24k молча обрезалось).
  it('sweeps entities across every chunk of a large draft and merges them', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ entities: [{ kindId: 'character', name: 'Алекс' }] }),
      JSON.stringify({ entities: [{ kindId: 'location', name: 'Гавань' }] }),
      JSON.stringify({ groups: [] }), // консолидация: 2 сущности, без дублей
      JSON.stringify({ attributes: {} }), // заполнение «Алекс»
      JSON.stringify({ attributes: {} }), // заполнение «Гавань»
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
    // 2 вызова по кускам (стадия списка) + 1 консолидация (≥2 сущности) + 2 заполнения.
    expect(callCount(adapter)).toBe(5);
  });

  // Стадия-консолидатор: детерминированный дедуп по имени НЕ схлопывает вариант одного носителя под
  // разными формами («Элидас»/«Эл»), а финальный LLM-проход по списку — схлопывает под каноничное имя.
  it('consolidates variant-name duplicates of one entity via the final pass', async () => {
    const adapter = adapterReturning(
      // Стадия списка: обе формы одного персонажа (имена не совпадают → детерминированный дедуп их
      // не тронет).
      JSON.stringify({
        entities: [
          { kindId: 'character', name: 'Элидас', summary: 'Бывший воин, ныне трактирщик.' },
          { kindId: 'character', name: 'Эл', summary: 'Краткая форма имени Элидаса.' },
        ],
      }),
      // Стадия консолидации: keep=1 (Элидас), drop=[2] (Эл — дубль).
      JSON.stringify({ groups: [{ keep: 1, drop: [2] }] }),
      // Заполнение единственной выжившей сущности «Элидас».
      JSON.stringify({ attributes: { role: 'трактирщик' } }),
    );

    const result = await runDraftExtractOperation(
      createContext({ adapter, snapshot: snapshot({ entityDirectory: [] }) }),
    );
    const { names } = asMulti(result);

    // Вариант «Эл» схлопнут в каноничного «Элидаса».
    expect(names).toEqual(['Элидас']);
    expect(result.payload).toMatchObject({ attributes: { role: 'трактирщик' } });
  });

  it('keeps entities intact when the consolidation pass reports no duplicates', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        entities: [
          { kindId: 'character', name: 'Элидас' },
          { kindId: 'character', name: 'Сайра' },
        ],
      }),
      JSON.stringify({ groups: [] }),
      JSON.stringify({ attributes: {} }), // заполнение «Элидас»
      JSON.stringify({ attributes: {} }), // заполнение «Сайра»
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
          { kindId: 'character', name: 'Алекс' },
          { kindId: 'character', name: 'Борис' },
        ],
      }),
      JSON.stringify({
        entities: [
          // «Алекс» повторяется из соседнего куска — второе вхождение отбрасывается дедупом.
          { kindId: 'character', name: 'Алекс' },
          { kindId: 'character', name: 'Вера' },
        ],
      }),
      JSON.stringify({ groups: [] }), // консолидация: 3 сущности, без дублей
      JSON.stringify({ attributes: {} }), // заполнение «Алекс»
      JSON.stringify({ attributes: {} }), // заполнение «Борис»
      JSON.stringify({ attributes: {} }), // заполнение «Вера»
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
      JSON.stringify({ entities: [{ kindId: 'location', name: 'Звёздный Скиталец' }] }),
      // Тот же топоним через «е» из соседнего куска — схлопывается нормализацией ё→е.
      JSON.stringify({ entities: [{ kindId: 'location', name: 'Звездный Скиталец' }] }),
      JSON.stringify({ attributes: {} }), // заполнение единственной выжившей сущности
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
      JSON.stringify({ entities: [{ kindId: 'character', name: 'Алекс' }] }),
      JSON.stringify({ entities: [{ kindId: 'location', name: 'Гавань' }] }),
      JSON.stringify({ groups: [] }),
      JSON.stringify({ attributes: {} }),
      JSON.stringify({ attributes: {} }),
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

  // Пер-чанковая устойчивость стадии списка: провал ОДНОГО куска не роняет весь свип, если другие
  // куски дали сущности (fail-loud остаётся только когда провалились ВСЕ куски).
  it('keeps entities from successful chunks when one entities chunk fails to parse', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ entities: [{ kindId: 'character', name: 'Алекс' }] }),
      'мусор',
      'мусор',
      'мусор',
      JSON.stringify({ attributes: {} }), // заполнение единственной выжившей сущности «Алекс»
    );

    const result = await runDraftExtractOperation(
      createContext({
        adapter,
        draftMarkdown: twoChunkDraft(),
        snapshot: snapshot({ entityDirectory: [] }),
      }),
    );

    expect(asMulti(result).names).toEqual(['Алекс']);
    // 1-й кусок (1 вызов) + 2-й кусок (3 провальные попытки) + 1 заполнение «Алекс».
    expect(callCount(adapter)).toBe(5);
  });

  // Стадия заполнения выбирает контекст ПО ИМЕНИ сущности: кусок черновика, где встречается имя,
  // должен уйти в промпт этого вызова заполнения.
  it('focuses the fill-stage context on chunks mentioning the entity name', async () => {
    const draftMarkdown = [
      '## Первая часть',
      'слово '.repeat(2600),
      'Алекс — угрюмый капитан гавани.',
      '',
      '## Вторая часть',
      'слово '.repeat(2600),
      'Гавань полна старых кораблей.',
    ].join('\n');

    const adapter = adapterReturning(
      JSON.stringify({ entities: [{ kindId: 'character', name: 'Алекс' }] }),
      JSON.stringify({ entities: [{ kindId: 'location', name: 'Гавань' }] }),
      JSON.stringify({ groups: [] }),
      JSON.stringify({ attributes: {} }), // заполнение «Алекс»
      JSON.stringify({ attributes: {} }), // заполнение «Гавань»
    );

    await runDraftExtractOperation(
      createContext({ adapter, draftMarkdown, snapshot: snapshot({ entityDirectory: [] }) }),
    );

    const completeChat = adapter.completeChat as ReturnType<typeof vi.fn>;
    // Вызовы 0-1 — стадия списка (по кускам), вызов 2 — консолидация, вызовы 3-4 — заполнение.
    const alexFillPrompt = (
      completeChat.mock.calls[3]?.[0] as { messages: readonly { role: string; content: string }[] }
    ).messages[1]?.content;
    const harborFillPrompt = (
      completeChat.mock.calls[4]?.[0] as { messages: readonly { role: string; content: string }[] }
    ).messages[1]?.content;

    expect(alexFillPrompt).toContain('угрюмый капитан гавани');
    expect(harborFillPrompt).toContain('полна старых кораблей');
  });
});
