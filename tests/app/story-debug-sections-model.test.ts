import { describe, expect, it } from 'vitest';
import {
  buildStoryDebugSections,
  type StoryDebugSection,
  type StoryDebugSectionId,
} from '@features/story/session/story-debug-sections-model';
import type {
  StoryAgenticDebug,
  StoryCharacterAgentsDebug,
  StoryChoiceGenerationDebug,
  StoryMechanicsDebug,
  StoryNarrativeQualityDebug,
  StoryNarrativeQualitySummary,
  StorySubjectiveProposalsDebug,
  StoryTurnV2Debug,
} from '@features/story/story-session-model';

type BuildStoryDebugSectionsInput = Parameters<typeof buildStoryDebugSections>[0];

function debugInput(
  overrides: Partial<BuildStoryDebugSectionsInput> = {},
): BuildStoryDebugSectionsInput {
  return {
    agentic: null,
    characterAgents: null,
    choiceGeneration: null,
    narrativeQuality: null,
    narrativeQualitySummary: null,
    sceneState: null,
    subjectiveProposals: null,
    turnV2: null,
    ...overrides,
  };
}

function findSection(
  sections: readonly StoryDebugSection[],
  id: StoryDebugSectionId,
): StoryDebugSection {
  const section = sections.find((candidate) => candidate.id === id);

  expect(section).toBeDefined();

  return section as StoryDebugSection;
}

describe('story debug sections model', () => {
  it('builds a scene state section with snapshots, rejected changes and raw metadata', () => {
    const sceneState: StoryMechanicsDebug = {
      stateBeforeSnapshotId: 'snapshot-before',
      stateAfterSnapshotId: 'snapshot-after',
      rejectedChanges: [
        { path: 'stats.energy', reason: 'out of range' },
        { path: 'inventory.keys', reason: 'unknown item' },
      ],
      extractionError: 'Unable to parse scene delta.',
    };

    const section = findSection(buildStoryDebugSections(debugInput({ sceneState })), 'scene-state');

    expect(section).toMatchObject({
      id: 'scene-state',
      title: 'Состояние сцены',
      rawLabel: 'sceneState',
    });
    expect(section.summaryRows).toEqual(
      expect.arrayContaining([
        'Снимки: snapshot-before -> snapshot-after',
        'Отклоненные изменения: 2',
        'Отклонено: stats.energy - out of range',
        'Еще отклонений: 1',
        'Ошибка состояния: Unable to parse scene delta.',
      ]),
    );
    expect(section.rawValue).toBe(sceneState);
  });

  it('builds an empty scene state section when scene state metadata is missing', () => {
    const section = findSection(buildStoryDebugSections(debugInput()), 'scene-state');

    expect(section).toMatchObject({
      id: 'scene-state',
      title: 'Состояние сцены',
      summaryRows: [],
      emptyText: 'Состояние сцены не записано',
    });
    expect(section).not.toHaveProperty('rawValue');
  });

  it('builds a v2 turn section with scene state, active NPCs and per-NPC lines', () => {
    const turnV2: StoryTurnV2Debug = {
      activeNpcEntityIds: ['anna', 'max'],
      candidatePoolSize: 7,
      sceneState: {
        location: 'Кухня',
        present: ['anna', 'max'],
        beats: [],
        openQuestions: [{ id: 'note', text: 'кто оставил записку?', status: 'open' }],
      },
      planner: { beatHint: 'к ссоре', dag: [], trace: null },
      npcs: [
        {
          entityId: 'anna',
          label: 'Анна',
          status: 'ok',
          topKCount: 5,
          public: { entityId: 'anna', action: null, line: 'Доброе утро.', visibleEmotion: null },
        },
        {
          entityId: 'max',
          label: 'Макс',
          status: 'degraded',
          topKCount: 0,
          public: { entityId: 'max', action: null, line: null, visibleEmotion: null },
        },
      ],
      writer: { rerankQuery: 'q', turnInstruction: 'inst' },
    };

    const section = findSection(buildStoryDebugSections(debugInput({ turnV2 })), 'turn-v2');

    expect(section).toMatchObject({ id: 'turn-v2', rawLabel: 'turnV2' });
    expect(section.summaryRows).toEqual(
      expect.arrayContaining([
        'Активные НПС: anna, max',
        'Пул кандидатов: 7',
        'Beat: к ссоре',
        'Стейт: локация Кухня; present anna, max; beats 0; openQuestions 1',
        'Анна: ok / top-k 5 — Доброе утро.',
        'Макс: degraded / top-k 0 — — (молчит)',
      ]),
    );
    expect(section.rawValue).toBe(turnV2);
  });

  it('summarizes the v2 scene extract write-back', () => {
    const turnV2: StoryTurnV2Debug = {
      activeNpcEntityIds: [],
      candidatePoolSize: 3,
      sceneState: { location: 'Сад', present: [], beats: [], openQuestions: [] },
      planner: { beatHint: null, dag: [], trace: null },
      npcs: [],
      writer: { rerankQuery: 'q', turnInstruction: 'inst' },
      extract: {
        status: 'ok',
        perceptionLogged: 3,
        applied: {
          changed: true,
          location: 'Сад',
          beatsAdded: 2,
          questionsOpened: 1,
          questionsResolved: 1,
          positions: 2,
          objectStates: 0,
        },
      },
    };

    const section = findSection(buildStoryDebugSections(debugInput({ turnV2 })), 'turn-v2');

    expect(section.summaryRows).toEqual(
      expect.arrayContaining([
        'Экстракт сцены: ok — +2 beats, +1 вопросов, ✓1 закрыто, 2 позиций, 0 предметов, 3 наблюдений, локация → Сад',
      ]),
    );
  });

  it('surfaces a v2 scene extract error in the summary', () => {
    const turnV2: StoryTurnV2Debug = {
      activeNpcEntityIds: [],
      candidatePoolSize: 0,
      sceneState: { location: 'Сад', present: [], beats: [], openQuestions: [] },
      planner: { beatHint: null, dag: [], trace: null },
      npcs: [],
      writer: { rerankQuery: 'q', turnInstruction: 'inst' },
      extract: { status: 'error', error: 'Сценовый экстракт не вернул валидный JSON за 3 попытки.' },
    };

    const section = findSection(buildStoryDebugSections(debugInput({ turnV2 })), 'turn-v2');

    expect(section.summaryRows).toEqual(
      expect.arrayContaining([
        'Экстракт сцены: error — Сценовый экстракт не вернул валидный JSON за 3 попытки.',
      ]),
    );
  });

  it('builds a choices section with parsed count and snapshot summary', () => {
    const choiceGeneration: StoryChoiceGenerationDebug = {
      stateSnapshotId: 'snapshot-choice',
      choices: [
        { id: 'choice-1', actionText: 'Я тихо стучу.' },
        { id: 'choice-2', actionText: 'Я жду ответа.' },
      ],
    };

    const section = findSection(
      buildStoryDebugSections(debugInput({ choiceGeneration })),
      'choices',
    );

    expect(section).toMatchObject({
      id: 'choices',
      title: 'Варианты действия',
      rawLabel: 'choiceGeneration',
    });
    expect(section.summaryRows).toEqual(
      expect.arrayContaining(['Вариантов: 2', 'Снимок: snapshot-choice']),
    );
  });

  it('builds an agentic section with player action, planner beat and writer text', () => {
    const agentic: StoryAgenticDebug = {
      inputSplit: {
        playerAction: 'Я ставлю чашку на стол.',
      },
      planner: {
        beat: 'Анна проверяет реакцию героя.',
      },
      writer: {
        finalText: 'Анна тихо спрашивает героя, давно ли он здесь.',
      },
    };

    const section = findSection(buildStoryDebugSections(debugInput({ agentic })), 'agentic');

    expect(section).toMatchObject({
      id: 'agentic',
      title: 'Agentic pipeline',
      rawLabel: 'agentic',
    });
    expect(section.summaryRows).toEqual(
      expect.arrayContaining([
        'Действие игрока: Я ставлю чашку на стол.',
        'Planner beat: Анна проверяет реакцию героя.',
        'Финальный текст: Анна тихо спрашивает героя, давно ли он здесь.',
      ]),
    );
  });

  it('builds a character agents section with run count and actor identity', () => {
    const characterAgents: StoryCharacterAgentsDebug = {
      runs: [
        {
          runId: 'agent-run-1',
          refSlug: 'CH_ANNA_1',
          displayName: 'Анна',
          status: 'ok',
        },
        {
          runId: 'agent-run-2',
          refSlug: 'CH_MAX_1',
          status: 'ok',
        },
      ],
    };

    const section = findSection(
      buildStoryDebugSections(debugInput({ characterAgents })),
      'character-agents',
    );

    expect(section).toMatchObject({
      id: 'character-agents',
      title: 'Персонажные агенты',
      rawLabel: 'characterAgents',
    });
    expect(section.summaryRows).toEqual(expect.arrayContaining(['Запусков: 2']));
    expect(
      section.summaryRows.some((row) => row.includes('Анна') && row.includes('CH_ANNA_1')),
    ).toBe(true);
  });

  it('builds a subjective proposals section with status and item count', () => {
    const subjectiveProposals: StorySubjectiveProposalsDebug = {
      status: 'error',
      error: 'Extractor timeout.',
      items: [
        {
          id: 'proposal-1',
          holderEntityId: 'character-anna',
          targetEntityId: 'character-max',
          kind: 'sentiment',
          stateKey: 'trust',
          summary: 'Анна доверяет Максу чуть больше.',
          confidence: 0.72,
          source: 'agent',
          status: 'pending',
        },
        {
          id: 'proposal-2',
          holderEntityId: 'character-anna',
          targetEntityId: null,
          kind: 'currentThought',
          stateKey: 'default',
          summary: 'Анна снова думает о письме.',
          confidence: 0.66,
          source: 'extractor',
          status: 'applied',
        },
        {
          id: 'proposal-3',
          holderEntityId: 'character-max',
          targetEntityId: 'character-anna',
          kind: 'sentiment',
          stateKey: 'doubt',
          summary: 'Макс сомневается в словах Анны.',
          confidence: 0.61,
          source: 'manual',
          status: 'rejected',
        },
      ],
      quality: {
        input: 5,
        kept: 3,
        suppressed: { confidence: 1, weak: 1, cap: 0 },
        bySource: { manual: 1, agent: 1, extractor: 1, system: 0 },
        byKind: { sentiment: 2, currentThought: 1 },
      },
    };

    const section = findSection(
      buildStoryDebugSections(debugInput({ subjectiveProposals })),
      'subjective-proposals',
    );

    expect(section).toMatchObject({
      id: 'subjective-proposals',
      title: 'Предложения психики',
      rawLabel: 'subjectiveProposals',
    });
    expect(section.summaryRows).toEqual(
      expect.arrayContaining([
        'Статус: error',
        'Предложений: 3',
        'Статусы: pending 1, applied 1, rejected 1',
        'Ошибка предложений: Extractor timeout.',
        'Качество: kept 3 / input 5',
        'Отфильтровано: confidence 1, weak 1, cap 0',
      ]),
    );
  });

  it('builds a narrative quality section with status, signal ids and messages', () => {
    const narrativeQuality: StoryNarrativeQualityDebug = {
      status: 'warning',
      signals: [
        {
          id: 'too-short',
          severity: 'warning',
          message: 'Ответ слишком короткий.',
        },
        {
          id: 'chatty-assistant',
          severity: 'info',
          message: 'Ответ начинается как чат-помощник.',
        },
      ],
    };

    const section = findSection(
      buildStoryDebugSections(debugInput({ narrativeQuality })),
      'narrative-quality',
    );

    expect(section).toMatchObject({
      id: 'narrative-quality',
      title: 'Качество прозы',
      rawLabel: 'narrativeQuality',
    });
    expect(section.summaryRows).toEqual([
      'Статус: warning',
      'Сигналы: too-short, chatty-assistant',
      'warning: Ответ слишком короткий.',
      'info: Ответ начинается как чат-помощник.',
    ]);
    expect(section.rawValue).toBe(narrativeQuality);
  });

  it('builds a recent narrative quality summary section with signal counts', () => {
    const narrativeQualitySummary: StoryNarrativeQualitySummary = {
      inspectedTurnCount: 10,
      warningTurnCount: 3,
      signalCounts: [
        { id: 'chatty-assistant', count: 2 },
        { id: 'instruction-echo', count: 1 },
      ],
    };

    const section = findSection(
      buildStoryDebugSections(debugInput({ narrativeQualitySummary })),
      'narrative-quality-summary',
    );

    expect(section).toMatchObject({
      id: 'narrative-quality-summary',
      title: 'Качество прозы за последние ходы',
    });
    expect(section.summaryRows).toEqual([
      'Проверено ходов: 10',
      'Ходов с предупреждениями: 3',
      'Сигналы: chatty-assistant 2, instruction-echo 1',
    ]);
    expect(section).not.toHaveProperty('rawValue');
  });
});
