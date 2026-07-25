// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import {
  runStoryTurnV2Pipeline,
  type StoryV2Npc,
} from '@main/story/story-turn-v2-pipeline';
import type { StoryStageCall } from '@main/story/story-stage-model-selection';
import {
  StoryRerankerUnavailableError,
  type StoryReranker,
  type StoryRerankerSelection,
} from '@main/story/story-reranker';
import type { StorySceneSharedMemory } from '@shared/story-scene-memory';
import type { StoryAgenticInputSplit } from '@shared/story-agentic-input';

const SELECTION: StoryRerankerSelection = {
  modelId: 'r',
  endpoint: 'https://rerank.test',
  model: 'bge',
};

const SHARED: StorySceneSharedMemory = {
  location: 'Кухня',
  timeBlock: 'утро',
  present: ['anna', 'max'],
  currentThread: null,
  tone: null,
  tempo: null,
  objectStates: [],
  positions: [],
  openQuestions: [{ id: 'note', text: 'кто оставил записку?', status: 'open' }],
  beats: [],
};

// Ф1 model roles: НПС теперь несёт полноценный StoryStageCall (adapter/providerId/model/settings),
// а не голые settings. Дефолт — общий adapter/providerId('p')/model('m') хода (тот же, что baseInput
// передаёт как input.adapter), чтобы существующие ассерты `adapter.completeChat` по-прежнему видели
// ВСЕ вызовы (planner + per-NPC), если тест не проверяет собственную модель конкретного НПС явно.
function npc(
  adapter: ProviderAdapter,
  entityId: string,
  label: string,
  focus?: Partial<Pick<StoryV2Npc, 'currentThought' | 'drive'>> & { readonly call?: StoryStageCall },
): StoryV2Npc {
  return {
    entityId,
    label,
    names: [label],
    persona: {
      entityId,
      displayName: label,
      initiative: 'med',
      voice: 'natural',
      boundaries: [],
      privateRedactionText: '',
    },
    subjectiveContextBlock: 'Субъективный контекст персонажа:\nnone',
    currentThought: focus?.currentThought ?? null,
    drive: focus?.drive ?? null,
    call: focus?.call ?? { adapter, providerId: 'p', model: 'm', settings: {} },
    retrievalTopK: 12,
  };
}

const INPUT_SPLIT: StoryAgenticInputSplit = {
  rawInput: 'я вхожу на кухню',
  playerAction: 'я вхожу на кухню',
  playerSelfReport: '',
  oocDirective: '',
  privateAsides: [],
};

function passthroughReranker(): StoryReranker {
  return {
    rerank: vi.fn(async (input) => ({
      selected: input.candidates.slice(0, input.topK).map((candidate) => ({ candidate })),
      debug: {
        modelId: 'r',
        query: input.query,
        candidateCount: input.candidates.length,
        topK: input.topK,
        ranked: [],
      },
    })),
  };
}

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

function baseInput(adapter: ProviderAdapter, reranker: StoryReranker) {
  return {
    adapter,
    providerId: 'p',
    model: 'm',
    settings: {},
    reranker,
    rerankerSelection: SELECTION,
    inputSplit: INPUT_SPLIT,
    shared: SHARED,
    establishedFacts: ['Игрок пришёл из-за деда'],
    memoryItems: [{ id: 'm1', text: 'Анна не доверяет Максу' }],
    relations: [
      { id: 'r1@anna', text: 'Анна → Макс: бывшие', subjectEntityId: 'anna' },
    ],
    npcs: [npc(adapter, 'anna', 'Анна'), npc(adapter, 'max', 'Макс')],
    // Цели на сцену на холдера (scene.goals) — единственный источник салиентных «интересов» после
    // сноса persona.goals: раньше эти же тексты приходили из persona.goals актёра-агента.
    goalsByEntityId: new Map<string, readonly string[]>([
      ['anna', ['Анна: цель']],
      ['max', ['Макс: цель']],
    ]),
    priorAssistantMessage: 'Утро было тихим.',
    recentTranscript: '',
  };
}

describe('runStoryTurnV2Pipeline', () => {
  it('runs planner -> per-NPC agents (DAG order) -> writer instruction', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        dag: [
          { npcEntityId: 'anna', dependsOn: [] },
          { npcEntityId: 'max', dependsOn: ['anna'] },
        ],
        beatHint: 'к развязке',
      }),
      JSON.stringify({ line: 'Доброе утро.', visibleEmotion: 'насторожена' }),
      JSON.stringify({ action: 'кивает Анне', line: 'И тебе.' }),
    );
    const reranker = passthroughReranker();

    const result = await runStoryTurnV2Pipeline(baseInput(adapter, reranker));

    expect(result.beatHint).toBe('к развязке');
    expect(result.npcPublicOutputs.map((output) => output.entityId)).toEqual(['anna', 'max']);
    expect(result.writerTurnInstruction).toContain('Доброе утро.');
    expect(result.writerTurnInstruction).toContain('кивает Анне');
    expect(result.writerTurnInstruction).toContain('я вхожу на кухню');
    expect(result.debug.activeNpcEntityIds).toEqual(['anna', 'max']);
    // planner (1) + two NPC agents (2) = 3 model calls (Ф6 салиентность — реранк, не chat)
    expect(adapter.completeChat).toHaveBeenCalledTimes(3);
    // Ф6 салиентность (1) + per-NPC rerank (2) + writer rerank (1) = 4 rerank calls
    expect(reranker.rerank).toHaveBeenCalledTimes(4);
  });

  it('Ф1 model roles: a planner with its own model calls ONLY that adapter, NPCs stay on their own', async () => {
    // Планировщик (story-planner) говорит своей моделью (plannerAdapter); НПС держат общий adapter
    // хода. Трасса планировщика должна нести providerId/model этой стадии — не общего набора.
    // present ≥ 2 обязательно: планировщик короткозамыкается (без вызова модели) при ≤1 present-НПС.
    const plannerAdapter = adapterReturning(
      JSON.stringify({
        dag: [
          { npcEntityId: 'anna', dependsOn: [] },
          { npcEntityId: 'max', dependsOn: [] },
        ],
        beatHint: 'своя модель',
      }),
    );
    const npcAdapter = adapterReturning(
      JSON.stringify({ line: 'Доброе утро.' }),
      JSON.stringify({ line: 'И тебе.' }),
    );
    const reranker = passthroughReranker();

    const result = await runStoryTurnV2Pipeline({
      ...baseInput(npcAdapter, reranker),
      plannerCall: { adapter: plannerAdapter, providerId: 'planner-provider', model: 'planner-model', settings: {} },
      npcs: [npc(npcAdapter, 'anna', 'Анна'), npc(npcAdapter, 'max', 'Макс')],
    });

    expect(plannerAdapter.completeChat).toHaveBeenCalledTimes(1);
    expect(npcAdapter.completeChat).toHaveBeenCalledTimes(2);
    expect(result.debug.planner.trace?.model).toEqual({
      providerId: 'planner-provider',
      model: 'planner-model',
    });
  });

  it('Ф1 model roles: an NPC with its own model call is invoked on that adapter, not the shared one', async () => {
    // Планировщик отбирает обоих реакторов; Анна говорит на общем наборе, Макс — своей моделью
    // (story-npc-max). Каждый chat-вызов должен уйти на СВОЙ adapter, а не быть смешанным.
    const sharedAdapter = adapterReturning(
      JSON.stringify({
        dag: [
          { npcEntityId: 'anna', dependsOn: [] },
          { npcEntityId: 'max', dependsOn: [] },
        ],
        beatHint: null,
      }),
      JSON.stringify({ line: 'Доброе утро.' }),
    );
    const maxAdapter = adapterReturning(JSON.stringify({ line: 'И тебе.' }));
    const reranker = passthroughReranker();

    const result = await runStoryTurnV2Pipeline({
      ...baseInput(sharedAdapter, reranker),
      npcs: [
        npc(sharedAdapter, 'anna', 'Анна'),
        npc(sharedAdapter, 'max', 'Макс', {
          call: { adapter: maxAdapter, providerId: 'max-provider', model: 'max-model', settings: {} },
        }),
      ],
    });

    // planner (1) + Anna на общем наборе (1) = 2; Max НЕ должен попасть на sharedAdapter.
    expect(sharedAdapter.completeChat).toHaveBeenCalledTimes(2);
    expect(maxAdapter.completeChat).toHaveBeenCalledTimes(1);
    const maxDebug = result.debug.npcs.find((entry) => entry.entityId === 'max');
    expect(maxDebug?.trace?.model).toEqual({ providerId: 'max-provider', model: 'max-model' });
  });

  it('Ф6: feeds the salience tag into the planner prompt when the stimulus hits a goal', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ dag: [{ npcEntityId: 'anna', dependsOn: [] }], beatHint: null }),
      JSON.stringify({ line: 'Что тебе нужно?' }),
    );
    // Скоринговый реранкер (логит-шкала): цель Анны сильно задета стимулом (+1.2), цель Макса — нет (−8).
    const scoreByText: Record<string, number> = { 'Анна: цель': 1.2, 'Макс: цель': -8 };
    const reranker: StoryReranker = {
      rerank: vi.fn(async (input) => {
        const ranked = [...input.candidates]
          .map((candidate) => ({ candidate, score: scoreByText[candidate.text] ?? 0 }))
          .sort((left, right) => right.score - left.score)
          .slice(0, input.topK);

        return {
          selected: ranked,
          debug: {
            modelId: 'r',
            query: input.query,
            candidateCount: input.candidates.length,
            topK: input.topK,
            ranked: ranked.map((entry) => ({ id: entry.candidate.id, score: entry.score })),
          },
        };
      }),
    };

    const result = await runStoryTurnV2Pipeline(baseInput(adapter, reranker));

    const plannerPrompt = result.debug.planner.trace?.userPrompt ?? '';
    expect(plannerPrompt).toContain('anna (Анна)');
    expect(plannerPrompt).toContain('[задет: цель]');
    // Макс ниже порога — без ярлыка; приватный текст цели в промпт не течёт (только вид мотива).
    expect(plannerPrompt).not.toContain('max (Макс) [инициатива: med] [молчит всю сцену] [задет');
    expect(plannerPrompt).not.toContain('Анна: цель');
  });

  it('B4/А1: ambient caps initiators to 2 and feeds the ambient directive to the planner', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        dag: [
          { npcEntityId: 'anna', dependsOn: [] },
          { npcEntityId: 'max', dependsOn: [] },
          { npcEntityId: 'sam', dependsOn: [] },
        ],
        beatHint: null,
      }),
      JSON.stringify({ line: 'Мне пора идти.' }),
      JSON.stringify({ line: 'Постой.' }),
      JSON.stringify({ line: 'never reached' }),
    );
    const reranker = passthroughReranker();

    const result = await runStoryTurnV2Pipeline({
      ...baseInput(adapter, reranker),
      npcs: [npc(adapter, 'anna', 'Анна'), npc(adapter, 'max', 'Макс'), npc(adapter, 'sam', 'Сэм')],
      shared: { ...SHARED, present: ['anna', 'max', 'sam'] },
      ambient: true,
    });

    // ambient cap = 2 → планировщик отдал 3, но инициаторов ровно 2.
    expect(result.debug.activeNpcEntityIds).toHaveLength(2);
    // planner (1) + 2 NPC-агента = 3 chat-вызова (третий НПС не звался).
    expect(adapter.completeChat).toHaveBeenCalledTimes(3);
    // ambient-директива в системном промпте планировщика.
    expect(result.debug.planner.trace?.systemPrompt ?? '').toContain('хода игрока в этот момент НЕТ');
  });

  it("feeds a persona's currentThought/drive focus into its per-NPC rerank query", async () => {
    const adapter = adapterReturning(
      JSON.stringify({ dag: [{ npcEntityId: 'anna', dependsOn: [] }], beatHint: null }),
      JSON.stringify({ line: 'Доброе утро.' }),
    );
    const reranker = passthroughReranker();

    await runStoryTurnV2Pipeline({
      ...baseInput(adapter, reranker),
      shared: { ...SHARED, present: ['anna'] },
      npcs: [
        npc(adapter, 'anna', 'Анна', {
          currentThought: 'не выдать страх',
          drive: 'защитить брата',
        }),
      ],
    });

    const annaRerank = (reranker.rerank as ReturnType<typeof vi.fn>).mock.calls.find((call) =>
      (call[0] as { query: string }).query.includes('защитить брата'),
    );

    expect(annaRerank).toBeDefined();
    expect((annaRerank?.[0] as { query: string }).query).toContain('не выдать страх');
  });

  it('feeds a persona its persisted perception window into the NPC agent prompt', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ dag: [{ npcEntityId: 'anna', dependsOn: [] }], beatHint: null }),
      JSON.stringify({ line: 'Доброе утро.' }),
    );
    const reranker = passthroughReranker();

    await runStoryTurnV2Pipeline({
      ...baseInput(adapter, reranker),
      // Only Anna is addressed, so only her agent runs; her prior observation must reach her prompt.
      shared: { ...SHARED, present: ['anna'] },
      npcs: [npc(adapter, 'anna', 'Анна')],
      perceptionLogByEntityId: new Map([
        ['anna', [{ turnIndex: 0, text: 'Записку оставил Макс.' }]],
      ]),
    });

    const calls = (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls;
    const everyMessage = calls
      .flatMap((call) => (call[0] as { messages: { content: string }[] }).messages)
      .map((message) => message.content)
      .join('\n');

    expect(everyMessage).toContain('Что ты сам подмечал в этой сцене раньше:');
    expect(everyMessage).toContain('Записку оставил Макс.');
  });

  it('feeds a persona its active scene goals into the NPC agent prompt', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ dag: [{ npcEntityId: 'anna', dependsOn: [] }], beatHint: null }),
      JSON.stringify({ line: 'Доброе утро.' }),
    );
    const reranker = passthroughReranker();

    await runStoryTurnV2Pipeline({
      ...baseInput(adapter, reranker),
      shared: { ...SHARED, present: ['anna'] },
      npcs: [npc(adapter, 'anna', 'Анна')],
      goalsByEntityId: new Map([['anna', ['выведать тайну Макса']]]),
    });

    const calls = (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls;
    const everyMessage = calls
      .flatMap((call) => (call[0] as { messages: { content: string }[] }).messages)
      .map((message) => message.content)
      .join('\n');

    expect(everyMessage).toContain('Чего ты сейчас добиваешься в этой сцене:');
    expect(everyMessage).toContain('выведать тайну Макса');
  });

  it('lets an OOC presence directive drop NPCs before planning (mechanical isolation)', async () => {
    // OOC-интерпретатор отвечает первым: остаётся только Анна (Макс «ушёл»). После override present
    // сцены = [hero, anna] → у планировщика один НПС → он короткозамыкается, агент Макса не зовётся.
    const adapter = adapterReturning(
      JSON.stringify({ present: ['Анна'], location: null }),
      JSON.stringify({ line: 'Мы одни.' }),
    );
    const reranker = passthroughReranker();

    const result = await runStoryTurnV2Pipeline({
      ...baseInput(adapter, reranker),
      shared: { ...SHARED, present: ['hero', 'anna', 'max'] },
      inputSplit: {
        rawInput: 'я увожу Анну (OOC: Макс ушёл, мы остались вдвоём)',
        playerAction: 'я увожу Анну',
        playerSelfReport: '',
        oocDirective: 'Макс ушёл, мы остались вдвоём',
        privateAsides: [],
      },
      // hero — игрок (не в npcs); anna+max — НПС.
      npcs: [npc(adapter, 'anna', 'Анна'), npc(adapter, 'max', 'Макс')],
      entityLabels: new Map([
        ['hero', 'Артём'],
        ['anna', 'Анна'],
        ['max', 'Макс'],
      ]),
      // Ф5 (G-A): роль игрока в OOC-ростере резолвится точным совпадением с playerRoleEntityId
      // (не эвристикой «не НПС ⇒ игрок»), поэтому его нужно передать явно.
      playerRoleEntityId: 'hero',
    });

    expect(result.presenceOverride).toEqual({ present: ['hero', 'anna'], location: null, concealed: null });
    expect(result.debug.sceneState.present).toEqual(['hero', 'anna']);
    expect(result.debug.activeNpcEntityIds).toEqual(['anna']);
    expect(result.npcPublicOutputs.map((output) => output.entityId)).toEqual(['anna']);
    // OOC-интерпретатор (1) + один агент НПС (1); планировщик короткозамкнут (≤1 НПС).
    expect(adapter.completeChat).toHaveBeenCalledTimes(2);
  });

  it('routes a private aside only to its resolved addressee; other reactors get a redacted observation', async () => {
    // Асайд «(Приватно Анна: ...)» резолвится в anna (present-НПС). Планировщик отвечает обоими
    // реакторами (anna, max), чтобы проверить и addressed-, и observed-ветку playerAside.
    const adapter = adapterReturning(
      JSON.stringify({
        dag: [
          { npcEntityId: 'anna', dependsOn: [] },
          { npcEntityId: 'max', dependsOn: [] },
        ],
        beatHint: null,
      }),
      JSON.stringify({ line: 'Поняла.' }),
      JSON.stringify({ line: 'Ты чего шепчешься?' }),
    );
    const reranker = passthroughReranker();

    await runStoryTurnV2Pipeline({
      ...baseInput(adapter, reranker),
      inputSplit: {
        rawInput:
          'Марк отводит Анну к окну. (Приватно Анна: Ольга сказала, что маяк тушили вручную — я тебе верю.)',
        playerAction: 'Марк отводит Анну к окну.',
        playerSelfReport: '',
        oocDirective: '',
        privateAsides: [
          { addressee: 'Анна', text: 'Ольга сказала, что маяк тушили вручную — я тебе верю.' },
        ],
      },
      entityLabels: new Map([
        ['anna', 'Анна'],
        ['max', 'Макс'],
      ]),
    });

    const calls = (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls;
    // Порядок вызовов: планировщик (0), затем НПС-агенты в порядке orderedEntityIds (anna, max).
    const annaMessages = (calls[1]?.[0] as { messages: { content: string }[] }).messages
      .map((message) => message.content)
      .join('\n');
    const maxMessages = (calls[2]?.[0] as { messages: { content: string }[] }).messages
      .map((message) => message.content)
      .join('\n');

    expect(annaMessages).toContain('Тебе вполголоса (не слышат другие):');
    expect(annaMessages).toContain('Ольга сказала, что маяк тушили вручную — я тебе верю.');

    expect(maxMessages).not.toContain('Ольга сказала, что маяк тушили вручную');
    expect(maxMessages).toContain('вполголоса говорит с Анна');
    expect(maxMessages).toContain('слов не разобрать');

    // Приватный текст не должен просочиться в публичное действие, переданное планировщику/реранку.
    expect(maxMessages).not.toContain('Тебе вполголоса');
  });

  it('fails open: an aside addressed to nobody present is folded into the public visible action', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ dag: [{ npcEntityId: 'anna', dependsOn: [] }], beatHint: null }),
      JSON.stringify({ line: 'Кто здесь?' }),
    );
    const reranker = passthroughReranker();

    await runStoryTurnV2Pipeline({
      ...baseInput(adapter, reranker),
      shared: { ...SHARED, present: ['anna'] },
      npcs: [npc(adapter, 'anna', 'Анна')],
      inputSplit: {
        rawInput: 'Я оглядываюсь. (Приватно Незнакомец: ты следующий.)',
        playerAction: 'Я оглядываюсь.',
        playerSelfReport: '',
        oocDirective: '',
        privateAsides: [{ addressee: 'Незнакомец', text: 'ты следующий.' }],
      },
    });

    // Один present-НПС → планировщик короткозамкнут (нет своего вызова модели): единственный вызов —
    // сам агент Анны.
    const calls = (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls;
    const annaMessages = (calls[0]?.[0] as { messages: { content: string }[] }).messages
      .map((message) => message.content)
      .join('\n');

    // Нерезолвленный асайд ушёл в публичное действие (fail-open), а не потерялся молча.
    expect(annaMessages).toContain('ты следующий.');
    expect(annaMessages).not.toContain('Тебе вполголоса');
  });

  it('fails loud when no reranker is configured', async () => {
    const input = { ...baseInput(adapterReturning(), passthroughReranker()), rerankerSelection: undefined };

    await expect(runStoryTurnV2Pipeline(input)).rejects.toBeInstanceOf(StoryRerankerUnavailableError);
  });

  it('Ф5 (G-A): a departed NPC (not in present) never becomes a reactor candidate', async () => {
    // Макс уже ушёл на прошлом ходу (9a-departures сузили present) — present его больше не содержит,
    // хотя он всё ещё в списке НПС проекта (npcs). Present уже гейтит кандидатов планировщика — фикс
    // Ф5 не должен это ломать.
    const adapter = adapterReturning(JSON.stringify({ line: 'Доброе утро.' }));
    const reranker = passthroughReranker();

    const result = await runStoryTurnV2Pipeline({
      ...baseInput(adapter, reranker),
      shared: { ...SHARED, present: ['anna'] },
      npcs: [npc(adapter, 'anna', 'Анна'), npc(adapter, 'max', 'Макс')],
    });

    expect(result.debug.activeNpcEntityIds).not.toContain('max');
    expect(result.npcPublicOutputs.map((output) => output.entityId)).not.toContain('max');
    // Один present-НПС → планировщик короткозамкнут: единственный вызов — агент Анны.
    expect(adapter.completeChat).toHaveBeenCalledTimes(1);
  });

  it('Ф5 (G-A) п.6: OOC roster (participants ∪ present) lets a departed setup participant return by name', async () => {
    // Тимофей (tim) ушёл раньше — present его не содержит, но он остался в participants сетапа.
    // Без объединения participants∪present имя «Тимофей» не резолвится в роли (роль строилась только
    // из present) и «возврат» через OOC не работал.
    const adapter = adapterReturning(
      JSON.stringify({ present: ['Тимофей'], location: null }),
      JSON.stringify({ line: 'Я вернулся.' }),
    );
    const reranker = passthroughReranker();

    const result = await runStoryTurnV2Pipeline({
      ...baseInput(adapter, reranker),
      shared: { ...SHARED, present: ['hero'] },
      participants: ['hero', 'tim'],
      playerRoleEntityId: 'hero',
      npcs: [npc(adapter, 'tim', 'Тимофей')],
      inputSplit: {
        rawInput: 'жду. (OOC: Тимофей вернулся)',
        playerAction: 'жду.',
        playerSelfReport: '',
        oocDirective: 'Тимофей вернулся',
        privateAsides: [],
      },
      entityLabels: new Map([
        ['hero', 'Артём'],
        ['tim', 'Тимофей'],
      ]),
    });

    expect(result.presenceOverride).toEqual({ present: ['hero', 'tim'], location: null, concealed: null });
    expect(result.debug.sceneState.present).toEqual(['hero', 'tim']);
    expect(result.npcPublicOutputs.map((output) => output.entityId)).toEqual(['tim']);
    // OOC-интерпретатор (1) + агент Тимофея (1); планировщик короткозамкнут (≤1 present-НПС).
    expect(adapter.completeChat).toHaveBeenCalledTimes(2);
  });

  // Скрытое присутствие (hidden presence / eavesdropping): Сэм скрыт (shared.concealedPresent),
  // подслушивает сцену. Контракт агента (story-npc-agent) — action:null + line:null означает
  // «остался незамеченным», непустые action/line — сознательное раскрытие.
  describe('скрытое присутствие (concealment)', () => {
    it('скрытый НПС остаётся незамеченным (action/line null) — не входит в npcPublicOutputs, revealedEntityIds пуст', async () => {
      const adapter = adapterReturning(
        JSON.stringify({
          dag: [
            { npcEntityId: 'anna', dependsOn: [] },
            { npcEntityId: 'sam', dependsOn: [] },
          ],
          beatHint: null,
        }),
        JSON.stringify({ line: 'Тихо здесь.' }),
        // Сэм решает остаться скрытым: пустой JSON → action/line/perception по умолчанию null/[].
        JSON.stringify({}),
      );
      const reranker = passthroughReranker();

      const result = await runStoryTurnV2Pipeline({
        ...baseInput(adapter, reranker),
        // conditions: {} — SHARED-фикстура выше не несёт этого поля (optional-chaining держит её
        // валидной для всех прочих тестов), но concealStorySceneSharedMemoryForOpenNpc читает его
        // напрямую (Object.entries), поэтому концелмент-ветке нужен явный объект.
        shared: { ...SHARED, present: ['anna', 'sam'], concealedPresent: ['sam'], conditions: {} },
        npcs: [npc(adapter, 'anna', 'Анна'), npc(adapter, 'sam', 'Сэм')],
      });

      expect(result.npcPublicOutputs.map((output) => output.entityId)).toEqual(['anna']);
      expect(result.concealment).toEqual({ concealedEntityIds: ['sam'], revealedEntityIds: [] });
    });

    it('скрытый НПС раскрывается (непустая реплика) — входит в npcPublicOutputs и в revealedEntityIds', async () => {
      const adapter = adapterReturning(
        JSON.stringify({
          dag: [
            { npcEntityId: 'anna', dependsOn: [] },
            { npcEntityId: 'sam', dependsOn: [] },
          ],
          beatHint: null,
        }),
        JSON.stringify({ line: 'Тихо здесь.' }),
        // Сэм решает выдать себя: непустой line — сознательное раскрытие по контракту агента.
        JSON.stringify({ line: 'Я не могу больше молчать!' }),
      );
      const reranker = passthroughReranker();

      const result = await runStoryTurnV2Pipeline({
        ...baseInput(adapter, reranker),
        shared: { ...SHARED, present: ['anna', 'sam'], concealedPresent: ['sam'], conditions: {} },
        npcs: [npc(adapter, 'anna', 'Анна'), npc(adapter, 'sam', 'Сэм')],
      });

      expect(result.npcPublicOutputs.map((output) => output.entityId)).toEqual(['anna', 'sam']);
      expect(result.concealment).toEqual({ concealedEntityIds: ['sam'], revealedEntityIds: ['sam'] });
    });

    it('без скрытых участников в ходе result.concealment строго null (не пустой объект)', async () => {
      const adapter = adapterReturning(
        JSON.stringify({
          dag: [
            { npcEntityId: 'anna', dependsOn: [] },
            { npcEntityId: 'max', dependsOn: [] },
          ],
          beatHint: null,
        }),
        JSON.stringify({ line: 'Доброе утро.' }),
        JSON.stringify({ line: 'И тебе.' }),
      );
      const reranker = passthroughReranker();

      const result = await runStoryTurnV2Pipeline(baseInput(adapter, reranker));

      expect(result.concealment).toBeNull();
    });

    it('открытый НПС получает файрволленный shared (скрытый исключён из present), сам скрытый — полный shared', async () => {
      const adapter = adapterReturning(
        JSON.stringify({
          dag: [
            { npcEntityId: 'anna', dependsOn: [] },
            { npcEntityId: 'max', dependsOn: [] },
            { npcEntityId: 'sam', dependsOn: [] },
          ],
          beatHint: null,
        }),
        JSON.stringify({ line: 'Реплика Анны.' }),
        JSON.stringify({ line: 'Реплика Макса.' }),
        JSON.stringify({}),
      );
      const reranker = passthroughReranker();

      await runStoryTurnV2Pipeline({
        ...baseInput(adapter, reranker),
        shared: { ...SHARED, present: ['anna', 'max', 'sam'], concealedPresent: ['sam'], conditions: {} },
        npcs: [npc(adapter, 'anna', 'Анна'), npc(adapter, 'max', 'Макс'), npc(adapter, 'sam', 'Сэм')],
        entityLabels: new Map([
          ['anna', 'Анна'],
          ['max', 'Макс'],
          ['sam', 'Сэм'],
        ]),
      });

      const calls = (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls;
      // Порядок вызовов: планировщик (0), затем НПС-агенты в порядке orderedEntityIds (anna, max, sam).
      const annaMessages = (calls[1]?.[0] as { messages: { content: string }[] }).messages
        .map((message) => message.content)
        .join('\n');
      const maxMessages = (calls[2]?.[0] as { messages: { content: string }[] }).messages
        .map((message) => message.content)
        .join('\n');
      const samMessages = (calls[3]?.[0] as { messages: { content: string }[] }).messages
        .map((message) => message.content)
        .join('\n');

      // Открытые НПС не видят скрытого Сэма в списке соседей («Рядом с тобой») — файрвол вырезал
      // его из их openShared.present. (Сэм всё же мелькает в блоке «Физически НЕ в сцене» — открытым
      // он неотличим от ушедшего, это отдельный, сознательный приём того же файрвола, не баг.)
      expect(annaMessages).toContain('Рядом с тобой:\n- Макс');
      expect(annaMessages).not.toContain('Рядом с тобой:\n- Сэм');
      expect(maxMessages).toContain('Рядом с тобой:\n- Анна');
      expect(maxMessages).not.toContain('Рядом с тобой:\n- Сэм');
      // Сам скрытый получает полный (нефильтрованный) shared: видит настоящих соседей и своё «Ты СКРЫТ».
      expect(samMessages).toContain('Ты СКРЫТ');
      expect(samMessages).toContain('Рядом с тобой:');
      expect(samMessages).toContain('Анна');
      expect(samMessages).toContain('Макс');
    });

    it('скрыт ИГРОК — открытому НПС уходит опустошённый visibleAction (стимул «пуст»)', async () => {
      const adapter = adapterReturning(JSON.stringify({ line: 'Кто здесь?' }));
      const reranker = passthroughReranker();

      await runStoryTurnV2Pipeline({
        ...baseInput(adapter, reranker),
        shared: { ...SHARED, present: ['hero', 'anna'], concealedPresent: ['hero'], conditions: {} },
        npcs: [npc(adapter, 'anna', 'Анна')],
        playerRoleEntityId: 'hero',
        inputSplit: {
          rawInput: 'я подкрадываюсь к двери',
          playerAction: 'я подкрадываюсь к двери',
          playerSelfReport: '',
          oocDirective: '',
          privateAsides: [],
        },
      });

      // Один present-НПС (hero — игрок, не НПС) → планировщик короткозамкнут: единственный вызов —
      // агент Анны.
      const calls = (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls;
      expect(calls).toHaveLength(1);
      const annaMessages = (calls[0]?.[0] as { messages: { content: string }[] }).messages
        .map((message) => message.content)
        .join('\n');

      // Игрок скрыт — Анна (открытая) не воспринимает его действие: visibleAction опустошён до '—'.
      expect(annaMessages).toContain('Сейчас игрок: —');
      expect(annaMessages).not.toContain('подкрадываюсь');
    });

    it('молчащий скрытый НПС никогда не попадает в блок писателя "промолчали" — только в блок "скрыто присутствуют"', async () => {
      const adapter = adapterReturning(
        JSON.stringify({ dag: [{ npcEntityId: 'anna', dependsOn: [] }], beatHint: null }),
        JSON.stringify({ line: 'Тихо.' }),
      );
      const reranker = passthroughReranker();

      const result = await runStoryTurnV2Pipeline({
        ...baseInput(adapter, reranker),
        // Планировщик выбрал реактором только Анну — Сэм (скрытый) остался вне dag, но present.
        shared: { ...SHARED, present: ['anna', 'sam'], concealedPresent: ['sam'], conditions: {} },
        npcs: [npc(adapter, 'anna', 'Анна'), npc(adapter, 'sam', 'Сэм')],
        entityLabels: new Map([
          ['anna', 'Анна'],
          ['sam', 'Сэм'],
        ]),
      });

      const lines = result.writerTurnInstruction.split('\n');
      const silentHeaderIndex = lines.findIndex((line) =>
        line.startsWith('Присутствуют, но промолчали'),
      );

      expect(silentHeaderIndex).toBeGreaterThanOrEqual(0);
      // silentNpcEntityIds пуст: единственный кандидат (Сэм) отфильтрован как скрытый (см. пайплайн:
      // silentNpcEntityIds = presentNpcEntityIds.filter(id => !reactorSet.has(id) && !concealedSet.has(id))).
      expect(lines[silentHeaderIndex + 1]).toBe('none');
      // Сэм вместо этого — в отдельном блоке «скрыто присутствуют».
      expect(result.writerTurnInstruction).toContain('Скрыто присутствуют и подслушивают: Сэм.');
    });
  });
});
