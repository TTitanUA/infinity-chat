import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import { formatStoryEntityRef } from '@shared/story-entity-refs';
import type { StoryMechanicsState, StoryMechanicsStateDelta } from '@shared/story-state';
import { z } from 'zod';

export type StorySceneContinuityEntityRef = {
  readonly id: string;
  readonly kindId: string;
  readonly label: string;
  readonly name?: string | undefined;
  readonly refSlug: string;
};

export type ExtractStorySceneContinuityInput = {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly projectId: string;
  readonly sessionId: string;
  readonly currentState: StoryMechanicsState;
  readonly storyEntityRefs?: readonly StorySceneContinuityEntityRef[];
  readonly playerAction: string;
  readonly narratorProse: string;
};

const sceneContinuitySchema = z
  .object({
    location: z.string().trim().max(200).nullable().default(null),
    newFacts: z.array(z.string().trim().min(1).max(240)).max(8).default([]),
  })
  .strip();

export type StorySceneContinuityExtraction = z.output<typeof sceneContinuitySchema>;

export type ExtractStorySceneContinuityResult =
  | {
      readonly ok: true;
      readonly extraction: StorySceneContinuityExtraction;
      readonly rawText: string;
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly rawText: string;
    };

export async function extractStorySceneContinuity(
  input: ExtractStorySceneContinuityInput,
): Promise<ExtractStorySceneContinuityResult> {
  let rawText = '';

  try {
    const completion = await input.adapter.completeChat({
      providerId: input.providerId,
      model: input.model,
      settings: input.settings,
      messages: buildSceneContinuityPrompt(input),
      signal: new AbortController().signal,
    });
    rawText = completion.content;
  } catch (error) {
    return {
      ok: false,
      error: `Scene continuity extraction failed: ${formatErrorMessage(error)}`,
      rawText,
    };
  }

  let parsed: unknown;

  try {
    parsed = parseJsonObjectFromText(rawText);
  } catch (error) {
    return {
      ok: false,
      error: `Invalid scene continuity JSON: ${formatErrorMessage(error)}`,
      rawText,
    };
  }

  const result = sceneContinuitySchema.safeParse(parsed);

  if (!result.success) {
    return {
      ok: false,
      error: `Invalid scene continuity payload: ${result.error.message}`,
      rawText,
    };
  }

  return { ok: true, extraction: result.data, rawText };
}

/**
 * Turn an extraction into a minimal scene-only state delta, or null when the turn
 * did not change the live location and added no new established facts.
 */
export function buildStorySceneContinuityDelta(input: {
  readonly currentState: StoryMechanicsState;
  readonly extraction: StorySceneContinuityExtraction;
}): StoryMechanicsStateDelta | null {
  const scene: NonNullable<StoryMechanicsStateDelta['scene']> = {};

  const nextLocation = input.extraction.location?.trim() ?? '';

  if (nextLocation.length > 0 && nextLocation !== input.currentState.scene.location.trim()) {
    scene.location = nextLocation;
  }

  const existingFacts = new Set(
    (input.currentState.scene.establishedFacts ?? []).map((fact) => fact.trim()),
  );
  const freshFacts = input.extraction.newFacts
    .map((fact) => fact.trim())
    .filter((fact) => fact.length > 0 && !existingFacts.has(fact));

  if (freshFacts.length > 0) {
    scene.establishedFacts = freshFacts;
  }

  if (scene.location === undefined && scene.establishedFacts === undefined) {
    return null;
  }

  return {
    version: 1,
    stats: [],
    flags: [],
    scene,
    debug: { mechanicsUsed: ['scene-continuity'], rationale: '' },
  };
}

function buildSceneContinuityPrompt(input: ExtractStorySceneContinuityInput): ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'Ты следишь за непрерывностью сцены интерактивной истории.',
        'По действию игрока и прозе нарратора верни строго JSON без markdown.',
        'Все текстовые значения пиши на русском языке проекта; JSON-ключи оставляй как в схеме.',
        'location: верни новое место сцены, если персонажи переместились; если место не изменилось — верни null.',
        'newFacts: короткие установленные факты этого хода, важные для следующих ходов — перемещения, прошедшее время, заданные и уже полученные ответы, принятые решения, изменения состояния предметов и поз.',
        'Не пересказывай всю сцену и не добавляй фактов, которых нет в этом ходе. Не пиши прозу.',
        'Не повторяй факты, которые уже есть в списке текущих установленных фактов.',
        'Формат ответа: {"location":null,"newFacts":["..."]}.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `projectId: ${input.projectId}`,
        `sessionId: ${input.sessionId}`,
        `currentLocation: ${input.currentState.scene.location || 'none'}`,
        `participants: ${formatParticipants(input.currentState.scene.participants, input.storyEntityRefs)}`,
        '',
        'Текущие установленные факты:',
        formatFacts(input.currentState.scene.establishedFacts),
        '',
        'Действие игрока:',
        input.playerAction.trim().length > 0 ? input.playerAction : 'none',
        '',
        'Проза нарратора:',
        input.narratorProse,
      ].join('\n'),
    },
  ];
}

function formatParticipants(
  participantIds: readonly string[],
  storyEntityRefs: readonly StorySceneContinuityEntityRef[] | undefined,
): string {
  if (participantIds.length === 0) {
    return 'none';
  }

  const entityRefsById = new Map((storyEntityRefs ?? []).map((entity) => [entity.id, entity]));

  return participantIds
    .map((participantId) => {
      const entityRef = entityRefsById.get(participantId);

      return entityRef === undefined ? participantId : formatStoryEntityRef(entityRef);
    })
    .join(', ');
}

function formatFacts(facts: readonly string[] | undefined): string {
  if (facts === undefined || facts.length === 0) {
    return 'none';
  }

  return facts.map((fact) => `- ${fact}`).join('\n');
}

function parseJsonObjectFromText(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/iu)?.[1]?.trim();
  const firstBraceIndex = trimmed.indexOf('{');
  const lastBraceIndex = trimmed.lastIndexOf('}');
  const braced =
    firstBraceIndex >= 0 && lastBraceIndex > firstBraceIndex
      ? trimmed.slice(firstBraceIndex, lastBraceIndex + 1)
      : undefined;
  const candidates = [fenced, trimmed, braced].filter(
    (candidate): candidate is string => candidate !== undefined && candidate.length > 0,
  );

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Try the next extraction strategy.
    }
  }

  throw new Error('Scene continuity extractor did not return valid JSON.');
}

function formatErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return String(error);
}
