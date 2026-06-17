import { z } from 'zod';
import type { StoryProjectSettings, StoryScenePreparation } from './story-settings';

const storyFlagValueSchema = z.union([z.boolean(), z.string(), z.number()]);

export const MAX_STORY_ESTABLISHED_FACTS = 24;
export const MAX_STORY_SCENE_OBJECT_STATES = 48;
export const MAX_STORY_SCENE_POSITIONS = 24;
export const MAX_STORY_SCENE_OPEN_QUESTIONS = 24;
export const MAX_STORY_SCENE_BEATS = 64;

export const storySceneOpenQuestionStatusValues = ['open', 'resolved'] as const;

export const storySceneObjectStateSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    label: z.string().trim().min(1).max(160),
    state: z.string().trim().min(1).max(400),
  })
  .strict();

export const storyScenePositionSchema = z
  .object({
    entityId: z.string().trim().min(1).max(80),
    where: z.string().trim().min(1).max(200),
    pose: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

export const storySceneOpenQuestionSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    text: z.string().trim().min(1).max(400),
    status: z.enum(storySceneOpenQuestionStatusValues).default('open'),
  })
  .strict();

export const storySceneBeatSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    text: z.string().trim().min(1).max(400),
    turnIndex: z.number().int().min(0).optional(),
  })
  .strict();

export const storyMechanicsStatStateSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    label: z.string().trim().min(1).max(120),
    min: z.number().int(),
    max: z.number().int(),
    value: z.number().int(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const storyMechanicsSceneStateSchema = z
  .object({
    location: z.string(),
    participants: z.array(z.string()),
    timeBlock: z.string().nullable(),
    toneTags: z.array(z.string()),
    objective: z.string().nullable(),
    establishedFacts: z.array(z.string().trim().min(1).max(400)).max(64).optional(),
    present: z.array(z.string().trim().min(1).max(80)).max(32).optional(),
    currentThread: z.string().trim().max(400).nullable().optional(),
    objectStates: z
      .array(storySceneObjectStateSchema)
      .max(MAX_STORY_SCENE_OBJECT_STATES)
      .optional(),
    positions: z.array(storyScenePositionSchema).max(MAX_STORY_SCENE_POSITIONS).optional(),
    openQuestions: z
      .array(storySceneOpenQuestionSchema)
      .max(MAX_STORY_SCENE_OPEN_QUESTIONS)
      .optional(),
    beats: z.array(storySceneBeatSchema).max(MAX_STORY_SCENE_BEATS).optional(),
  })
  .strict();

export const storyMechanicsStateSchema = z
  .object({
    version: z.literal(1),
    stats: z.array(storyMechanicsStatStateSchema),
    flags: z.record(z.string(), storyFlagValueSchema),
    scene: storyMechanicsSceneStateSchema,
  })
  .strict();

export const storyMechanicsStatDeltaSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    delta: z.number().int().optional(),
    value: z.number().int().optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const storyMechanicsFlagDeltaSchema = z
  .object({
    id: z.string().trim().min(1).max(160),
    value: storyFlagValueSchema,
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const storyMechanicsSceneDeltaSchema = z
  .object({
    location: z.string().optional(),
    timeBlock: z.string().nullable().optional(),
    toneTags: z.array(z.string()).optional(),
    objective: z.string().nullable().optional(),
    establishedFacts: z.array(z.string().trim().min(1).max(240)).max(8).optional(),
    present: z.array(z.string().trim().min(1).max(80)).max(32).optional(),
    currentThread: z.string().trim().max(400).nullable().optional(),
    objectStates: z.array(storySceneObjectStateSchema).max(16).optional(),
    positions: z.array(storyScenePositionSchema).max(16).optional(),
    openQuestions: z.array(storySceneOpenQuestionSchema).max(12).optional(),
    beats: z.array(storySceneBeatSchema).max(8).optional(),
  })
  .strict();

export const storyMechanicsStateDeltaSchema = z
  .object({
    version: z.literal(1),
    stats: z.array(storyMechanicsStatDeltaSchema),
    flags: z.array(storyMechanicsFlagDeltaSchema),
    scene: storyMechanicsSceneDeltaSchema.optional(),
    debug: z
      .object({
        mechanicsUsed: z.array(z.string()),
        rationale: z.string(),
      })
      .strict(),
  })
  .strict();

export type StorySceneObjectState = z.output<typeof storySceneObjectStateSchema>;
export type StoryScenePosition = z.output<typeof storyScenePositionSchema>;
export type StorySceneOpenQuestion = z.output<typeof storySceneOpenQuestionSchema>;
export type StorySceneBeat = z.output<typeof storySceneBeatSchema>;
export type StoryMechanicsSceneState = z.output<typeof storyMechanicsSceneStateSchema>;
export type StoryMechanicsStatState = z.output<typeof storyMechanicsStatStateSchema>;
export type StoryMechanicsState = z.output<typeof storyMechanicsStateSchema>;
export type StoryMechanicsStateDelta = z.output<typeof storyMechanicsStateDeltaSchema>;
export type StoryMechanicsRejectedChange = {
  readonly kind: string;
  readonly id: string;
  readonly reason: string;
};

export type CreateInitialStoryMechanicsStateInput = {
  readonly projectSettings: StoryProjectSettings;
  readonly sceneSetup: StoryScenePreparation;
};

export type ApplyStoryMechanicsDeltaInput = {
  readonly state: StoryMechanicsState;
  readonly delta: StoryMechanicsStateDelta;
};

export type ApplyStoryMechanicsDeltaResult = {
  readonly state: StoryMechanicsState;
  readonly appliedDelta: StoryMechanicsStateDelta;
  readonly rejectedChanges: StoryMechanicsRejectedChange[];
};

export function createInitialStoryMechanicsState(
  input: CreateInitialStoryMechanicsStateInput,
): StoryMechanicsState {
  const stats = input.projectSettings.mechanics.stats.map((stat) => {
    const stateStat: StoryMechanicsStatState = {
      id: stat.id,
      label: stat.label,
      min: stat.min,
      max: stat.max,
      value: clamp(stat.value, stat.min, stat.max),
      ...(stat.note !== undefined ? { note: stat.note } : {}),
    };

    return stateStat;
  });

  return storyMechanicsStateSchema.parse({
    version: 1,
    stats,
    flags: {},
    scene: {
      location: input.sceneSetup.location,
      participants: [...input.sceneSetup.participants],
      timeBlock: null,
      toneTags: [],
      objective:
        input.sceneSetup.openingSituation.length > 0 ? input.sceneSetup.openingSituation : null,
    },
  });
}

export function applyStoryMechanicsDelta(
  input: ApplyStoryMechanicsDeltaInput,
): ApplyStoryMechanicsDeltaResult {
  const state = storyMechanicsStateSchema.parse(input.state);
  const delta = storyMechanicsStateDeltaSchema.parse(input.delta);
  const rejectedChanges: StoryMechanicsRejectedChange[] = [];
  const statIds = new Set(state.stats.map((stat) => stat.id));
  const appliedStatDeltas: StoryMechanicsStateDelta['stats'] = [];

  const nextStats = state.stats.map((stat) => ({ ...stat }));

  for (const statDelta of delta.stats) {
    if (!statIds.has(statDelta.id)) {
      rejectedChanges.push({
        kind: 'stat',
        id: statDelta.id,
        reason: 'Unknown stat id.',
      });
      continue;
    }

    const stat = nextStats.find((candidate) => candidate.id === statDelta.id);
    if (stat === undefined) {
      continue;
    }

    const nextValue = statDelta.value ?? stat.value + (statDelta.delta ?? 0);
    stat.value = clamp(nextValue, stat.min, stat.max);
    appliedStatDeltas.push(statDelta);
  }

  const nextFlags = { ...state.flags };
  for (const flagDelta of delta.flags) {
    nextFlags[flagDelta.id] = flagDelta.value;
  }

  const nextState = storyMechanicsStateSchema.parse({
    ...state,
    stats: nextStats,
    flags: nextFlags,
    scene: mergeStorySceneState(state.scene, delta.scene),
  });

  return {
    state: nextState,
    appliedDelta: {
      ...delta,
      stats: appliedStatDeltas,
      flags: [...delta.flags],
      ...(delta.scene !== undefined ? { scene: { ...delta.scene } } : {}),
    },
    rejectedChanges,
  };
}

function mergeStorySceneState(
  scene: StoryMechanicsState['scene'],
  sceneDelta: StoryMechanicsStateDelta['scene'],
): StoryMechanicsState['scene'] {
  const next: StoryMechanicsState['scene'] = {
    ...scene,
    participants: [...scene.participants],
    toneTags: [...scene.toneTags],
    ...(scene.establishedFacts !== undefined
      ? { establishedFacts: [...scene.establishedFacts] }
      : {}),
    ...(scene.present !== undefined ? { present: [...scene.present] } : {}),
    ...(scene.objectStates !== undefined
      ? { objectStates: scene.objectStates.map((entry) => ({ ...entry })) }
      : {}),
    ...(scene.positions !== undefined
      ? { positions: scene.positions.map((entry) => ({ ...entry })) }
      : {}),
    ...(scene.openQuestions !== undefined
      ? { openQuestions: scene.openQuestions.map((entry) => ({ ...entry })) }
      : {}),
    ...(scene.beats !== undefined ? { beats: scene.beats.map((entry) => ({ ...entry })) } : {}),
  };

  if (sceneDelta === undefined) {
    return next;
  }

  if (sceneDelta.location !== undefined) {
    next.location = sceneDelta.location;
  }
  if (sceneDelta.timeBlock !== undefined) {
    next.timeBlock = sceneDelta.timeBlock;
  }
  if (sceneDelta.objective !== undefined) {
    next.objective = sceneDelta.objective;
  }
  if (sceneDelta.toneTags !== undefined) {
    next.toneTags = [...sceneDelta.toneTags];
  }
  if (sceneDelta.currentThread !== undefined) {
    next.currentThread = sceneDelta.currentThread;
  }
  if (sceneDelta.present !== undefined) {
    next.present = [...sceneDelta.present];
  }
  if (sceneDelta.establishedFacts !== undefined) {
    next.establishedFacts = mergeStoryEstablishedFacts(
      scene.establishedFacts ?? [],
      sceneDelta.establishedFacts,
    );
  }
  if (sceneDelta.objectStates !== undefined) {
    next.objectStates = upsertStorySceneEntries(
      scene.objectStates ?? [],
      sceneDelta.objectStates,
      (entry) => entry.id,
      MAX_STORY_SCENE_OBJECT_STATES,
    );
  }
  if (sceneDelta.positions !== undefined) {
    next.positions = upsertStorySceneEntries(
      scene.positions ?? [],
      sceneDelta.positions,
      (entry) => entry.entityId,
      MAX_STORY_SCENE_POSITIONS,
    );
  }
  if (sceneDelta.openQuestions !== undefined) {
    next.openQuestions = upsertStorySceneEntries(
      scene.openQuestions ?? [],
      sceneDelta.openQuestions,
      (entry) => entry.id,
      MAX_STORY_SCENE_OPEN_QUESTIONS,
    );
  }
  if (sceneDelta.beats !== undefined) {
    next.beats = upsertStorySceneEntries(
      scene.beats ?? [],
      sceneDelta.beats,
      (entry) => entry.id,
      MAX_STORY_SCENE_BEATS,
    );
  }

  return next;
}

function upsertStorySceneEntries<T>(
  existing: readonly T[],
  additions: readonly T[],
  keyOf: (entry: T) => string,
  max: number,
): T[] {
  const byKey = new Map<string, T>();

  for (const entry of existing) {
    byKey.set(keyOf(entry), entry);
  }
  for (const entry of additions) {
    byKey.set(keyOf(entry), entry);
  }

  const merged = [...byKey.values()];

  return merged.length <= max ? merged : merged.slice(merged.length - max);
}

function mergeStoryEstablishedFacts(
  existing: readonly string[],
  additions: readonly string[],
): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];

  for (const fact of [...existing, ...additions]) {
    const trimmed = fact.trim();

    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }

    seen.add(trimmed);
    merged.push(trimmed);
  }

  return merged.length <= MAX_STORY_ESTABLISHED_FACTS
    ? merged
    : merged.slice(merged.length - MAX_STORY_ESTABLISHED_FACTS);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
