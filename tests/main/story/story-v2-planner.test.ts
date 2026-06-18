// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import {
  normalizeStoryPlannerOutput,
  runStoryScenePlanner,
  selectActiveStoryNpcEntityIds,
  StoryPlannerError,
  type StoryActiveNpc,
} from '@main/story/story-v2-planner';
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

const ACTIVE: StoryActiveNpc[] = [
  { entityId: 'anna', label: 'Анна' },
  { entityId: 'max', label: 'Макс' },
];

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

describe('selectActiveStoryNpcEntityIds', () => {
  const npcs = [
    { entityId: 'anna', names: ['Анна'] },
    { entityId: 'max', names: ['Макс'] },
    { entityId: 'ghost', names: ['Призрак'] },
  ];

  it('keeps only present NPCs named verbatim in the visible action', () => {
    expect(
      selectActiveStoryNpcEntityIds({ npcs, present: ['anna', 'max'], visibleAction: 'Анна, привет' }),
    ).toEqual(['anna']);
  });

  it('falls back to all present NPCs when none are matched (incl. declined names)', () => {
    // Naive substring matching misses Russian declensions ("Анну" != "Анна");
    // the safe fallback keeps every present NPC active so the scene never goes quiet.
    expect(
      selectActiveStoryNpcEntityIds({ npcs, present: ['anna', 'max'], visibleAction: 'смотрю на Анну' }),
    ).toEqual(['anna', 'max']);
    expect(
      selectActiveStoryNpcEntityIds({ npcs, present: ['anna', 'max'], visibleAction: 'я молчу' }),
    ).toEqual(['anna', 'max']);
  });

  it('returns the single present NPC without mention matching', () => {
    expect(
      selectActiveStoryNpcEntityIds({ npcs, present: ['anna'], visibleAction: 'тишина' }),
    ).toEqual(['anna']);
  });

  it('keeps a high-initiative NPC active even when only another is named', () => {
    const withInitiative = [
      { entityId: 'anna', names: ['Анна'], initiative: 'med' as const },
      { entityId: 'max', names: ['Макс'], initiative: 'high' as const },
    ];

    expect(
      selectActiveStoryNpcEntityIds({
        npcs: withInitiative,
        present: ['anna', 'max'],
        visibleAction: 'Анна, привет',
      }),
    ).toEqual(['anna', 'max']);
  });

  it('drops a low-initiative NPC when nobody is named, keeping the non-low one', () => {
    const withInitiative = [
      { entityId: 'anna', names: ['Анна'], initiative: 'low' as const },
      { entityId: 'max', names: ['Макс'], initiative: 'med' as const },
    ];

    expect(
      selectActiveStoryNpcEntityIds({
        npcs: withInitiative,
        present: ['anna', 'max'],
        visibleAction: 'я молчу',
      }),
    ).toEqual(['max']);
  });

  it('keeps every present NPC when all are low and none are named (scene must not go quiet)', () => {
    const allLow = [
      { entityId: 'anna', names: ['Анна'], initiative: 'low' as const },
      { entityId: 'max', names: ['Макс'], initiative: 'low' as const },
    ];

    expect(
      selectActiveStoryNpcEntityIds({
        npcs: allLow,
        present: ['anna', 'max'],
        visibleAction: 'я молчу',
      }),
    ).toEqual(['anna', 'max']);
  });
});

describe('normalizeStoryPlannerOutput', () => {
  it('forces nodes to exactly the active set and filters dependencies', () => {
    const parsed: StoryPlannerOutput = {
      dag: [
        { npcEntityId: 'max', dependsOn: ['anna', 'max', 'ghost', 'anna'] },
        { npcEntityId: 'ghost', dependsOn: [] },
      ],
      beatHint: 'двигай к ссоре',
    };

    const normalized = normalizeStoryPlannerOutput(parsed, ['anna', 'max']);

    expect(normalized.dag).toEqual([
      { npcEntityId: 'anna', dependsOn: [] },
      { npcEntityId: 'max', dependsOn: ['anna'] },
    ]);
    expect(normalized.beatHint).toBe('двигай к ссоре');
  });

  it('breaks dependency cycles into a flat independent set', () => {
    const parsed: StoryPlannerOutput = {
      dag: [
        { npcEntityId: 'anna', dependsOn: ['max'] },
        { npcEntityId: 'max', dependsOn: ['anna'] },
      ],
      beatHint: null,
    };

    const normalized = normalizeStoryPlannerOutput(parsed, ['anna', 'max']);

    expect(normalized.dag).toEqual([
      { npcEntityId: 'anna', dependsOn: [] },
      { npcEntityId: 'max', dependsOn: [] },
    ]);
  });
});

describe('runStoryScenePlanner', () => {
  it('returns a trivial DAG without calling the model for a single NPC', async () => {
    const adapter = adapterReturning();

    const result = await runStoryScenePlanner({
      adapter,
      providerId: 'p',
      model: 'm',
      settings: {},
      plannerView: PLANNER_VIEW,
      stimulus: STIMULUS,
      activeNpcs: [{ entityId: 'anna', label: 'Анна' }],
    });

    expect(result).toEqual({ dag: [{ npcEntityId: 'anna', dependsOn: [] }], beatHint: null });
    expect(adapter.completeChat).not.toHaveBeenCalled();
  });

  it('parses a valid planner DAG and normalizes it', async () => {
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
      activeNpcs: ACTIVE,
    });

    expect(result.dag).toEqual([
      { npcEntityId: 'anna', dependsOn: [] },
      { npcEntityId: 'max', dependsOn: ['anna'], initiative: true },
    ]);
    expect(result.beatHint).toBe('к развязке');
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
      activeNpcs: ACTIVE,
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
        activeNpcs: ACTIVE,
      }),
    ).rejects.toBeInstanceOf(StoryPlannerError);
    expect(adapter.completeChat).toHaveBeenCalledTimes(3);
  });
});
