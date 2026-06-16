import { z } from 'zod';
import type { StoryProjectSettings, StoryScenePreparation } from './story-settings';

const storyFlagValueSchema = z.union([z.boolean(), z.string(), z.number()]);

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
  })
  .strict();

export const MAX_STORY_ESTABLISHED_FACTS = 24;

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
  if (sceneDelta.establishedFacts !== undefined) {
    next.establishedFacts = mergeStoryEstablishedFacts(
      scene.establishedFacts ?? [],
      sceneDelta.establishedFacts,
    );
  }

  return next;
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
