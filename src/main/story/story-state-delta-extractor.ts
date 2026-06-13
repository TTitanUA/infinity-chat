import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import { formatStoryEntityRef } from '@shared/story-entity-refs';
import {
  storyMechanicsStateDeltaSchema,
  type StoryMechanicsState,
  type StoryMechanicsStateDelta,
} from '@shared/story-state';

export type ExtractStoryStateDeltaInput = {
  readonly adapter: ProviderAdapter;
  readonly projectId: string;
  readonly sessionId: string;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly currentState: StoryMechanicsState;
  readonly storyEntityRefs?: readonly StoryMechanicsEntityRef[];
  readonly userAction: string;
  readonly narratorProse: string;
};

type StoryMechanicsEntityRef = {
  readonly id: string;
  readonly kindId: string;
  readonly label: string;
  readonly name?: string;
  readonly refSlug: string;
};

export type ExtractStoryStateDeltaResult =
  | {
      readonly ok: true;
      readonly delta: StoryMechanicsStateDelta;
      readonly rawText: string;
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly rawText: string;
    };

export async function extractStoryStateDelta(
  input: ExtractStoryStateDeltaInput,
): Promise<ExtractStoryStateDeltaResult> {
  let rawText = '';

  try {
    const completion = await input.adapter.completeChat({
      providerId: input.providerId,
      model: input.model,
      settings: input.settings,
      messages: buildMechanicsPrompt(input),
      signal: new AbortController().signal,
    });
    rawText = completion.content;
  } catch (error) {
    return {
      ok: false,
      error: `Provider extraction failed: ${formatErrorMessage(error)}`,
      rawText,
    };
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    return {
      ok: false,
      error: `Invalid JSON mechanics delta: ${formatErrorMessage(error)}`,
      rawText,
    };
  }

  const result = storyMechanicsStateDeltaSchema.safeParse(parsed);

  if (!result.success) {
    return {
      ok: false,
      error: `Invalid mechanics delta: ${result.error.message}`,
      rawText,
    };
  }

  return {
    ok: true,
    delta: result.data,
    rawText,
  };
}

function buildMechanicsPrompt(input: ExtractStoryStateDeltaInput): ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'You are a scene-state continuity extraction pass for an interactive story runtime.',
        'Return JSON only. Do not include prose, markdown, code fences, comments, or explanations.',
        'The JSON must validate against storyMechanicsStateDeltaSchema.',
        'Use this exact top-level shape: {"version":1,"stats":[],"flags":[],"scene":{},"debug":{"mechanicsUsed":[],"rationale":""}}.',
        'Only include small continuity changes supported by the user action and narrator prose.',
        'Do not resolve success, failure, contests, dice, skills, or game rules.',
        'Do not create social outcomes, relationship wins/losses, combat, inventory, quests, schedules, or world ticks.',
        'Use known stat ids from the current state. Unknown stat ids may be rejected by the runtime.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `projectId: ${input.projectId}`,
        `sessionId: ${input.sessionId}`,
        '',
        'Current state before turn JSON:',
        JSON.stringify(createProviderMechanicsState(input.currentState, input.storyEntityRefs)),
        '',
        'User action:',
        input.userAction,
        '',
        'Narrator prose:',
        input.narratorProse,
      ].join('\n'),
    },
  ];
}

function createProviderMechanicsState(
  state: StoryMechanicsState,
  storyEntityRefs: readonly StoryMechanicsEntityRef[] | undefined,
): StoryMechanicsState {
  if (storyEntityRefs === undefined) {
    return state;
  }

  const entityRefsById = new Map(storyEntityRefs.map((entity) => [entity.id, entity]));

  return {
    ...state,
    scene: {
      ...state.scene,
      participants: state.scene.participants.map((participantId) => {
        const entityRef = entityRefsById.get(participantId);

        return entityRef === undefined
          ? '[unknown story entity]'
          : formatStoryEntityRef(entityRef);
      }),
    },
  };
}

function formatErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return String(error);
}
