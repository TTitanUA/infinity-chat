// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import {
  buildStoryPlannerMessages,
  computeStoryConversationClusters,
  normalizeStoryReactorPlan,
  resolveStoryAsideAddressee,
  resolveStoryReactorCap,
  runStoryScenePlanner,
  sanitizeStoryPlannerRaw,
  selectStoryReactorCandidates,
  StoryPlannerError,
  STORY_SCHISMING_MIN_PRESENT,
  type StoryActiveNpc,
} from '@main/story/story-v2-planner';
import type { StoryInitiativeScale } from '@shared/story-scene-settings';
import type { StoryPlannerOutput } from '@shared/story-scene-memory';
import type { StoryPlannerSceneView, StoryPublicPlayerStimulus } from '@shared/story-turn-firewall';

const PLANNER_VIEW: StoryPlannerSceneView = {
  location: 'Кухня',
  present: ['anna', 'max'],
  currentThread: null,
  tone: null,
  tempo: null,
  recentBeats: [],
  openQuestions: [],
};

const STIMULUS: StoryPublicPlayerStimulus = { visibleAction: 'я вхожу', oocDirective: '' };

const PRESENT: StoryActiveNpc[] = [
  { entityId: 'anna', label: 'Анна' },
  { entityId: 'max', label: 'Макс' },
];

function initiativeMap(
  entries: ReadonlyArray<readonly [string, StoryInitiativeScale]>,
): ReadonlyMap<string, StoryInitiativeScale> {
  return new Map(entries);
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

describe('selectStoryReactorCandidates', () => {
  const npcs = [
    { entityId: 'anna', names: ['Анна'] },
    { entityId: 'max', names: ['Макс'] },
    { entityId: 'ghost', names: ['Призрак'] },
  ];

  it('returns all present NPCs as candidates and the named ones as the addressed floor', () => {
    expect(
      selectStoryReactorCandidates({ npcs, present: ['anna', 'max'], visibleAction: 'Анна, привет' }),
    ).toEqual({ presentNpcEntityIds: ['anna', 'max'], addressedEntityIds: ['anna'] });
  });

  it('matches names case- and ё-insensitively', () => {
    const withYo = [{ entityId: 'artem', names: ['Артем'] }, { entityId: 'max', names: ['Макс'] }];

    expect(
      selectStoryReactorCandidates({
        npcs: withYo,
        present: ['artem', 'max'],
        visibleAction: 'АРТЁМ, стой!',
      }),
    ).toEqual({ presentNpcEntityIds: ['artem', 'max'], addressedEntityIds: ['artem'] });
  });

  it('addresses nobody when no present NPC is named verbatim', () => {
    expect(
      selectStoryReactorCandidates({ npcs, present: ['anna', 'max'], visibleAction: 'я молчу' }),
    ).toEqual({ presentNpcEntityIds: ['anna', 'max'], addressedEntityIds: [] });
  });

  it('excludes non-present NPCs from candidates and addressed', () => {
    expect(
      selectStoryReactorCandidates({
        npcs,
        present: ['anna'],
        visibleAction: 'Призрак, ты тут?',
      }),
    ).toEqual({ presentNpcEntityIds: ['anna'], addressedEntityIds: [] });
  });
});

describe('resolveStoryAsideAddressee', () => {
  const npcs = [
    { entityId: 'elza', names: ['Эльза'] },
    { entityId: 'olga', names: ['Ольга'] },
    { entityId: 'max', names: ['Макс'] },
  ];

  it('matches the nominative form verbatim', () => {
    expect(resolveStoryAsideAddressee('Эльза', npcs)).toEqual(['elza']);
  });

  it('matches dative declension («Эльзе»)', () => {
    expect(resolveStoryAsideAddressee('Эльзе', npcs)).toEqual(['elza']);
  });

  it('matches accusative declension («Эльзу»)', () => {
    expect(resolveStoryAsideAddressee('Эльзу', npcs)).toEqual(['elza']);
  });

  it('matches instrumental declension («Эльзой»)', () => {
    expect(resolveStoryAsideAddressee('Эльзой', npcs)).toEqual(['elza']);
  });

  it('matches a different declined name («Ольге» → «Ольга»)', () => {
    expect(resolveStoryAsideAddressee('Ольге', npcs)).toEqual(['olga']);
  });

  it('is case- and ё-insensitive', () => {
    expect(resolveStoryAsideAddressee('ЭЛЬЗОЙ', npcs)).toEqual(['elza']);
  });

  it('returns empty when nobody matches', () => {
    expect(resolveStoryAsideAddressee('Незнакомец', npcs)).toEqual([]);
  });

  it('returns empty for a too-short addressee token (noise guard)', () => {
    expect(resolveStoryAsideAddressee('Эх', npcs)).toEqual([]);
  });
});

describe('normalizeStoryReactorPlan', () => {
  const present = ['anna', 'max', 'sam'];
  const initiative = initiativeMap([
    ['anna', 'med'],
    ['max', 'med'],
    ['sam', 'med'],
  ]);

  it('keeps only the planner-chosen reactors (the rest stay silent)', () => {
    const parsed: StoryPlannerOutput = {
      dag: [{ npcEntityId: 'max', dependsOn: [] }],
      beatHint: 'к ссоре',
    };

    const normalized = normalizeStoryReactorPlan(parsed, present, [], initiative);

    expect(normalized.dag).toEqual([{ npcEntityId: 'max', dependsOn: [] }]);
    expect(normalized.beatHint).toBe('к ссоре');
  });

  it('always includes addressed NPCs even if the planner omitted them, putting them first', () => {
    const parsed: StoryPlannerOutput = {
      dag: [{ npcEntityId: 'sam', dependsOn: [] }],
      beatHint: null,
    };

    const normalized = normalizeStoryReactorPlan(parsed, present, ['anna'], initiative);

    expect(normalized.dag.map((node) => node.npcEntityId)).toEqual(['anna', 'sam']);
  });

  it('lets a 3-NPC crowd all react under the default cap (№4 fix)', () => {
    const parsed: StoryPlannerOutput = {
      dag: [
        { npcEntityId: 'anna', dependsOn: [] },
        { npcEntityId: 'max', dependsOn: [] },
        { npcEntityId: 'sam', dependsOn: [] },
      ],
      beatHint: null,
    };

    const normalized = normalizeStoryReactorPlan(parsed, present, [], initiative);

    expect(normalized.dag.map((node) => node.npcEntityId)).toEqual(['anna', 'max', 'sam']);
  });

  it('caps the crowd to an explicit lower maxReactors', () => {
    const parsed: StoryPlannerOutput = {
      dag: [
        { npcEntityId: 'anna', dependsOn: [] },
        { npcEntityId: 'max', dependsOn: [] },
        { npcEntityId: 'sam', dependsOn: [] },
      ],
      beatHint: null,
    };

    const normalized = normalizeStoryReactorPlan(parsed, present, [], initiative, 2);

    expect(normalized.dag.map((node) => node.npcEntityId)).toEqual(['anna', 'max']);
  });

  it('caps a bigger crowd to the default cap (3)', () => {
    const crowd = ['anna', 'max', 'sam', 'kim'];
    const crowdInitiative = initiativeMap([
      ['anna', 'med'],
      ['max', 'med'],
      ['sam', 'med'],
      ['kim', 'med'],
    ]);
    const parsed: StoryPlannerOutput = {
      dag: crowd.map((npcEntityId) => ({ npcEntityId, dependsOn: [] })),
      beatHint: null,
    };

    const normalized = normalizeStoryReactorPlan(parsed, crowd, [], crowdInitiative);

    expect(normalized.dag.map((node) => node.npcEntityId)).toEqual(['anna', 'max', 'sam']);
  });

  it('lifts the cap to the number of explicitly addressed NPCs', () => {
    const parsed: StoryPlannerOutput = { dag: [], beatHint: null };

    const normalized = normalizeStoryReactorPlan(
      parsed,
      present,
      ['anna', 'max', 'sam'],
      initiative,
    );

    expect(normalized.dag.map((node) => node.npcEntityId).sort()).toEqual(['anna', 'max', 'sam']);
  });

  it('falls back to the top-initiative NPC when nobody reacts and nobody is addressed', () => {
    const parsed: StoryPlannerOutput = { dag: [], beatHint: null };
    const skewed = initiativeMap([
      ['anna', 'low'],
      ['max', 'high'],
      ['sam', 'med'],
    ]);

    const normalized = normalizeStoryReactorPlan(parsed, present, [], skewed);

    expect(normalized.dag.map((node) => node.npcEntityId)).toEqual(['max']);
  });

  it('filters dependencies to reactors and breaks cycles into a flat set', () => {
    const parsed: StoryPlannerOutput = {
      dag: [
        { npcEntityId: 'anna', dependsOn: ['max', 'ghost'] },
        { npcEntityId: 'max', dependsOn: ['anna'] },
      ],
      beatHint: null,
    };

    const normalized = normalizeStoryReactorPlan(parsed, ['anna', 'max'], [], initiative);

    expect(normalized.dag).toEqual([
      { npcEntityId: 'anna', dependsOn: [] },
      { npcEntityId: 'max', dependsOn: [] },
    ]);
  });
});

describe('resolveStoryReactorCap', () => {
  it('defaults to 3, letting a 3-NPC scene all react (fixes flat-2 truncation)', () => {
    expect(resolveStoryReactorCap({ presentCount: 3, addressedCount: 0 })).toBe(3);
    expect(resolveStoryReactorCap({ presentCount: 2, addressedCount: 0 })).toBe(2);
  });

  it('never exceeds the number of present NPCs', () => {
    expect(resolveStoryReactorCap({ presentCount: 2, addressedCount: 0, maxReactors: 5 })).toBe(2);
  });

  it('caps a big crowd to the base and honors an explicit setting', () => {
    expect(resolveStoryReactorCap({ presentCount: 8, addressedCount: 0 })).toBe(3);
    expect(resolveStoryReactorCap({ presentCount: 8, addressedCount: 0, maxReactors: 5 })).toBe(5);
  });

  it('lets addressed NPCs survive even above the base cap', () => {
    expect(resolveStoryReactorCap({ presentCount: 5, addressedCount: 4, maxReactors: 2 })).toBe(4);
  });

  it('clamps an out-of-range setting into [1, 8]', () => {
    expect(resolveStoryReactorCap({ presentCount: 10, addressedCount: 0, maxReactors: 99 })).toBe(8);
    expect(resolveStoryReactorCap({ presentCount: 10, addressedCount: 0, maxReactors: 0 })).toBe(1);
  });
});

describe('sanitizeStoryPlannerRaw', () => {
  it('strips beatHint nested inside dag nodes and lifts it to the top level', () => {
    const raw = {
      dag: [
        {
          npcEntityId: 'max',
          dependsOn: [],
          initiative: true,
          beatHint: 'Макс подталкивает Артёма',
        },
        { npcEntityId: 'anna', dependsOn: ['max'], initiative: false },
      ],
      beatHint: null,
    };

    expect(sanitizeStoryPlannerRaw(raw)).toEqual({
      dag: [
        { npcEntityId: 'max', dependsOn: [], initiative: true },
        { npcEntityId: 'anna', dependsOn: ['max'], initiative: false },
      ],
      beatHint: 'Макс подталкивает Артёма',
    });
  });

  it('keeps a present top-level beatHint and drops unknown node keys', () => {
    const raw = {
      dag: [{ npcEntityId: 'max', dependsOn: [], mood: 'angry' }],
      beatHint: 'к развязке',
      extra: 'junk',
    };

    expect(sanitizeStoryPlannerRaw(raw)).toEqual({
      dag: [{ npcEntityId: 'max', dependsOn: [] }],
      beatHint: 'к развязке',
    });
  });
});

describe('buildStoryPlannerMessages', () => {
  it('scene awareness: renders present as labels (player marked) and an observable condition tag per NPC', () => {
    const presentNpcs: StoryActiveNpc[] = [
      { entityId: 'anna', label: 'Анна', conditionTags: ['без сознания (тяжёлое)'] },
      { entityId: 'max', label: 'Макс', conditionTags: [] },
    ];

    const messages = buildStoryPlannerMessages({
      plannerView: PLANNER_VIEW,
      stimulus: STIMULUS,
      presentNpcs,
      presentLabels: ['Анна', 'Макс', 'Мила (игрок)'],
      addressedEntityIds: [],
    });

    const userMessage = messages.find((message) => message.role === 'user');
    const content = typeof userMessage?.content === 'string' ? userMessage.content : '';

    expect(content).toContain('present: Анна | Макс | Мила (игрок)');
    expect(content).not.toContain('present: anna');
    expect(content).toContain('anna (Анна) [инициатива: med] [молчит всю сцену] [состояние: без сознания (тяжёлое)]');
    // Пустые теги не рендерят пустой блок.
    expect(content).not.toContain('max (Макс) [инициатива: med] [молчит всю сцену] [состояние:');
  });

  it('renders a Ф1 turn-taking silence tag per NPC (молчит N / говорил в прошлом ходу / молчит всю сцену)', () => {
    const presentNpcs: StoryActiveNpc[] = [
      { entityId: 'anna', label: 'Анна', turnsSinceLastSpoke: 3 },
      { entityId: 'max', label: 'Макс', turnsSinceLastSpoke: 1 },
      { entityId: 'sam', label: 'Сэм', turnsSinceLastSpoke: null },
      { entityId: 'kim', label: 'Ким' },
    ];

    const messages = buildStoryPlannerMessages({
      plannerView: PLANNER_VIEW,
      stimulus: STIMULUS,
      presentNpcs,
      addressedEntityIds: [],
    });

    const userMessage = messages.find((message) => message.role === 'user');
    const content = typeof userMessage?.content === 'string' ? userMessage.content : '';

    expect(content).toContain('anna (Анна) [инициатива: med] [молчит: 3]');
    expect(content).toContain('max (Макс) [инициатива: med] [говорил в прошлом ходу]');
    expect(content).toContain('sam (Сэм) [инициатива: med] [молчит всю сцену]');
    // turnsSinceLastSpoke не задан (undefined) — трактуется так же, как «не говорил».
    expect(content).toContain('kim (Ким) [инициатива: med] [молчит всю сцену]');
  });

  it('Ф5: tags the asker of a dangling open question and includes the boost rule', () => {
    const messages = buildStoryPlannerMessages({
      plannerView: {
        ...PLANNER_VIEW,
        openQuestions: [
          { id: 'q1', text: 'Куда делись деньги', status: 'open', askedByEntityId: 'anna' },
        ],
      },
      stimulus: STIMULUS,
      presentNpcs: PRESENT,
      addressedEntityIds: [],
    });

    const userMessage = messages.find((message) => message.role === 'user');
    const systemMessage = messages.find((message) => message.role === 'system');
    const userContent = typeof userMessage?.content === 'string' ? userMessage.content : '';
    const systemContent = typeof systemMessage?.content === 'string' ? systemMessage.content : '';

    expect(userContent).toContain('anna (Анна)');
    expect(userContent).toContain('[твой вопрос повис: «Куда делись деньги»]');
    expect(systemContent).toContain('вернулся к своей нити');
  });

  it('Ф6: renders the salience tag as motive-kind only (no private text) and includes the rule', () => {
    const presentNpcs: StoryActiveNpc[] = [
      {
        entityId: 'anna',
        label: 'Анна',
        turnsSinceLastSpoke: 2,
        salientInterest: { kind: 'secret', text: 'она отравительница' },
      },
      {
        entityId: 'max',
        label: 'Макс',
        turnsSinceLastSpoke: 1,
        salientInterest: { kind: 'goal', text: 'найти клад' },
      },
      { entityId: 'sam', label: 'Сэм', turnsSinceLastSpoke: 3, salientInterest: null },
    ];

    const messages = buildStoryPlannerMessages({
      plannerView: { ...PLANNER_VIEW, present: ['anna', 'max', 'sam'] },
      stimulus: STIMULUS,
      presentNpcs,
      addressedEntityIds: [],
    });

    const userMessage = messages.find((message) => message.role === 'user');
    const systemMessage = messages.find((message) => message.role === 'system');
    const userContent = typeof userMessage?.content === 'string' ? userMessage.content : '';
    const systemContent = typeof systemMessage?.content === 'string' ? systemMessage.content : '';

    // Ярлык салиентности идёт последним в строке НПС — после тега молчания Ф1.
    expect(userContent).toContain('anna (Анна) [инициатива: med] [молчит: 2] [задет: секрет]');
    expect(userContent).toContain('max (Макс) [инициатива: med] [говорил в прошлом ходу] [задет: цель]');
    expect(userContent).toContain('sam (Сэм) [инициатива: med] [молчит: 3]');
    expect(userContent).not.toContain('[задет: секрет] [задет');
    expect(userContent).not.toContain('sam (Сэм) [инициатива: med] [молчит: 3] [задет');
    // Приватный текст мотива в промпт не течёт (firewall) — только вид.
    expect(userContent).not.toContain('она отравительница');
    expect(userContent).not.toContain('найти клад');
    expect(systemContent).toContain('[задет: цель]/[задет: секрет]');
  });

  it('B4/А0: renders the standing-agenda tag (metadata only, no private text) and includes the rule', () => {
    const presentNpcs: StoryActiveNpc[] = [
      {
        entityId: 'anna',
        label: 'Анна',
        turnsSinceLastSpoke: 4,
        agenda: { activeGoalCount: 2, hasDrive: true },
      },
      {
        entityId: 'max',
        label: 'Макс',
        turnsSinceLastSpoke: 4,
        agenda: { activeGoalCount: 1, hasDrive: false },
      },
      {
        entityId: 'sam',
        label: 'Сэм',
        turnsSinceLastSpoke: 4,
        agenda: { activeGoalCount: 0, hasDrive: false },
      },
    ];

    const messages = buildStoryPlannerMessages({
      plannerView: { ...PLANNER_VIEW, present: ['anna', 'max', 'sam'] },
      stimulus: STIMULUS,
      presentNpcs,
      addressedEntityIds: [],
    });

    const userMessage = messages.find((message) => message.role === 'user');
    const systemMessage = messages.find((message) => message.role === 'system');
    const userContent = typeof userMessage?.content === 'string' ? userMessage.content : '';
    const systemContent = typeof systemMessage?.content === 'string' ? systemMessage.content : '';

    // anna: цели+драйв; max: одна цель; sam: нет повестки → нет тега.
    expect(userContent).toContain('anna (Анна) [инициатива: med] [молчит: 4] [повестка: целей 2, драйв]');
    expect(userContent).toContain('max (Макс) [инициатива: med] [молчит: 4] [повестка: целей 1]');
    expect(userContent).toContain('sam (Сэм) [инициатива: med] [молчит: 4]');
    expect(userContent).not.toContain('sam (Сэм) [инициатива: med] [молчит: 4] [повестка');
    expect(systemContent).toContain('[повестка: …]');
  });

  it('B4/А2: renders goal-staleness (застой N) in the agenda tag and includes the rotation rule', () => {
    const presentNpcs: StoryActiveNpc[] = [
      {
        entityId: 'anna',
        label: 'Анна',
        turnsSinceLastSpoke: 4,
        // Запущенная нить: 5 ходов без сдвига → рендерим число.
        agenda: { activeGoalCount: 2, hasDrive: false, turnsSinceGoalProgress: 5 },
      },
      {
        entityId: 'max',
        label: 'Макс',
        turnsSinceLastSpoke: 0,
        // Только что двинул цель (застой 0) → число не шумит, но «целей 1» остаётся.
        agenda: { activeGoalCount: 1, hasDrive: false, turnsSinceGoalProgress: 0 },
      },
    ];

    const messages = buildStoryPlannerMessages({
      plannerView: { ...PLANNER_VIEW, present: ['anna', 'max'] },
      stimulus: STIMULUS,
      presentNpcs,
      addressedEntityIds: [],
    });

    const userMessage = messages.find((message) => message.role === 'user');
    const systemMessage = messages.find((message) => message.role === 'system');
    const userContent = typeof userMessage?.content === 'string' ? userMessage.content : '';
    const systemContent = typeof systemMessage?.content === 'string' ? systemMessage.content : '';

    expect(userContent).toContain('anna (Анна) [инициатива: med] [молчит: 4] [повестка: целей 2, застой 5]');
    expect(userContent).toContain('max (Макс) [инициатива: med] [говорил в прошлом ходу] [повестка: целей 1]');
    // застой 0 (только что двинул) не рендерится — шум.
    expect(userContent).not.toContain('застой 0');
    // Правило учит планировщика повышать приоритет по застою и обнулять его после реплики.
    expect(systemContent).toContain('застой');
  });

  it('B4/А1: adds the ambient-mode directive only when ambient=true', () => {
    const systemOf = (ambient: boolean): string => {
      const messages = buildStoryPlannerMessages({
        plannerView: PLANNER_VIEW,
        stimulus: STIMULUS,
        presentNpcs: PRESENT,
        addressedEntityIds: [],
        ...(ambient ? { ambient: true } : {}),
      });
      const systemMessage = messages.find((message) => message.role === 'system');

      return typeof systemMessage?.content === 'string' ? systemMessage.content : '';
    };

    expect(systemOf(true)).toContain('хода игрока в этот момент НЕТ');
    expect(systemOf(true)).toContain('ИНИЦИИРУЮТ');
    expect(systemOf(false)).not.toContain('хода игрока в этот момент НЕТ');
  });
});

describe('Ф7 schisming', () => {
  it('renders the schisming nudge only when present ≥ threshold', () => {
    const crowd: StoryActiveNpc[] = Array.from({ length: STORY_SCHISMING_MIN_PRESENT }, (_v, i) => ({
      entityId: `n${i}`,
      label: `Н${i}`,
    }));
    const small = crowd.slice(0, STORY_SCHISMING_MIN_PRESENT - 1);
    const systemOf = (presentNpcs: StoryActiveNpc[]): string => {
      const messages = buildStoryPlannerMessages({
        plannerView: { ...PLANNER_VIEW, present: presentNpcs.map((npc) => npc.entityId) },
        stimulus: STIMULUS,
        presentNpcs,
        addressedEntityIds: [],
      });
      const systemMessage = messages.find((message) => message.role === 'system');

      return typeof systemMessage?.content === 'string' ? systemMessage.content : '';
    };

    expect(systemOf(crowd)).toContain('распадается на параллельные разговоры');
    expect(systemOf(small)).not.toContain('распадается на параллельные разговоры');
  });

  it('computes connected components (dependsOn as undirected edges), ordered by dag appearance', () => {
    // A↔B связаны, C↔D связаны, E одиночка → три параллельные нити.
    const clusters = computeStoryConversationClusters([
      { npcEntityId: 'a', dependsOn: [] },
      { npcEntityId: 'b', dependsOn: ['a'] },
      { npcEntityId: 'c', dependsOn: [] },
      { npcEntityId: 'd', dependsOn: ['c'] },
      { npcEntityId: 'e', dependsOn: [] },
    ]);

    expect(clusters).toEqual([['a', 'b'], ['c', 'd'], ['e']]);
  });

  it('collapses a fully-linked crowd into a single component', () => {
    const clusters = computeStoryConversationClusters([
      { npcEntityId: 'a', dependsOn: [] },
      { npcEntityId: 'b', dependsOn: ['a'] },
      { npcEntityId: 'c', dependsOn: ['b'] },
    ]);

    expect(clusters).toEqual([['a', 'b', 'c']]);
  });

  it('treats an all-singletons dag as separate components (schisming filter decides upstream)', () => {
    const clusters = computeStoryConversationClusters([
      { npcEntityId: 'a', dependsOn: [] },
      { npcEntityId: 'b', dependsOn: [] },
    ]);

    expect(clusters).toEqual([['a'], ['b']]);
  });
});

describe('runStoryScenePlanner', () => {
  it('parses a planner response that nests beatHint inside dag nodes (local-model quirk)', async () => {
    const adapter = adapterReturning(
      '{"dag":[{"npcEntityId":"max","dependsOn":[],"initiative":true,"beatHint":"Макс берёт слово"},{"npcEntityId":"anna","dependsOn":["max"]}],"beatHint":null}',
    );

    const result = await runStoryScenePlanner({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      plannerView: PLANNER_VIEW,
      stimulus: STIMULUS,
      presentNpcs: PRESENT,
    });

    expect(result.dag.map((node) => node.npcEntityId)).toEqual(['max', 'anna']);
    expect(result.beatHint).toBe('Макс берёт слово');
    expect(adapter.completeChat).toHaveBeenCalledTimes(1);
  });

  it('returns a trivial DAG without calling the model for a single present NPC', async () => {
    const adapter = adapterReturning();

    const result = await runStoryScenePlanner({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      plannerView: PLANNER_VIEW,
      stimulus: STIMULUS,
      presentNpcs: [{ entityId: 'anna', label: 'Анна' }],
    });

    expect(result).toEqual({
      dag: [{ npcEntityId: 'anna', dependsOn: [] }],
      beatHint: null,
      stimulusRead: null,
      background: [],
    });
    expect(adapter.completeChat).not.toHaveBeenCalled();
  });

  it('parses a valid reactor DAG and normalizes it', async () => {
    const adapter = adapterReturning(
      '```json\n{"dag":[{"npcEntityId":"anna","dependsOn":[]},{"npcEntityId":"max","dependsOn":["anna"],"initiative":true}],"beatHint":"к развязке"}\n```',
    );

    const result = await runStoryScenePlanner({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      plannerView: PLANNER_VIEW,
      stimulus: STIMULUS,
      presentNpcs: PRESENT,
    });

    expect(result.dag).toEqual([
      { npcEntityId: 'anna', dependsOn: [] },
      { npcEntityId: 'max', dependsOn: ['anna'], initiative: true },
    ]);
    expect(result.beatHint).toBe('к развязке');
  });

  it('caps a planner that activates the whole crowd to the default cap (3)', async () => {
    const adapter = adapterReturning(
      '{"dag":[{"npcEntityId":"anna","dependsOn":[]},{"npcEntityId":"max","dependsOn":[]},{"npcEntityId":"sam","dependsOn":[]},{"npcEntityId":"kim","dependsOn":[]}],"beatHint":null}',
    );

    const result = await runStoryScenePlanner({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      plannerView: PLANNER_VIEW,
      stimulus: STIMULUS,
      presentNpcs: [
        { entityId: 'anna', label: 'Анна' },
        { entityId: 'max', label: 'Макс' },
        { entityId: 'sam', label: 'Сэм' },
        { entityId: 'kim', label: 'Ким' },
      ],
    });

    expect(result.dag.map((node) => node.npcEntityId)).toEqual(['anna', 'max', 'sam']);
  });

  it('honors an explicit maxReactors override from the scene setting', async () => {
    const adapter = adapterReturning(
      '{"dag":[{"npcEntityId":"anna","dependsOn":[]},{"npcEntityId":"max","dependsOn":[]},{"npcEntityId":"sam","dependsOn":[]}],"beatHint":null}',
    );

    const result = await runStoryScenePlanner({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      plannerView: PLANNER_VIEW,
      stimulus: STIMULUS,
      presentNpcs: [
        { entityId: 'anna', label: 'Анна' },
        { entityId: 'max', label: 'Макс' },
        { entityId: 'sam', label: 'Сэм' },
      ],
      maxReactors: 1,
    });

    expect(result.dag.map((node) => node.npcEntityId)).toEqual(['anna']);
  });

  it('guarantees an addressed NPC reacts even if the planner ignored it', async () => {
    const adapter = adapterReturning(
      '{"dag":[{"npcEntityId":"max","dependsOn":[]}],"beatHint":null}',
    );

    const result = await runStoryScenePlanner({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      plannerView: PLANNER_VIEW,
      stimulus: STIMULUS,
      presentNpcs: PRESENT,
      addressedEntityIds: ['anna'],
    });

    expect(result.dag.map((node) => node.npcEntityId)).toEqual(['anna', 'max']);
  });

  it('retries on unparseable output then succeeds', async () => {
    const adapter = adapterReturning(
      'no json here',
      '{"dag":[{"npcEntityId":"anna","dependsOn":[]},{"npcEntityId":"max","dependsOn":[]}],"beatHint":null}',
    );

    const result = await runStoryScenePlanner({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      plannerView: PLANNER_VIEW,
      stimulus: STIMULUS,
      presentNpcs: PRESENT,
    });

    expect(result.dag).toHaveLength(2);
    expect(adapter.completeChat).toHaveBeenCalledTimes(2);
  });

  it('fails hard after three unparseable attempts', async () => {
    const adapter = adapterReturning('nope', 'still nope', 'nada', 'never reached');

    await expect(
      runStoryScenePlanner({
        adapter,
        providerId: 'p',
        model: 'm',
        settings: {},
        plannerView: PLANNER_VIEW,
        stimulus: STIMULUS,
        presentNpcs: PRESENT,
      }),
    ).rejects.toBeInstanceOf(StoryPlannerError);
    expect(adapter.completeChat).toHaveBeenCalledTimes(3);
  });
});

describe('Ф2 stimulusRead — смысловой адресат', () => {
  const present = ['anna', 'max', 'sam'];
  const initiative = initiativeMap([
    ['anna', 'med'],
    ['max', 'med'],
    ['sam', 'med'],
  ]);

  it('normalize: смысловой адресат реагирует, порядок после именных и до выбора планировщика', () => {
    const parsed: StoryPlannerOutput = {
      dag: [{ npcEntityId: 'max', dependsOn: [] }],
      beatHint: null,
      stimulusRead: { speechAct: 'question', targets: ['sam'] },
    };

    const normalized = normalizeStoryReactorPlan(parsed, present, [], initiative);

    expect(normalized.dag.map((node) => node.npcEntityId)).toEqual(['sam', 'max']);
  });

  it('normalize: именной адресат поднимает кап, а смысловой — НЕТ', () => {
    const crowd = ['anna', 'max', 'sam', 'kim'];
    const crowdInit = initiativeMap([
      ['anna', 'med'],
      ['max', 'med'],
      ['sam', 'med'],
      ['kim', 'med'],
    ]);
    const parsed: StoryPlannerOutput = {
      dag: [{ npcEntityId: 'max', dependsOn: [] }],
      beatHint: null,
      stimulusRead: { speechAct: 'accusation', targets: ['sam', 'kim'] },
    };

    // cap base = 1; именной 'anna' поднимает до max(1,1)=1; смысловые sam/kim кап НЕ поднимают → срезаны.
    const normalized = normalizeStoryReactorPlan(parsed, crowd, ['anna'], crowdInit, 1);

    expect(normalized.dag.map((node) => node.npcEntityId)).toEqual(['anna']);
  });

  it('normalize: смысловые адресаты не режутся капом, когда влезают', () => {
    const parsed: StoryPlannerOutput = {
      dag: [],
      beatHint: null,
      stimulusRead: { speechAct: 'question', targets: ['sam', 'max'] },
    };

    // дефолтный cap 3, present 3 → оба смысловых выживают.
    const normalized = normalizeStoryReactorPlan(parsed, present, [], initiative);

    expect(normalized.dag.map((node) => node.npcEntityId).sort()).toEqual(['max', 'sam']);
  });

  it('normalize: проносит stimulusRead наружу, фильтруя targets до present', () => {
    const parsed: StoryPlannerOutput = {
      dag: [{ npcEntityId: 'anna', dependsOn: [] }],
      beatHint: null,
      stimulusRead: { speechAct: 'question', targets: ['sam', 'ghost'] },
    };

    const normalized = normalizeStoryReactorPlan(parsed, present, [], initiative);

    expect(normalized.stimulusRead).toEqual({ speechAct: 'question', targets: ['sam'] });
  });

  it('normalize: без stimulusRead возвращает null', () => {
    const parsed: StoryPlannerOutput = {
      dag: [{ npcEntityId: 'max', dependsOn: [] }],
      beatHint: null,
    };

    expect(normalizeStoryReactorPlan(parsed, present, [], initiative).stimulusRead).toBeNull();
  });

  it('sanitize: кривой speechAct → «other», не-строковые targets и лишние ключи выброшены', () => {
    const raw = {
      dag: [{ npcEntityId: 'max', dependsOn: [] }],
      beatHint: null,
      stimulusRead: { speechAct: 'yelling', targets: ['a', 123, 'b'], mood: 'angry' },
    };

    expect(sanitizeStoryPlannerRaw(raw)).toEqual({
      dag: [{ npcEntityId: 'max', dependsOn: [] }],
      beatHint: null,
      stimulusRead: { speechAct: 'other', targets: ['a', 'b'] },
    });
  });

  it('runStoryScenePlanner: парсит stimulusRead и форсит смыслового адресата в реакторы', async () => {
    const adapter = adapterReturning(
      '{"dag":[{"npcEntityId":"max","dependsOn":[]}],"beatHint":null,"stimulusRead":{"speechAct":"accusation","targets":["anna"]}}',
    );

    const result = await runStoryScenePlanner({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      plannerView: PLANNER_VIEW,
      stimulus: STIMULUS,
      presentNpcs: PRESENT,
    });

    expect(result.stimulusRead).toEqual({ speechAct: 'accusation', targets: ['anna'] });
    expect(result.dag.map((node) => node.npcEntityId)).toEqual(['anna', 'max']);
  });
});

describe('Ф4 background — фоновая реакция без агента', () => {
  const present = ['anna', 'max', 'sam', 'kim'];
  const initiative = initiativeMap([
    ['anna', 'med'],
    ['max', 'med'],
    ['sam', 'med'],
    ['kim', 'med'],
  ]);

  it('normalize: background = present минус реакторы, дедуп, исключает узлы dag', () => {
    const parsed: StoryPlannerOutput = {
      dag: [{ npcEntityId: 'anna', dependsOn: [] }],
      beatHint: null,
      background: ['max', 'sam', 'anna', 'max'], // anna в dag → дроп; max дубль → один
    };

    const normalized = normalizeStoryReactorPlan(parsed, present, [], initiative);

    expect(normalized.dag.map((node) => node.npcEntityId)).toEqual(['anna']);
    expect([...(normalized.background ?? [])].sort()).toEqual(['max', 'sam']);
  });

  it('normalize: режет background до STORY_BACKGROUND_CAP (4)', () => {
    const crowd = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const crowdInit = initiativeMap(crowd.map((id) => [id, 'med'] as const));
    const parsed: StoryPlannerOutput = {
      dag: [{ npcEntityId: 'a', dependsOn: [] }],
      beatHint: null,
      background: ['b', 'c', 'd', 'e', 'f', 'g'],
    };

    const normalized = normalizeStoryReactorPlan(parsed, crowd, [], crowdInit, 1);

    expect(normalized.background).toHaveLength(4);
  });

  it('normalize: без background возвращает пустой массив', () => {
    const parsed: StoryPlannerOutput = {
      dag: [{ npcEntityId: 'max', dependsOn: [] }],
      beatHint: null,
    };

    expect(normalizeStoryReactorPlan(parsed, present, [], initiative).background).toEqual([]);
  });

  it('sanitize: принимает и строки-id, и объекты {npcEntityId} в background', () => {
    const raw = {
      dag: [{ npcEntityId: 'max', dependsOn: [] }],
      beatHint: null,
      background: ['sam', { npcEntityId: 'kim' }, { junk: true }, 42],
    };

    expect(sanitizeStoryPlannerRaw(raw)).toEqual({
      dag: [{ npcEntityId: 'max', dependsOn: [] }],
      beatHint: null,
      background: ['sam', 'kim'],
    });
  });
});

describe('Скрытое присутствие (concealed) — buildStoryPlannerMessages', () => {
  it('renders the [СКРЫТ] tag for a concealed NPC and not for non-concealed ones in the same call', () => {
    const presentNpcs: StoryActiveNpc[] = [
      { entityId: 'anna', label: 'Анна', concealed: true },
      { entityId: 'max', label: 'Макс', concealed: false },
      { entityId: 'sam', label: 'Сэм' },
    ];

    const messages = buildStoryPlannerMessages({
      plannerView: { ...PLANNER_VIEW, present: ['anna', 'max', 'sam'] },
      stimulus: STIMULUS,
      presentNpcs,
      addressedEntityIds: [],
    });

    const userMessage = messages.find((message) => message.role === 'user');
    const content = typeof userMessage?.content === 'string' ? userMessage.content : '';

    expect(content).toContain(
      '- anna (Анна) [инициатива: med] [СКРЫТ — подслушивает, остальные о нём не знают] [молчит всю сцену]',
    );
    // concealed: false и отсутствие поля — тег не рендерится вовсе.
    expect(content).not.toContain('max (Макс) [инициатива: med] [СКРЫТ');
    expect(content).not.toContain('sam (Сэм) [инициатива: med] [СКРЫТ');
  });

  it('adds the hasConcealed system instruction iff at least one present NPC is concealed', () => {
    const systemOf = (presentNpcs: StoryActiveNpc[]): string => {
      const messages = buildStoryPlannerMessages({
        plannerView: { ...PLANNER_VIEW, present: presentNpcs.map((npc) => npc.entityId) },
        stimulus: STIMULUS,
        presentNpcs,
        addressedEntityIds: [],
      });
      const systemMessage = messages.find((message) => message.role === 'system');

      return typeof systemMessage?.content === 'string' ? systemMessage.content : '';
    };

    const withConcealed: StoryActiveNpc[] = [
      { entityId: 'anna', label: 'Анна', concealed: true },
      { entityId: 'max', label: 'Макс' },
    ];
    const withoutConcealed: StoryActiveNpc[] = [
      { entityId: 'anna', label: 'Анна' },
      { entityId: 'max', label: 'Макс' },
    ];

    expect(systemOf(withConcealed)).toContain(
      'НПС с пометкой [СКРЫТ] тайно присутствует в сцене (подслушивает) — остальные о нём НЕ знают.',
    );
    // stimulusConcealedFromScene не передан — свой отдельный инструктаж не должен всплыть заодно.
    expect(systemOf(withConcealed)).not.toContain('персонаж игрока в сцене СКРЫТ');
    expect(systemOf(withoutConcealed)).not.toContain('НПС с пометкой [СКРЫТ] тайно присутствует в сцене');
  });

  it('adds the stimulusConcealedFromScene instruction independently of concealed NPCs (and vice versa)', () => {
    // (b) стимул скрыт, скрытых НПС нет вовсе — только «стимул скрыт», без «hasConcealed».
    const stimulusOnlyMessages = buildStoryPlannerMessages({
      plannerView: PLANNER_VIEW,
      stimulus: STIMULUS,
      presentNpcs: PRESENT, // ни один не concealed
      addressedEntityIds: [],
      stimulusConcealedFromScene: true,
    });
    const stimulusOnlySystem = stimulusOnlyMessages.find((message) => message.role === 'system');
    const stimulusOnlyContent =
      typeof stimulusOnlySystem?.content === 'string' ? stimulusOnlySystem.content : '';

    expect(stimulusOnlyContent).toContain(
      'ВАЖНО: персонаж игрока в сцене СКРЫТ — открытые персонажи НЕ видят и НЕ слышат его действие из visibleAction',
    );
    expect(stimulusOnlyContent).not.toContain('НПС с пометкой [СКРЫТ] тайно присутствует в сцене');

    // (c) оба флага истинны — оба инструктажа присутствуют одновременно.
    const bothPresentNpcs: StoryActiveNpc[] = [
      { entityId: 'anna', label: 'Анна', concealed: true },
      { entityId: 'max', label: 'Макс' },
    ];
    const bothMessages = buildStoryPlannerMessages({
      plannerView: { ...PLANNER_VIEW, present: ['anna', 'max'] },
      stimulus: STIMULUS,
      presentNpcs: bothPresentNpcs,
      addressedEntityIds: [],
      stimulusConcealedFromScene: true,
    });
    const bothSystem = bothMessages.find((message) => message.role === 'system');
    const bothContent = typeof bothSystem?.content === 'string' ? bothSystem.content : '';

    expect(bothContent).toContain('НПС с пометкой [СКРЫТ] тайно присутствует в сцене');
    expect(bothContent).toContain('ВАЖНО: персонаж игрока в сцене СКРЫТ');
  });

  it('renders no concealment text anywhere when nobody is concealed and the stimulus is visible (d)', () => {
    const messages = buildStoryPlannerMessages({
      plannerView: PLANNER_VIEW,
      stimulus: STIMULUS,
      presentNpcs: PRESENT,
      addressedEntityIds: [],
    });
    const all = messages
      .map((message) => (typeof message.content === 'string' ? message.content : ''))
      .join('\n');

    expect(all).not.toContain('СКРЫТ');
  });
});

describe('Скрытое присутствие (concealed) — normalizeStoryReactorPlan', () => {
  const present = ['anna', 'max', 'sam'];
  const initiative = initiativeMap([
    ['anna', 'med'],
    ['max', 'med'],
    ['sam', 'med'],
  ]);

  it('excludes a concealed id from stimulusRead-derived semanticTargets', () => {
    const parsed: StoryPlannerOutput = {
      dag: [],
      beatHint: null,
      stimulusRead: { speechAct: 'question', targets: ['sam', 'max'] },
    };
    const concealedIds = new Set(['sam']);

    const normalized = normalizeStoryReactorPlan(parsed, present, [], initiative, undefined, concealedIds);

    // sam — смысловой адресат, но скрыт: исключён из семантического пола, реагирует только max.
    expect(normalized.dag.map((node) => node.npcEntityId)).toEqual(['max']);
  });

  it('fallback pick never chooses a concealed NPC over an open one, even with lower initiative', () => {
    const parsed: StoryPlannerOutput = { dag: [], beatHint: null };
    // Наивный pickStoryTopInitiative выбрал бы sam (high) — он скрыт и должен быть пропущен;
    // среди открытых (anna low, max med) побеждает max.
    const skewed = initiativeMap([
      ['anna', 'low'],
      ['max', 'med'],
      ['sam', 'high'],
    ]);
    const concealedIds = new Set(['sam']);

    const normalized = normalizeStoryReactorPlan(parsed, present, [], skewed, undefined, concealedIds);

    expect(normalized.dag.map((node) => node.npcEntityId)).toEqual(['max']);
  });

  it('fallback pick allows a concealed NPC as a last resort when every present id is concealed', () => {
    const parsed: StoryPlannerOutput = { dag: [], beatHint: null };
    const concealedIds = new Set(['anna', 'max', 'sam']);

    const normalized = normalizeStoryReactorPlan(parsed, present, [], initiative, undefined, concealedIds);

    // Сцена не должна остаться совсем без реактора — берём кого-то, даже скрытого.
    expect(normalized.dag).toHaveLength(1);
    expect(concealedIds.has(normalized.dag[0]!.npcEntityId)).toBe(true);
  });

  it('excludes a concealed id from the resulting background list', () => {
    const parsed: StoryPlannerOutput = {
      dag: [{ npcEntityId: 'anna', dependsOn: [] }],
      beatHint: null,
      background: ['max', 'sam'],
    };
    const concealedIds = new Set(['sam']);

    const normalized = normalizeStoryReactorPlan(parsed, present, [], initiative, undefined, concealedIds);

    expect(normalized.background).toEqual(['max']);
  });

  it('keeps a concealed NPC chosen explicitly as a named reactor in the parsed dag untouched', () => {
    const parsed: StoryPlannerOutput = {
      dag: [
        { npcEntityId: 'sam', dependsOn: [] },
        { npcEntityId: 'anna', dependsOn: [] },
      ],
      beatHint: null,
    };
    const concealedIds = new Set(['sam']);

    const normalized = normalizeStoryReactorPlan(parsed, present, [], initiative, undefined, concealedIds);

    // Явный выбор планировщика (dag) не фильтруется concealedIds — только семантика/фолбэк/background.
    expect(normalized.dag.map((node) => node.npcEntityId)).toEqual(['sam', 'anna']);
  });
});
