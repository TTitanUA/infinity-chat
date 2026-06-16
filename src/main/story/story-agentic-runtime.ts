import type { ProjectRow, SessionRow } from '@main/db/schema';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import type { StoryCharacterAgentIntent } from '@shared/story-character-agents';
import type { StoryAgenticInputSplit } from '@shared/story-agentic-input';
import type { StoryMechanicsState } from '@shared/story-state';
import type { StoryScenePreparation } from '@shared/story-settings';
import { formatStoryEntityRef } from '@shared/story-entity-refs';
import { z } from 'zod';
import type { StoryRuntimeEntityRef } from './story-runtime-context';

export type { StoryAgenticInputSplit } from '@shared/story-agentic-input';

export type StoryAgenticActor = {
  readonly entityId: string;
  readonly controller: 'player' | 'ai-personal';
  readonly roleLabel: string;
  readonly instructions: string;
};

// Compact episodic memory of the scene so far. Planner/composer are otherwise
// stateless across turns, which makes them re-propose already-played beats.
export type StoryAgenticRecentContext = {
  readonly previousBeat: string;
  readonly previousEventSummary: string;
  readonly recentTranscriptDigest: string;
};

export type StoryAgenticPlannerFrame = z.output<typeof storyAgenticPlannerFrameSchema>;
export type StoryAgenticComposerFrame = z.output<typeof storyAgenticComposerFrameSchema>;

export type StoryAgenticPipelineFrame = {
  readonly input: StoryAgenticInputSplit;
  readonly actors: readonly StoryAgenticActor[];
  readonly planner: StoryAgenticPlannerFrame;
  readonly composer: StoryAgenticComposerFrame;
  readonly storyProfileContext?: string | null;
};

export const storyAgenticPlannerFrameSchema = z
  .object({
    beat: z.string().trim().max(1200).default(''),
    focusActors: z.array(z.string().trim().min(1).max(160)).max(20).default([]),
    constraints: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
    tone: z.string().trim().max(500).default(''),
    orderHints: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
    rationale: z.string().trim().max(1200).nullable().default(null),
  })
  .strict();

export const storyAgenticComposerCharacterBeatSchema = z
  .object({
    actor: z.string().trim().min(1).max(160),
    outcome: z.string().trim().max(1000).default(''),
    line: z.string().trim().max(1200).nullable().default(null),
    visibleEmotion: z.string().trim().max(500).nullable().default(null),
  })
  .strict();

export const storyAgenticComposerFrameSchema = z
  .object({
    eventSummary: z.string().trim().max(2000).default(''),
    orderedEvents: z.array(z.string().trim().min(1).max(1000)).max(24).default([]),
    characterBeats: z.array(storyAgenticComposerCharacterBeatSchema).max(30).default([]),
    writerInstructions: z.array(z.string().trim().min(1).max(800)).max(20).default([]),
    unresolvedConflicts: z.array(z.string().trim().min(1).max(800)).max(12).default([]),
  })
  .strict();

export function hasStoryAgenticActors(sceneSetup: StoryScenePreparation): boolean {
  return readStoryAgenticActors(sceneSetup).length > 0;
}

export function readStoryAgenticActors(sceneSetup: StoryScenePreparation): StoryAgenticActor[] {
  const actors = (sceneSetup as { readonly actors?: unknown }).actors;

  if (!Array.isArray(actors)) {
    return [];
  }

  return actors
    .map((actor) => normalizeStoryAgenticActor(actor))
    .filter((actor): actor is StoryAgenticActor => actor !== null);
}

// Choose which personal actors get a full hidden agent pass this turn, based on
// the planner focus plus anyone the player directly addressed. Falls back to all
// candidates when the planner gives no usable focus, so a scene never goes quiet.
export function selectFocusedCharacterAgentEntityIds(input: {
  readonly actors: readonly StoryAgenticActor[];
  readonly focusActors: readonly string[];
  readonly playerAction: string;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
}): string[] {
  const candidates = input.actors
    .filter((actor) => actor.controller === 'ai-personal')
    .map((actor) => actor.entityId);

  // Nothing to gate when there is at most one personal actor.
  if (candidates.length <= 1) {
    return candidates;
  }

  const refIndex = new Map(input.storyEntityRefs.map((ref) => [ref.id, ref]));
  const focused = new Set<string>();

  for (const label of input.focusActors) {
    const entityId = resolveFocusActorEntityId(label, candidates, refIndex);

    if (entityId !== null) {
      focused.add(entityId);
    }
  }

  const playerActionLower = input.playerAction.toLowerCase();

  for (const entityId of candidates) {
    const ref = refIndex.get(entityId);

    if (ref !== undefined && entityMentionedInPlayerAction(playerActionLower, ref)) {
      focused.add(entityId);
    }
  }

  const result = candidates.filter((entityId) => focused.has(entityId));

  // Fallback: if the planner gave no usable focus, keep prior behavior (all).
  return result.length === 0 ? candidates : result;
}

function resolveFocusActorEntityId(
  label: string,
  candidates: readonly string[],
  refIndex: ReadonlyMap<string, StoryRuntimeEntityRef>,
): string | null {
  const needle = label.trim().toLowerCase();

  if (needle.length === 0) {
    return null;
  }

  for (const entityId of candidates) {
    const ref = refIndex.get(entityId);

    if (ref === undefined) {
      continue;
    }

    const refSlug = ref.refSlug.toLowerCase();
    const labelText = ref.label.toLowerCase();
    const nameText = ref.name?.toLowerCase();

    if (
      refSlug === needle ||
      labelText === needle ||
      nameText === needle ||
      needle.includes(refSlug)
    ) {
      return entityId;
    }
  }

  return null;
}

function entityMentionedInPlayerAction(
  playerActionLower: string,
  ref: StoryRuntimeEntityRef,
): boolean {
  if (playerActionLower.length === 0) {
    return false;
  }

  const mentions = [ref.label, ref.name].filter(
    (value): value is string => typeof value === 'string' && value.trim().length >= 3,
  );

  return mentions.some((value) => playerActionLower.includes(value.toLowerCase()));
}

export async function runStoryAgenticPlanner(input: {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly sceneSetup: StoryScenePreparation;
  readonly state: StoryMechanicsState;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly inputSplit: StoryAgenticInputSplit;
  readonly actors: readonly StoryAgenticActor[];
  readonly storyProfileContext?: string | null;
  readonly recentContext?: StoryAgenticRecentContext;
}): Promise<StoryAgenticPlannerFrame> {
  const rawText = await collectProviderText({
    adapter: input.adapter,
    providerId: input.providerId,
    model: input.model,
    settings: input.settings,
    messages: buildPlannerMessages(input),
  });

  return parsePlannerFrame(rawText, input);
}

export async function runStoryAgenticComposer(input: {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly sceneSetup: StoryScenePreparation;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly inputSplit: StoryAgenticInputSplit;
  readonly actors: readonly StoryAgenticActor[];
  readonly planner: StoryAgenticPlannerFrame;
  readonly characterAgentIntents: readonly StoryCharacterAgentIntent[];
  readonly storyProfileContext?: string | null;
  readonly recentContext?: StoryAgenticRecentContext;
}): Promise<StoryAgenticComposerFrame> {
  const rawText = await collectProviderText({
    adapter: input.adapter,
    providerId: input.providerId,
    model: input.model,
    settings: input.settings,
    messages: buildComposerMessages(input),
  });

  return parseComposerFrame(rawText, input);
}

export function buildStoryAgenticWriterInstruction(frame: StoryAgenticPipelineFrame): string {
  return [
    'Event frame сцены. Используй его как источник истины для следующего бита истории.',
    'Не выдумывай скрытые мотивации или важные факты сверх этого frame.',
    'Не превращай OOC/режиссерские заметки в реплику или действие персонажа.',
    'Считай playerSelfReport приватным самоотчетом персонажа игрока: это не видимое действие, реплика, повествование или OOC/режиссерская заметка.',
    'Не сбрасывай уже установленное состояние сцены (отложенные предметы, позы, расположение) — оно сохраняется между ходами.',
    'Не давай каждому присутствующему персонажу действие или реплику каждый ход; часть может оставаться на фоне. Избегай повтора жестов из недавних ходов.',
    '',
    `playerAction: ${frame.input.playerAction || 'none'}`,
    `playerSelfReport: ${frame.input.playerSelfReport || 'none'}`,
    `oocDirective: ${frame.input.oocDirective || 'none'}`,
    '',
    'Актёры:',
    ...frame.actors.map(formatAgenticActorLine),
    // Профиль-контекст не дублируем: он уже в системном промпте этого же вызова нарратора.
    '',
    'Планировщик:',
    `beat: ${frame.planner.beat || 'none'}`,
    `focusActors: ${formatList(frame.planner.focusActors)}`,
    `tone: ${frame.planner.tone || 'none'}`,
    `constraints: ${formatList(frame.planner.constraints)}`,
    `orderHints: ${formatList(frame.planner.orderHints)}`,
    '',
    'Композитор:',
    `eventSummary: ${frame.composer.eventSummary || 'none'}`,
    `orderedEvents: ${formatList(frame.composer.orderedEvents)}`,
    `characterBeats: ${formatCharacterBeats(frame.composer.characterBeats)}`,
    `writerInstructions: ${formatList(frame.composer.writerInstructions)}`,
    `unresolvedConflicts: ${formatList(frame.composer.unresolvedConflicts)}`,
  ].join('\n');
}

async function collectProviderText(input: {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly messages: readonly ProviderChatMessage[];
  readonly settings: JsonValue;
}): Promise<string> {
  const completion = await input.adapter.completeChat({
    providerId: input.providerId,
    model: input.model,
    messages: input.messages,
    settings: input.settings,
    signal: new AbortController().signal,
  });

  return completion.content;
}

function buildPlannerMessages(input: {
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly sceneSetup: StoryScenePreparation;
  readonly state: StoryMechanicsState;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly inputSplit: StoryAgenticInputSplit;
  readonly actors: readonly StoryAgenticActor[];
  readonly storyProfileContext?: string | null;
  readonly recentContext?: StoryAgenticRecentContext;
}): ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'запрос планировщика интерактивной сцены',
        'Ты планировщик интерактивной сцены. Не пиши прозу и не играй за персонажей.',
        'Сформируй короткий beat/focus/constraints/order frame для персональных агентов.',
        'Двигай сцену вперед: не предлагай бит, реплику или жест, который уже произошел в недавних ходах; уже совершенное действие развивай, а не повторяй.',
        'playerSelfReport — приватный самоотчет персонажа игрока: используй как внутреннее состояние персонажа, не как видимое действие, реплику, повествование или OOC.',
        'Верни строго JSON без markdown.',
        'JSON shape: {"beat":"...","focusActors":["..."],"constraints":["..."],"tone":"...","orderHints":["..."],"rationale":null}',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `projectId: ${input.project.id}`,
        `sessionId: ${input.session.id}`,
        `startLocation: ${input.sceneSetup.location} (начало сцены)`,
        `currentLocation: ${input.state.scene.location} (актуальная локация — важнее startLocation)`,
        `openingSituation: ${input.sceneSetup.openingSituation} (начало сцены)`,
        `possibleDevelopments: ${formatList(input.sceneSetup.possibleDevelopments)}`,
        `actors: ${formatActors(input.actors, input.storyEntityRefs)}`,
        `currentStats: ${input.state.stats.map((stat) => `${stat.id}=${stat.value}`).join('; ')}`,
        `establishedFacts: ${formatList(input.state.scene.establishedFacts ?? [])}`,
        ...formatStoryProfileContext(input.storyProfileContext),
        ...formatStoryAgenticRecentContext(input.recentContext),
        '',
        `playerAction: ${input.inputSplit.playerAction || 'none'}`,
        `playerSelfReport: ${input.inputSplit.playerSelfReport || 'none'}`,
        `oocDirective: ${input.inputSplit.oocDirective || 'none'}`,
      ].join('\n'),
    },
  ];
}

function buildComposerMessages(input: {
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly sceneSetup: StoryScenePreparation;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly inputSplit: StoryAgenticInputSplit;
  readonly actors: readonly StoryAgenticActor[];
  readonly planner: StoryAgenticPlannerFrame;
  readonly characterAgentIntents: readonly StoryCharacterAgentIntent[];
  readonly storyProfileContext?: string | null;
  readonly recentContext?: StoryAgenticRecentContext;
}): ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'запрос компоновщика интерактивной сцены',
        'Ты компоновщик событий интерактивной сцены. Не пиши финальную прозу.',
        'Сведи действие игрока, приватный самоотчет персонажа игрока, OOC-директиву, план и ответы персональных агентов в event frame.',
        'playerSelfReport — приватный самоотчет персонажа игрока: используй как внутреннее состояние персонажа, не как видимое действие, реплику, повествование или OOC.',
        'OOC влияет на направление сцены, но не является действием персонажа.',
        'Не выдавай персонажу действие или жест, которые он уже совершил в недавних ходах. Уже установленное состояние объектов и поз считается сохраненным. Если у персонажа нет нового осмысленного действия, не добавляй ему филлерный бит в characterBeats.',
        'Верни строго JSON без markdown.',
        'JSON shape: {"eventSummary":"...","orderedEvents":["..."],"characterBeats":[{"actor":"...","outcome":"...","line":null,"visibleEmotion":null}],"writerInstructions":["..."],"unresolvedConflicts":[]}',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `projectId: ${input.project.id}`,
        `sessionId: ${input.session.id}`,
        `location: ${input.sceneSetup.location}`,
        `actors: ${formatActors(input.actors, input.storyEntityRefs)}`,
        ...formatStoryProfileContext(input.storyProfileContext),
        ...formatStoryAgenticRecentContext(input.recentContext),
        '',
        `playerAction: ${input.inputSplit.playerAction || 'none'}`,
        `playerSelfReport: ${input.inputSplit.playerSelfReport || 'none'}`,
        `oocDirective: ${input.inputSplit.oocDirective || 'none'}`,
        '',
        'Planner frame:',
        JSON.stringify(input.planner),
        '',
        'Personal agent outputs:',
        JSON.stringify(input.characterAgentIntents),
      ].join('\n'),
    },
  ];
}

function parsePlannerFrame(
  rawText: string,
  input: { readonly inputSplit: StoryAgenticInputSplit },
): StoryAgenticPlannerFrame {
  const parsed = storyAgenticPlannerFrameSchema.safeParse(parseJsonObjectFromProviderText(rawText));

  if (parsed.success) {
    return parsed.data;
  }

  return storyAgenticPlannerFrameSchema.parse({
    beat: getInputFallback(input.inputSplit) || 'continue scene',
    constraints: ['planner JSON parse failed; keep scene consistent'],
    tone: '',
    orderHints: [],
    focusActors: [],
    rationale: null,
  });
}

function parseComposerFrame(
  rawText: string,
  input: {
    readonly inputSplit: StoryAgenticInputSplit;
    readonly characterAgentIntents: readonly StoryCharacterAgentIntent[];
  },
): StoryAgenticComposerFrame {
  const parsed = storyAgenticComposerFrameSchema.safeParse(
    parseJsonObjectFromProviderText(rawText),
  );

  if (parsed.success) {
    return parsed.data;
  }

  return storyAgenticComposerFrameSchema.parse({
    eventSummary: getInputFallback(input.inputSplit) || 'The scene continues.',
    orderedEvents: [
      getInputFallback(input.inputSplit),
      ...input.characterAgentIntents.map((intent) => intent.publicIntent || intent.action || ''),
    ].filter((entry) => entry.trim().length > 0),
    characterBeats: input.characterAgentIntents.map((intent) => ({
      actor: intent.displayName,
      outcome: intent.publicIntent || intent.action || '',
      line: intent.speech,
      visibleEmotion: intent.visibleEmotion,
    })),
    writerInstructions: ['composer JSON parse failed; render only observable events'],
    unresolvedConflicts: [],
  });
}

function getInputFallback(inputSplit: StoryAgenticInputSplit): string {
  return inputSplit.playerAction || inputSplit.playerSelfReport || inputSplit.oocDirective;
}

function parseJsonObjectFromProviderText(rawText: string): unknown {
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

  return {};
}

function normalizeStoryAgenticActor(value: unknown): StoryAgenticActor | null {
  if (!isRecord(value)) {
    return null;
  }

  const entityId = getString(value.entityId);
  const controller = value.controller;

  if (entityId.length === 0 || (controller !== 'player' && controller !== 'ai-personal')) {
    return null;
  }

  return {
    entityId,
    controller,
    roleLabel: getString(value.roleLabel),
    instructions: getString(value.instructions),
  };
}

function formatActors(
  actors: readonly StoryAgenticActor[],
  storyEntityRefs: readonly StoryRuntimeEntityRef[],
): string {
  if (actors.length === 0) {
    return 'none';
  }

  const refIndex = new Map(storyEntityRefs.map((ref) => [ref.id, ref]));

  return actors
    .map((actor) => {
      const ref = refIndex.get(actor.entityId);
      const label = ref === undefined ? actor.entityId : formatStoryEntityRef(ref);

      return `${label}: controller=${actor.controller}${
        actor.roleLabel ? `, role=${actor.roleLabel}` : ''
      }${actor.instructions ? `, instructions=${actor.instructions}` : ''}`;
    })
    .join('; ');
}

function formatAgenticActorLine(actor: StoryAgenticActor): string {
  return `${actor.entityId}: controller=${actor.controller}${
    actor.roleLabel ? `, role=${actor.roleLabel}` : ''
  }${actor.instructions ? `, instructions=${actor.instructions}` : ''}`;
}

function formatStoryProfileContext(context: string | null | undefined): string[] {
  const trimmed = context?.trim();

  return trimmed === undefined || trimmed.length === 0 ? [] : ['', trimmed];
}

function formatStoryAgenticRecentContext(
  recentContext: StoryAgenticRecentContext | undefined,
): string[] {
  if (recentContext === undefined) {
    return [];
  }

  const hasAny =
    recentContext.previousBeat.trim().length > 0 ||
    recentContext.previousEventSummary.trim().length > 0 ||
    recentContext.recentTranscriptDigest.trim().length > 0;

  if (!hasAny) {
    return [];
  }

  return [
    '',
    'Что уже произошло в сцене (не повторяй уже сыгранное, развивай дальше):',
    `previousBeat: ${recentContext.previousBeat || 'none'}`,
    `previousEventSummary: ${recentContext.previousEventSummary || 'none'}`,
    'recentTranscript:',
    recentContext.recentTranscriptDigest || 'none',
  ];
}

function formatList(values: readonly string[]): string {
  return values.length === 0 ? 'none' : values.join(' | ');
}

function formatCharacterBeats(
  beats: readonly z.output<typeof storyAgenticComposerCharacterBeatSchema>[],
): string {
  if (beats.length === 0) {
    return 'none';
  }

  return beats
    .map(
      (beat) =>
        `${beat.actor}: ${beat.outcome || 'no explicit outcome'}${
          beat.line ? `; line=${beat.line}` : ''
        }${beat.visibleEmotion ? `; visibleEmotion=${beat.visibleEmotion}` : ''}`,
    )
    .join(' | ');
}

function getString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
