// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import type { ProjectRow, StoryRelationRow } from '@main/db/schema';
import type { Repositories } from '@main/db/repositories';
import { runRelationsExtractOperation } from '@main/story/copilot-operations/relations-extract';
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
      { id: 'entity-boris', refSlug: 'boris', label: 'Борис', name: 'Борис', kindId: 'character', importance: 4, summary: '' },
      { id: 'entity-square', refSlug: 'square', label: 'Площадь', name: 'Площадь', kindId: 'location', importance: 3, summary: '' },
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

function relationRow(overrides: Partial<StoryRelationRow> = {}): StoryRelationRow {
  return {
    id: 'relation-existing',
    project_id: 'project-1',
    source_entity_id: 'entity-anna',
    target_entity_id: 'entity-boris',
    relation_type: 'знает',
    status: 'active',
    reach_json: {},
    attributes_json: {},
    created_at: '2026-06-01T00:00:00.000Z',
    updated_at: '2026-06-01T00:00:00.000Z',
    ...overrides,
  } as StoryRelationRow;
}

function createContext(input: {
  readonly adapter: ProviderAdapter;
  readonly draftMarkdown?: string;
  readonly snapshot?: CopilotProjectSnapshot;
  readonly existingRelations?: readonly StoryRelationRow[];
  readonly instruction?: string;
  readonly targetEntityId?: string;
}): CopilotOperationContext {
  const listRelations = vi.fn(async () => input.existingRelations ?? []);
  const repositories = {
    storyCodex: {
      listRelations,
    },
  } as unknown as Repositories;

  return {
    call: stageCall(input.adapter),
    repositories,
    project: projectRowWithDraft(
      input.draftMarkdown ?? '# Тихий город\n\nАнна и Борис встречаются на площади у фонтана.',
    ),
    snapshot: input.snapshot ?? snapshot(),
    recall: async () => ({ canonContext: null, memories: [] }),
    instruction: input.instruction ?? 'Извлеки связи между сущностями из черновика.',
    ...(input.targetEntityId === undefined ? {} : { targetEntityId: input.targetEntityId }),
  };
}

function callCount(adapter: ProviderAdapter): number {
  return (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls.length;
}

function asMulti(result: CopilotOperationResult): {
  readonly kind: CopilotOperationResult['kind'];
  readonly relations: readonly { readonly sourceEntityId?: string; readonly targetEntityId?: string; readonly relationType?: string }[];
} {
  const main = result.payload as { sourceEntityId?: string; targetEntityId?: string; relationType?: string };
  const extra = (result.extraProposals ?? []).map(
    (entry) => entry.payload as { sourceEntityId?: string; targetEntityId?: string; relationType?: string },
  );

  return { kind: result.kind, relations: [main, ...extra] };
}

describe('runRelationsExtractOperation', () => {
  it('throws CopilotOperationError on an empty draft', async () => {
    const adapter = adapterReturning();

    await expect(
      runRelationsExtractOperation(createContext({ adapter, draftMarkdown: '' })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
  });

  it('throws CopilotOperationError when fewer than 2 eligible entities exist', async () => {
    const adapter = adapterReturning();

    await expect(
      runRelationsExtractOperation(
        createContext({
          adapter,
          snapshot: snapshot({
            entityDirectory: [
              { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character', importance: 5, summary: '' },
            ],
          }),
        }),
      ),
    ).rejects.toBeInstanceOf(CopilotOperationError);
    // Директория не готова — стадия LLM не должна вызываться вовсе.
    expect(callCount(adapter)).toBe(0);
  });

  it('excludes theme-kind entities (e.g. rule) from the eligible directory count and endpoints', async () => {
    const adapter = adapterReturning();

    await expect(
      runRelationsExtractOperation(
        createContext({
          adapter,
          snapshot: snapshot({
            entityDirectory: [
              { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character', importance: 5, summary: '' },
              { id: 'entity-rule', refSlug: 'rule-1', label: 'Природа маны', name: 'Природа маны', kindId: 'rule', importance: 1, summary: '' },
            ],
          }),
        }),
      ),
    ).rejects.toBeInstanceOf(CopilotOperationError);
    expect(callCount(adapter)).toBe(0);
  });

  it('resolves source and target by name and emits a relation.create payload with resolved ids', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        relations: [{ sourceName: 'Анна', targetName: 'Борис', relationType: 'подруга' }],
      }),
    );

    const result = await runRelationsExtractOperation(createContext({ adapter }));

    expect(result.kind).toBe('relation.create');
    expect(result.payload).toMatchObject({
      sourceEntityId: 'entity-anna',
      targetEntityId: 'entity-boris',
      relationType: 'подруга',
    });
    expect(result.extraProposals).toBeUndefined();
    expect(result.summaryText).toContain('Анна');
    expect(result.summaryText).toContain('Борис');
    expect(result.summaryText).toContain('подруга');
  });

  it('produces a multi-proposal result: first relation is main, rest are extraProposals', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        relations: [
          { sourceName: 'Анна', targetName: 'Борис', relationType: 'подруга' },
          { sourceName: 'Борис', targetName: 'Площадь', relationType: 'часто бывает в' },
        ],
      }),
    );

    const result = await runRelationsExtractOperation(createContext({ adapter }));
    const multi = asMulti(result);

    expect(multi.relations).toHaveLength(2);
    expect(multi.relations[0]).toMatchObject({ sourceEntityId: 'entity-anna', targetEntityId: 'entity-boris' });
    expect(multi.relations[1]).toMatchObject({ sourceEntityId: 'entity-boris', targetEntityId: 'entity-square' });
  });

  it('drops a relation where the source name does not resolve', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        relations: [
          { sourceName: 'кто-то несуществующий', targetName: 'Борис', relationType: 'знает' },
          { sourceName: 'Анна', targetName: 'Борис', relationType: 'подруга' },
        ],
      }),
    );

    const result = await runRelationsExtractOperation(createContext({ adapter }));

    expect(asMulti(result).relations).toEqual([
      { sourceEntityId: 'entity-anna', targetEntityId: 'entity-boris', relationType: 'подруга' },
    ]);
  });

  it('drops a relation where the target name does not resolve', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        relations: [
          { sourceName: 'Анна', targetName: 'кто-то несуществующий', relationType: 'знает' },
          { sourceName: 'Анна', targetName: 'Борис', relationType: 'подруга' },
        ],
      }),
    );

    const result = await runRelationsExtractOperation(createContext({ adapter }));

    expect(asMulti(result).relations).toEqual([
      { sourceEntityId: 'entity-anna', targetEntityId: 'entity-boris', relationType: 'подруга' },
    ]);
  });

  it('drops self-relations where source and target resolve to the same entity', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        relations: [
          { sourceName: 'Анна', targetName: 'Анна', relationType: 'знает себя' },
          { sourceName: 'Анна', targetName: 'Борис', relationType: 'подруга' },
        ],
      }),
    );

    const result = await runRelationsExtractOperation(createContext({ adapter }));

    expect(asMulti(result).relations).toEqual([
      { sourceEntityId: 'entity-anna', targetEntityId: 'entity-boris', relationType: 'подруга' },
    ]);
  });

  it('skips a relation already present in the DB per listRelations (case/whitespace-insensitive type match)', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        relations: [
          { sourceName: 'Анна', targetName: 'Борис', relationType: '  Знает  ' },
          { sourceName: 'Борис', targetName: 'Площадь', relationType: 'часто бывает в' },
        ],
      }),
    );

    const result = await runRelationsExtractOperation(
      createContext({ adapter, existingRelations: [relationRow()] }),
    );

    // Анна→Борис→«знает» уже существует (regardless registra/пробелов) — отброшена; вторая выжила.
    expect(asMulti(result).relations).toEqual([
      { sourceEntityId: 'entity-boris', targetEntityId: 'entity-square', relationType: 'часто бывает в' },
    ]);
  });

  it('dedupes an identical relation proposed twice within the same extraction pass', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        relations: [
          { sourceName: 'Анна', targetName: 'Борис', relationType: 'подруга' },
          { sourceName: 'Анна', targetName: 'Борис', relationType: 'подруга' },
        ],
      }),
    );

    const result = await runRelationsExtractOperation(createContext({ adapter }));

    expect(asMulti(result).relations).toEqual([
      { sourceEntityId: 'entity-anna', targetEntityId: 'entity-boris', relationType: 'подруга' },
    ]);
    expect(result.extraProposals).toBeUndefined();
  });

  it('falls back relationType to "связан с" when missing/empty', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ relations: [{ sourceName: 'Анна', targetName: 'Борис' }] }),
    );

    const result = await runRelationsExtractOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ relationType: 'связан с' });
  });

  it('throws CopilotOperationError when zero relations survive resolution/filtering', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        relations: [{ sourceName: 'кто-то', targetName: 'кто-то ещё', relationType: 'знает' }],
      }),
    );

    await expect(runRelationsExtractOperation(createContext({ adapter }))).rejects.toBeInstanceOf(
      CopilotOperationError,
    );
  });

  // C1: «построй связи для персонажей» сужает пул до character↔character — связь со стороной-локацией
  // отсеивается (у автора влезала связь локаций, когда он просил связи персонажей).
  it('restricts to the requested kind: with "для персонажей" a character↔location relation is dropped', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        relations: [
          { sourceName: 'Анна', targetName: 'Борис', relationType: 'подруга' },
          { sourceName: 'Анна', targetName: 'Площадь', relationType: 'живёт на' },
        ],
      }),
      '{"summary":"Давние подруги."}',
    );

    const result = await runRelationsExtractOperation(
      createContext({ adapter, instruction: 'Построй связи для персонажей на основании черновика.' }),
    );

    const multi = asMulti(result);
    expect(multi.relations).toHaveLength(1);
    expect(multi.relations[0]).toMatchObject({ sourceEntityId: 'entity-anna', targetEntityId: 'entity-boris' });
    expect(multi.relations.some((r) => r.targetEntityId === 'entity-square')).toBe(false);
  });

  // Баг «у нас 17 локаций»: entityDirectory (top-40 по importance) вытеснил локации персонажами, но в
  // кодексе их десятки — операция «связи локаций» должна брать пул вида из fullEntityDirectory, а не
  // ложно падать «слишком мало сущностей вида».
  it('sources the requested kind from fullEntityDirectory, not the importance-capped entityDirectory', async () => {
    const capped = Array.from({ length: 40 }, (_, index) => ({
      id: `char-${index}`,
      refSlug: `char-${index}`,
      label: `Персонаж ${index}`,
      name: `Персонаж ${index}`,
      kindId: 'character' as const,
      importance: 5,
      summary: '',
    }));
    const locations = [
      { id: 'loc-forest', refSlug: 'forest', label: 'Лес', name: 'Лес', kindId: 'location' as const, importance: 0, summary: '' },
      { id: 'loc-city', refSlug: 'city', label: 'Город', name: 'Город', kindId: 'location' as const, importance: 0, summary: '' },
    ];
    const adapter = adapterReturning(
      JSON.stringify({ relations: [{ sourceName: 'Лес', targetName: 'Город', relationType: 'граничит с' }] }),
      '{"summary":"Соседние земли."}',
    );

    const result = await runRelationsExtractOperation(
      createContext({
        adapter,
        instruction: 'Извлеки связи локаций из черновика.',
        draftMarkdown: '# Карта мира\n\nЛес граничит с Городом у широкой реки.',
        snapshot: snapshot({
          entityDirectory: capped, // все 40 слотов — персонажи, ни одной локации
          entityDirectoryTruncated: true,
          fullEntityDirectory: [...capped, ...locations],
        }),
      }),
    );

    expect(result.kind).toBe('relation.create');
    expect(result.payload).toMatchObject({
      sourceEntityId: 'loc-forest',
      targetEntityId: 'loc-city',
      relationType: 'граничит с',
    });
  });

  // Регресс-страховка фолбэка: без fullEntityDirectory (старые снапшот-моки) пул вида берётся из
  // entityDirectory — операция «связи локаций» всё ещё работает, если локации в директории есть.
  it('falls back to entityDirectory for the requested kind when fullEntityDirectory is absent', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ relations: [{ sourceName: 'Площадь', targetName: 'Парк', relationType: 'рядом с' }] }),
      '{"summary":"По соседству."}',
    );

    const result = await runRelationsExtractOperation(
      createContext({
        adapter,
        instruction: 'Извлеки связи локаций из черновика.',
        draftMarkdown: '# Город\n\nПлощадь рядом с Парком.',
        snapshot: snapshot({
          entityDirectory: [
            { id: 'entity-square', refSlug: 'square', label: 'Площадь', name: 'Площадь', kindId: 'location', importance: 3, summary: '' },
            { id: 'entity-park', refSlug: 'park', label: 'Парк', name: 'Парк', kindId: 'location', importance: 2, summary: '' },
          ],
        }),
      }),
    );

    expect(result.payload).toMatchObject({ sourceEntityId: 'entity-square', targetEntityId: 'entity-park' });
  });

  // #3: на открытой карточке (targetEntityId авто-таргетом) извлекаются ТОЛЬКО связи, где участвует
  // эта сущность — связь, не касающаяся её, отсеивается.
  it('scopes to the open card: with targetEntityId only relations touching that entity survive', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        relations: [
          { sourceName: 'Анна', targetName: 'Борис', relationType: 'подруга' },
          { sourceName: 'Борис', targetName: 'Площадь', relationType: 'живёт на' },
        ],
      }),
      '{"summary":"Давние подруги."}',
    );

    const result = await runRelationsExtractOperation(
      createContext({ adapter, targetEntityId: 'entity-anna', instruction: 'Заполни связи из черновика.' }),
    );

    const multi = asMulti(result);
    expect(multi.relations).toHaveLength(1);
    expect(multi.relations[0]).toMatchObject({ sourceEntityId: 'entity-anna', targetEntityId: 'entity-boris' });
  });

  // #3 + crowd-out: фокус (targetEntityId) вытеснен из capped entityDirectory (низкая importance),
  // но остаётся в fullEntityDirectory — резолв фокуса идёт по ПОЛНОМУ пулу, и сама фокус-сущность
  // прицепляется в eligibleDirectory первой, иначе модель не смогла бы назвать её стороной связи.
  it('scopes to the open card when the focus entity is crowded out of the capped entityDirectory', async () => {
    const fillerCharacters = Array.from({ length: 39 }, (_, index) => ({
      id: `filler-${index}`,
      refSlug: `filler-${index}`,
      label: `Наполнитель ${index}`,
      name: `Наполнитель ${index}`,
      kindId: 'character' as const,
      importance: 10,
      summary: '',
    }));
    const boris = { id: 'entity-boris', refSlug: 'boris', label: 'Борис', name: 'Борис', kindId: 'character' as const, importance: 5, summary: '' };
    // Анна — фокус (targetEntityId), но importance 0 → вытеснена из capped entityDirectory (39 filler + Борис = 40).
    const anna = { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character' as const, importance: 0, summary: '' };
    const cappedDirectory = [boris, ...fillerCharacters];

    const adapter = adapterReturning(
      JSON.stringify({
        relations: [{ sourceName: 'Анна', targetName: 'Борис', relationType: 'подруга' }],
      }),
      '{"summary":"Давние подруги."}',
    );

    const result = await runRelationsExtractOperation(
      createContext({
        adapter,
        targetEntityId: 'entity-anna',
        instruction: 'Заполни связи из черновика.',
        snapshot: snapshot({
          entityDirectory: cappedDirectory,
          entityDirectoryTruncated: true,
          fullEntityDirectory: [...cappedDirectory, anna],
        }),
      }),
    );

    const multi = asMulti(result);
    expect(multi.relations).toHaveLength(1);
    expect(multi.relations[0]).toMatchObject({ sourceEntityId: 'entity-anna', targetEntityId: 'entity-boris' });
  });

  it('repairs semicolon-separated JSON pairs from the first attempt (no retry burned)', async () => {
    const adapter = adapterReturning(
      '{"relations":[{"sourceName":"Анна","targetName":"Борис";"relationType":"подруга"}]}',
      '{"summary":"Давние подруги."}',
    );

    const result = await runRelationsExtractOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({
      sourceEntityId: 'entity-anna',
      targetEntityId: 'entity-boris',
      relationType: 'подруга',
      summary: 'Давние подруги.',
    });
    // Каркасная стадия (1 вызов, semicolon починен без retry) + стадия деталей (1 вызов на связь).
    expect(callCount(adapter)).toBe(2);
  });

  it('retries on unparseable output instead of degrading into an empty relations list', async () => {
    const adapter = adapterReturning('вообще не JSON', 'снова мусор', 'и опять');

    await expect(runRelationsExtractOperation(createContext({ adapter }))).rejects.toThrow(
      /валидный JSON/u,
    );
    expect(callCount(adapter)).toBe(3);
  });

  // Пер-чанковая устойчивость: провал ОДНОГО куска не роняет весь свип, если другие куски дали связи.
  it('keeps relations from successful chunks when one chunk fails to parse', async () => {
    const filler = 'слово '.repeat(2600);
    const twoChunkDraft = [`## Первая часть\n${filler}`, `## Вторая часть\n${filler}`].join('\n\n');
    const adapter = adapterReturning(
      JSON.stringify({
        relations: [{ sourceName: 'Анна', targetName: 'Борис', relationType: 'подруга' }],
      }),
      'мусор',
      'мусор',
      'мусор',
      '{"summary":"Дружат."}',
    );

    const result = await runRelationsExtractOperation(
      createContext({ adapter, draftMarkdown: twoChunkDraft }),
    );

    expect(result.payload).toMatchObject({
      sourceEntityId: 'entity-anna',
      targetEntityId: 'entity-boris',
      relationType: 'подруга',
    });
    // 1-й кусок (1 вызов) + 2-й кусок (3 провальные попытки) + стадия деталей выжившей связи (1 вызов).
    expect(callCount(adapter)).toBe(5);
  });
});
