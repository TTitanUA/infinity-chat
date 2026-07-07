// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import type { ProjectRow } from '@main/db/schema';
import type { Repositories } from '@main/db/repositories';
import { runBeliefsExtractOperation } from '@main/story/copilot-operations/beliefs-extract';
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
    storySettingsBlock: 'Параметры не заданы.',
    entityDirectory: [
      { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character', importance: 5, summary: '' },
      { id: 'entity-max', refSlug: 'max', label: 'Макс', name: 'Макс', kindId: 'character', importance: 3, summary: '' },
      { id: 'entity-kitchen', refSlug: 'kitchen', label: 'Кухня', name: 'Кухня', kindId: 'location', importance: 1, summary: '' },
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

// Две крупные секции (~15.6k символов каждая) → чанкер (24k) режет черновик ровно на 2 куска.
function twoChunkDraft(): string {
  const filler = 'слово '.repeat(2600);

  return [`## Первая часть\n${filler}`, `## Вторая часть\n${filler}`].join('\n\n');
}

function callCount(adapter: ProviderAdapter): number {
  return (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls.length;
}

function createContext(input: {
  readonly adapter: ProviderAdapter;
  readonly draftMarkdown?: string;
  readonly snapshot?: CopilotProjectSnapshot;
  readonly targetEntityId?: string;
}): CopilotOperationContext {
  return {
    call: stageCall(input.adapter),
    repositories: {} as Repositories,
    project: projectRowWithDraft(
      input.draftMarkdown ?? 'Анна не доверяет Максу — уверена, что он что-то скрывает.',
    ),
    snapshot: input.snapshot ?? snapshot(),
    recall: async () => ({ canonContext: null, memories: [] }),
    instruction: 'Извлеки убеждения персонажей из черновика.',
    ...(input.targetEntityId === undefined ? {} : { targetEntityId: input.targetEntityId }),
  };
}

describe('runBeliefsExtractOperation', () => {
  it('throws CopilotOperationError on an empty draft', async () => {
    const adapter = adapterReturning();

    await expect(
      runBeliefsExtractOperation(createContext({ adapter, draftMarkdown: '' })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
  });

  // #5: на открытой карточке (targetEntityId) остаются ТОЛЬКО перспективы с участием этой сущности
  // (как holder или target) — убеждение между двумя другими отсеивается.
  it('scopes to the open card: with targetEntityId only beliefs involving that entity survive', async () => {
    const threeCharSnapshot = snapshot({
      entityDirectory: [
        { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character', importance: 5, summary: '' },
        { id: 'entity-max', refSlug: 'max', label: 'Макс', name: 'Макс', kindId: 'character', importance: 3, summary: '' },
        { id: 'entity-kate', refSlug: 'kate', label: 'Катя', name: 'Катя', kindId: 'character', importance: 2, summary: '' },
      ],
    });
    const adapter = adapterReturning(
      JSON.stringify({
        beliefs: [
          { holder: 'Анна', target: 'Макс', belief: 'Анна не доверяет Максу.', confidence: 0.7 },
          { holder: 'Макс', target: 'Катя', belief: 'Макс завидует Кате.' }, // не касается Анны
        ],
      }),
    );

    const result = await runBeliefsExtractOperation(
      createContext({ adapter, snapshot: threeCharSnapshot, targetEntityId: 'entity-anna' }),
    );

    const all = [result.payload, ...(result.extraProposals ?? []).map((entry) => entry.payload)] as {
      holderEntityId: string;
      targetEntityId: string;
    }[];
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ holderEntityId: 'entity-anna', targetEntityId: 'entity-max' });
  });

  it('throws CopilotOperationError when fewer than 2 characters exist in the project', async () => {
    const adapter = adapterReturning();
    const soleCharacterSnapshot = snapshot({
      entityDirectory: [
        { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character', importance: 5, summary: '' },
      ],
    });

    await expect(
      runBeliefsExtractOperation(createContext({ adapter, snapshot: soleCharacterSnapshot })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
  });

  // Баг «в проекте 8 персонажей → мало персонажей»: entityDirectory (top-40 по importance) вытеснил
  // персонажей локациями/предметами, но в кодексе их достаточно — гейт должен считать по
  // fullEntityDirectory, а не ложно падать «Мало персонажей для убеждений».
  it('counts characters from fullEntityDirectory, not the importance-capped entityDirectory', async () => {
    const capped = Array.from({ length: 40 }, (_, index) => ({
      id: `loc-${index}`,
      refSlug: `loc-${index}`,
      label: `Локация ${index}`,
      name: `Локация ${index}`,
      kindId: 'location' as const,
      importance: 5,
      summary: '',
    }));
    const characters = [
      { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character' as const, importance: 0, summary: '' },
      { id: 'entity-max', refSlug: 'max', label: 'Макс', name: 'Макс', kindId: 'character' as const, importance: 0, summary: '' },
    ];
    const adapter = adapterReturning(
      JSON.stringify({ beliefs: [{ holder: 'Анна', target: 'Макс', belief: 'Анна не доверяет Максу.', confidence: 0.7 }] }),
    );

    const result = await runBeliefsExtractOperation(
      createContext({
        adapter,
        draftMarkdown: 'Анна не доверяет Максу — уверена, что он что-то скрывает.',
        snapshot: snapshot({
          entityDirectory: capped, // 40 локаций, ни одного персонажа
          entityDirectoryTruncated: true,
          fullEntityDirectory: [...capped, ...characters],
        }),
      }),
    );

    expect(result.kind).toBe('belief.author');
    expect(result.payload).toMatchObject({ holderEntityId: 'entity-anna', targetEntityId: 'entity-max' });
  });

  // Тот же класс, что и «counts characters from fullEntityDirectory» выше, но для ФОКУСА (#5):
  // Анна вытеснена не только из entityDirectory, но и из capped ПЕРСОНАЖНОГО ростера (top-40 из
  // characterPool) — резолв фокуса обязан идти по ПОЛНОМУ characterPool, а не по roster.
  it('resolves the focus character from fullEntityDirectory when crowded out of the capped character roster', async () => {
    const fillerCharacters = Array.from({ length: 40 }, (_, index) => ({
      id: `filler-${index}`,
      refSlug: `filler-${index}`,
      label: `Наполнитель ${index}`,
      name: `Наполнитель ${index}`,
      kindId: 'character' as const,
      importance: 10,
      summary: '',
    }));
    const anna = { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character' as const, importance: 0, summary: '' };
    const max = { id: 'entity-max', refSlug: 'max', label: 'Макс', name: 'Макс', kindId: 'character' as const, importance: 0, summary: '' };
    const adapter = adapterReturning(
      JSON.stringify({ beliefs: [{ holder: 'Анна', target: 'Макс', belief: 'Анна не доверяет Максу.', confidence: 0.7 }] }),
    );

    const result = await runBeliefsExtractOperation(
      createContext({
        adapter,
        targetEntityId: 'entity-anna',
        snapshot: snapshot({
          entityDirectory: fillerCharacters,
          entityDirectoryTruncated: true,
          fullEntityDirectory: [...fillerCharacters, anna, max],
        }),
      }),
    );

    expect(result.kind).toBe('belief.author');
    expect(result.payload).toMatchObject({ holderEntityId: 'entity-anna', targetEntityId: 'entity-max' });
  });

  it('produces a single belief.author proposal (happy path)', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        beliefs: [
          {
            holder: 'Анна',
            target: 'Макс',
            belief: 'Анна думает, что Макс что-то скрывает.',
            confidence: 0.7,
          },
        ],
      }),
    );

    const result = await runBeliefsExtractOperation(createContext({ adapter }));

    expect(result.kind).toBe('belief.author');
    expect(result.payload).toMatchObject({
      holderEntityId: 'entity-anna',
      targetEntityId: 'entity-max',
      belief: 'Анна думает, что Макс что-то скрывает.',
      confidence: 0.7,
    });
    expect(result.extraProposals).toBeUndefined();
    expect(result.summaryText).toContain('1 убеждений');
  });

  it('resolves holder/target referenced by refSlug instead of label', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        beliefs: [{ holder: 'anna', target: 'max', belief: 'Убеждение по refSlug.' }],
      }),
    );

    const result = await runBeliefsExtractOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ holderEntityId: 'entity-anna', targetEntityId: 'entity-max' });
  });

  it('produces a multi-proposal result: first belief is main, rest are extraProposals', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        beliefs: [
          { holder: 'Анна', target: 'Макс', belief: 'Первое убеждение.' },
          { holder: 'Макс', target: 'Анна', belief: 'Второе убеждение.' },
        ],
      }),
    );

    const result = await runBeliefsExtractOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ holderEntityId: 'entity-anna', belief: 'Первое убеждение.' });
    expect(result.extraProposals).toHaveLength(1);
    expect(result.extraProposals?.[0]).toMatchObject({
      kind: 'belief.author',
      payload: { holderEntityId: 'entity-max', belief: 'Второе убеждение.' },
    });
    expect(result.summaryText).toContain('2 убеждений');
  });

  it('drops a candidate where holder === target', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        beliefs: [
          { holder: 'Анна', target: 'Анна', belief: 'Убеждение о самой себе — отбрасывается.' },
          { holder: 'Анна', target: 'Макс', belief: 'Валидное убеждение.' },
        ],
      }),
    );

    const result = await runBeliefsExtractOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ belief: 'Валидное убеждение.' });
    expect(result.extraProposals).toBeUndefined();
  });

  it('drops a candidate whose holder or target cannot be resolved', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        beliefs: [
          { holder: 'Призрак', target: 'Макс', belief: 'Нерезолвнутый holder — отбрасывается.' },
          { holder: 'Анна', target: 'Макс', belief: 'Валидное убеждение.' },
        ],
      }),
    );

    const result = await runBeliefsExtractOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ belief: 'Валидное убеждение.' });
    expect(result.extraProposals).toBeUndefined();
  });

  it('throws CopilotOperationError when every candidate is dropped', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        beliefs: [{ holder: 'Анна', target: 'Анна', belief: 'Только самоссылка.' }],
      }),
    );

    await expect(runBeliefsExtractOperation(createContext({ adapter }))).rejects.toBeInstanceOf(
      CopilotOperationError,
    );
  });

  it('preserves an optional aboutAttribute link', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        beliefs: [
          {
            holder: 'Анна',
            target: 'Макс',
            aboutAttribute: 'role',
            belief: 'Анна думает, что Макс — торговец контрабандой.',
          },
        ],
      }),
    );

    const result = await runBeliefsExtractOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ aboutAttribute: 'role' });
  });

  // Live-гейт Ф7a: точка с запятой между парами объекта чинится препроцессором до парсинга.
  it('repairs semicolon-separated JSON pairs from the first attempt', async () => {
    const adapter = adapterReturning(
      '{"beliefs":[{"holder":"Анна";"target":"Макс";"belief":"Анна не доверяет Максу."}]}',
    );

    const result = await runBeliefsExtractOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({
      holderEntityId: 'entity-anna',
      targetEntityId: 'entity-max',
      belief: 'Анна не доверяет Максу.',
    });
    expect((adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
  });

  // Мусор НЕ маскируется в «валидное пусто» — стадия ретраит и падает ошибкой парсинга, а не
  // ложным «кандидатов не нашлось».
  it('retries on unparseable output instead of degrading into an empty beliefs list', async () => {
    const adapter = adapterReturning('не JSON', 'опять мусор', 'всё ещё мусор');

    await expect(runBeliefsExtractOperation(createContext({ adapter }))).rejects.toThrow(
      /валидный JSON/u,
    );
    expect((adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls.length).toBe(3);
  });

  // Свип: большой черновик режется на куски, стадия убеждений обходит каждый; одно и то же убеждение
  // из соседних кусков схлопывается дедупом (holder+target+текст).
  it('sweeps beliefs across chunks and dedupes a belief repeated in more than one part', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        beliefs: [{ holder: 'Анна', target: 'Макс', belief: 'Анна думает, что Макс что-то скрывает.' }],
      }),
      JSON.stringify({
        beliefs: [
          // Повтор того же убеждения из второго куска — отбрасывается дедупом.
          { holder: 'Анна', target: 'Макс', belief: 'Анна думает, что Макс что-то скрывает.' },
          { holder: 'Макс', target: 'Анна', belief: 'Макс считает Анну наивной.' },
        ],
      }),
    );

    const result = await runBeliefsExtractOperation(
      createContext({ adapter, draftMarkdown: twoChunkDraft() }),
    );

    expect(result.payload).toMatchObject({
      holderEntityId: 'entity-anna',
      targetEntityId: 'entity-max',
      belief: 'Анна думает, что Макс что-то скрывает.',
    });
    // Дубль схлопнут → всего 2 уникальных убеждения (1 главный + 1 extra).
    expect(result.extraProposals).toHaveLength(1);
    expect(result.extraProposals?.[0]).toMatchObject({
      payload: { holderEntityId: 'entity-max', belief: 'Макс считает Анну наивной.' },
    });
    expect(result.summaryText).toContain('2 убеждений');
    // По одному вызову на кусок.
    expect(callCount(adapter)).toBe(2);
  });

  // Пер-чанковая устойчивость: провал одного куска не роняет весь свип, если другой дал убеждения.
  it('keeps beliefs from successful chunks when one beliefs chunk fails to parse', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        beliefs: [{ holder: 'Анна', target: 'Макс', belief: 'Анна не доверяет Максу.' }],
      }),
      'мусор',
      'мусор',
      'мусор',
    );

    const result = await runBeliefsExtractOperation(
      createContext({ adapter, draftMarkdown: twoChunkDraft() }),
    );

    expect(result.payload).toMatchObject({ belief: 'Анна не доверяет Максу.' });
    // 1-й кусок (1 вызов) + 2-й кусок (3 провальные попытки).
    expect(callCount(adapter)).toBe(4);
  });
});
