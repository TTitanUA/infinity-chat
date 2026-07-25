import { z } from 'zod';
import type { IpcResponse, JsonValue } from '@shared/ipc';
import { storyChoiceDtoSchema } from '@shared/ipc';
import {
  storySceneSessionSettingsSchema,
  type StorySceneSessionSettings,
} from '@shared/story-settings';
import {
  storySubjectiveKindSchema,
  storySubjectiveProposalStatusSchema,
  storySubjectiveSourceSchema,
} from '@shared/story-subjective';
import type { StoryCompletionGathering, StoryCompletionReviewPacket } from '@shared/story-completion';
import { storyCharacterAgentIntentSchema } from '@shared/story-character-intent';

export type StoryMessage = IpcResponse<'messages:listRecent'>[number];
export type StorySession = NonNullable<IpcResponse<'sessions:get'>>;
export type StoryChoice = IpcResponse<'storyRuntime:generateChoices'>['choices'][number];

export type StorySessionState = {
  readonly phase: StorySceneSessionSettings['phase'];
  readonly preparationRequired: boolean;
  readonly sceneSetup: StorySceneSessionSettings['sceneSetup'] | null;
  readonly isPlayable: boolean;
  readonly isReadOnly: boolean;
  // Посекционный сбор завершения (00plans/story-completion-gathering-plan.md): фаза 'completing' —
  // ходы и правки сцены заблокированы, но сцена не read-only в смысле «завершена» (выход — отмена
  // сбора назад в playing/ready, или финализация в completed).
  readonly isCompleting: boolean;
};

export type StoryMechanicsDebug = Record<string, unknown>;
export type StoryChoiceGenerationDebug = Record<string, unknown>;
export type StoryCharacterAgentsDebug = z.output<typeof storyCharacterAgentsDebugSchema>;
export type StoryAgenticDebug = Record<string, unknown>;
export type StoryNarrativeQualityDebug = z.output<typeof storyNarrativeQualityDebugSchema>;
export type StoryNarrativeQualitySignalId = StoryNarrativeQualityDebug['signals'][number]['id'];
export type StoryNarrativeQualitySummary = {
  readonly inspectedTurnCount: number;
  readonly warningTurnCount: number;
  readonly signalCounts: readonly {
    readonly id: StoryNarrativeQualitySignalId;
    readonly count: number;
  }[];
};
export type StorySubjectiveProposalDebugItem = z.output<
  typeof storySubjectiveProposalDebugItemSchema
>;
export type StorySubjectiveProposalsDebug = z.output<typeof storySubjectiveProposalsDebugSchema>;

export type SceneLengthSignals = {
  readonly assistantCharCount: number;
  readonly assistantWordCount: number;
  // Fix 3 (00plans/story-fixes-plan.md): счётчик считается по ЗАГРУЖЕННЫМ сообщениям. Если старые
  // страницы транскрипта ещё не подтянуты (Fix 4), реальные числа больше — помечаем счётчик нижней
  // границей («+»), чтобы он не врал недосчётом на длинных сценах.
  readonly isPartialCount: boolean;
  readonly durationMinutes: number;
  readonly stateDeltaCount: number;
  readonly status: 'neutral' | 'watch' | 'wrap';
  readonly targetUnit: 'turns' | 'words' | null;
  readonly targetValue: number | null;
  readonly userTurnCount: number;
};

const trimmedDebugStringSchema = z.string().trim().min(1);
const storyCurrentThoughtLifecycleSchema = z.enum([
  'cleared',
  'expired',
  'suppressed',
  'refocused',
]);

const storyCharacterAgentDebugRunSchema = storyCharacterAgentIntentSchema
  .partial()
  .extend({
    runId: trimmedDebugStringSchema,
    refSlug: trimmedDebugStringSchema,
    sanitizedIntent: storyCharacterAgentIntentSchema.optional(),
  })
  .passthrough();

const storyCharacterAgentsDebugSchema = z
  .object({
    runs: z.array(storyCharacterAgentDebugRunSchema),
  })
  .strict();

const storySubjectiveProposalDebugItemSchema = z
  .object({
    id: trimmedDebugStringSchema,
    holderEntityId: trimmedDebugStringSchema,
    targetEntityId: trimmedDebugStringSchema.nullable(),
    kind: storySubjectiveKindSchema,
    stateKey: trimmedDebugStringSchema.max(160),
    summary: trimmedDebugStringSchema,
    confidence: z.number().min(0).max(1),
    rationale: trimmedDebugStringSchema.max(2_000).optional(),
    source: storySubjectiveSourceSchema.default('extractor'),
    status: storySubjectiveProposalStatusSchema,
    currentThoughtLifecycle: storyCurrentThoughtLifecycleSchema.optional(),
  })
  .strict();

const storySubjectiveProposalQualityCountSchema = z.number().int().min(0);

const storySubjectiveProposalQualitySchema = z
  .object({
    input: storySubjectiveProposalQualityCountSchema,
    kept: storySubjectiveProposalQualityCountSchema,
    suppressed: z
      .object({
        confidence: storySubjectiveProposalQualityCountSchema,
        weak: storySubjectiveProposalQualityCountSchema,
        cap: storySubjectiveProposalQualityCountSchema,
      })
      .strict(),
    bySource: z
      .object({
        manual: storySubjectiveProposalQualityCountSchema,
        agent: storySubjectiveProposalQualityCountSchema,
        extractor: storySubjectiveProposalQualityCountSchema,
        system: storySubjectiveProposalQualityCountSchema,
      })
      .strict(),
    byKind: z.partialRecord(storySubjectiveKindSchema, storySubjectiveProposalQualityCountSchema),
  })
  .strict();

const storySubjectiveProposalsDebugSchema = z
  .object({
    status: z.enum(['ok', 'error', 'skipped']),
    items: z.array(storySubjectiveProposalDebugItemSchema),
    error: trimmedDebugStringSchema.max(1_000).optional(),
    quality: storySubjectiveProposalQualitySchema.optional(),
  })
  .strict();

const storyNarrativeQualitySignalSchema = z
  .object({
    id: z.enum(['too-short', 'chatty-assistant', 'meta-commentary', 'instruction-echo']),
    severity: z.enum(['info', 'warning']),
    message: trimmedDebugStringSchema,
  })
  .strict();

const storyNarrativeQualityDebugSchema = z
  .object({
    status: z.literal('warning'),
    signals: z.array(storyNarrativeQualitySignalSchema),
  })
  .strict();
const STORY_NARRATIVE_QUALITY_SUMMARY_LIMIT = 10;
const STORY_NARRATIVE_QUALITY_SIGNAL_ORDER: readonly StoryNarrativeQualitySignalId[] = [
  'too-short',
  'chatty-assistant',
  'meta-commentary',
  'instruction-echo',
];

export function getStorySessionState(session: StorySession): StorySessionState {
  const storySettings = parseStorySessionSettings(session.settings);
  const phase = storySettings?.phase ?? 'draft';
  const preparationRequired = storySettings?.preparationRequired ?? true;
  const isReadOnly = phase === 'completed';

  return {
    phase,
    preparationRequired,
    sceneSetup: storySettings?.sceneSetup ?? null,
    isPlayable:
      !isReadOnly && preparationRequired === false && (phase === 'ready' || phase === 'playing'),
    isReadOnly,
    isCompleting: phase === 'completing',
  };
}

export function getStoryCompletionReviewFromSession(
  session: StorySession,
): StoryCompletionReviewPacket | null {
  return parseStorySessionSettings(session.settings)?.completionReview ?? null;
}

// Посекционный сбор завершения: gathering едет в settings.story (sessions.get), существует только
// в фазе 'completing'. Экран завершения читает его отсюда, а не через отдельный RPC.
export function getStoryCompletionGatheringFromSession(
  session: StorySession,
): StoryCompletionGathering | null {
  return parseStorySessionSettings(session.settings)?.completionGathering ?? null;
}

export function getStoryChoicesFromMessage(message: StoryMessage): StoryChoice[] {
  const story = readRecord(readRecord(message.metadata).story);
  const choicesEnvelope = readRecord(story.choices);
  const parsed = storyChoiceDtoSchema.array().safeParse(choicesEnvelope.choices);

  return parsed.success ? parsed.data : [];
}

// B4/А1+А2: ambient-ход («сцена движется сама», advanceScene) персистит синтетическое user-сообщение
// с `turnKind:'autonomous'` и пустым публичным вводом. В транскрипте его НЕ рендерим как реплику
// игрока — вместо пузыря показываем тонкий разделитель «время идёт» (см. StorySessionTranscript).
export function isStoryAmbientTurnMessage(message: StoryMessage): boolean {
  if (message.role !== 'user') {
    return false;
  }

  const story = readRecord(readRecord(message.metadata).story);

  return story.turnKind === 'autonomous';
}

// B4/А3 (мягкая преэмпция): рассказчик-сообщение хода может нести `story.ambientNudge` — молчащего
// present-НПС с «кипящей» повесткой (застой цели/повисший вопрос). Клиент подсвечивает это на кнопке
// «переждать». Только метаданные (label + вид повода), приватного текста нет (firewall на сервере).
export type StoryAmbientNudge = {
  readonly entityId: string;
  readonly label: string;
  readonly reason: 'agenda' | 'question';
};

export function getStoryAmbientNudge(message: StoryMessage): StoryAmbientNudge | null {
  const story = readRecord(readRecord(message.metadata).story);
  const nudge = readRecord(story.ambientNudge);
  const entityId = typeof nudge.entityId === 'string' ? nudge.entityId.trim() : '';
  const label = typeof nudge.label === 'string' ? nudge.label.trim() : '';

  if (entityId.length === 0 || label.length === 0) {
    return null;
  }

  return { entityId, label, reason: nudge.reason === 'question' ? 'question' : 'agenda' };
}

export function getStoryMechanicsDebug(message: StoryMessage): StoryMechanicsDebug | null {
  const story = readRecord(readRecord(message.metadata).story);
  const mechanics = story.mechanics;

  return isRecord(mechanics) ? mechanics : null;
}

export function getStoryChoiceGenerationDebug(
  message: StoryMessage,
): StoryChoiceGenerationDebug | null {
  const story = readRecord(readRecord(message.metadata).story);
  const choicesEnvelope = story.choices;

  if (!isRecord(choicesEnvelope)) {
    return null;
  }

  return {
    ...choicesEnvelope,
    choices: getStoryChoicesFromMessage(message),
  };
}

export function getStoryCharacterAgentsDebug(
  message: StoryMessage,
): StoryCharacterAgentsDebug | null {
  const story = readRecord(readRecord(message.metadata).story);
  const characterAgents = story.characterAgents;

  if (!isRecord(characterAgents) || containsForbiddenPrivateFields(characterAgents)) {
    return null;
  }

  const parsed = storyCharacterAgentsDebugSchema.safeParse(characterAgents);

  return parsed.success ? parsed.data : null;
}

export function getStoryAgenticDebug(message: StoryMessage): StoryAgenticDebug | null {
  const story = readRecord(readRecord(message.metadata).story);
  const agentic = story.agentic;

  if (!isRecord(agentic) || containsForbiddenPrivateFields(agentic)) {
    return null;
  }

  return agentic;
}

export function getStorySubjectiveProposalsDebug(
  message: StoryMessage,
): StorySubjectiveProposalsDebug | null {
  const story = readRecord(readRecord(message.metadata).story);
  const subjectiveProposals = story.subjectiveProposals;

  if (!isRecord(subjectiveProposals) || containsForbiddenPrivateFields(subjectiveProposals)) {
    return null;
  }

  const parsed = storySubjectiveProposalsDebugSchema.safeParse(subjectiveProposals);

  return parsed.success ? parsed.data : null;
}

export function getStoryNarrativeQualityDebug(
  message: StoryMessage,
): StoryNarrativeQualityDebug | null {
  const story = readRecord(readRecord(message.metadata).story);
  const narrativeQuality = story.narrativeQuality;

  if (!isRecord(narrativeQuality) || containsForbiddenPrivateFields(narrativeQuality)) {
    return null;
  }

  const parsed = storyNarrativeQualityDebugSchema.safeParse(narrativeQuality);

  return parsed.success ? parsed.data : null;
}

export function getStoryNarrativeQualitySummary(
  messages: readonly StoryMessage[],
): StoryNarrativeQualitySummary {
  const recentAssistantTurns = messages
    .filter((message) => message.role === 'assistant' && message.status === 'complete')
    .sort((left, right) => left.orderIndex - right.orderIndex)
    .slice(-STORY_NARRATIVE_QUALITY_SUMMARY_LIMIT);
  const signalCounts = new Map<StoryNarrativeQualitySignalId, number>();
  let warningTurnCount = 0;

  for (const message of recentAssistantTurns) {
    const debug = getStoryNarrativeQualityDebug(message);

    if (debug === null) {
      continue;
    }

    warningTurnCount += 1;

    for (const signal of debug.signals) {
      signalCounts.set(signal.id, (signalCounts.get(signal.id) ?? 0) + 1);
    }
  }

  return {
    inspectedTurnCount: recentAssistantTurns.length,
    warningTurnCount,
    signalCounts: STORY_NARRATIVE_QUALITY_SIGNAL_ORDER.map((id) => ({
      id,
      count: signalCounts.get(id) ?? 0,
    })).filter((entry) => entry.count > 0),
  };
}

export function getSceneLengthSignals(
  messages: readonly StoryMessage[],
  session: StorySession,
  options?: { readonly hasMoreOlder?: boolean },
): SceneLengthSignals {
  const state = getStorySessionState(session);
  const target = state.sceneSetup?.softLengthTarget;
  const userTurnCount = messages.filter((message) => message.role === 'user').length;
  const assistantMessages = messages.filter((message) => message.role === 'assistant');
  const assistantText = assistantMessages.map((message) => message.content).join('\n');
  const assistantWordCount = countWords(assistantText);
  const targetValue = target?.value ?? null;
  const targetUnit = target?.unit ?? null;
  const currentValue =
    targetUnit === 'words' ? assistantWordCount : targetUnit === 'turns' ? userTurnCount : null;

  return {
    assistantCharCount: assistantText.length,
    assistantWordCount,
    durationMinutes: calculateDurationMinutes(messages),
    stateDeltaCount: assistantMessages.filter((message) => getStoryMechanicsDebug(message)?.deltaId)
      .length,
    isPartialCount: options?.hasMoreOlder ?? false,
    status: calculateLengthStatus({ currentValue, targetValue }),
    targetUnit,
    targetValue,
    userTurnCount,
  };
}

function parseStorySessionSettings(settings: JsonValue): StorySceneSessionSettings | null {
  if (!isRecord(settings) || !('story' in settings)) {
    return null;
  }

  const parsed = storySceneSessionSettingsSchema.safeParse(settings.story);

  return parsed.success ? parsed.data : null;
}

function countWords(text: string): number {
  return text.trim().split(/\s+/u).filter(Boolean).length;
}

function calculateLengthStatus(input: {
  readonly currentValue: number | null;
  readonly targetValue: number | null;
}): SceneLengthSignals['status'] {
  if (input.currentValue === null || input.targetValue === null || input.targetValue <= 0) {
    return 'neutral';
  }

  const ratio = input.currentValue / input.targetValue;

  if (ratio >= 1) {
    return 'wrap';
  }

  return ratio >= 0.75 ? 'watch' : 'neutral';
}

function calculateDurationMinutes(messages: readonly StoryMessage[]): number {
  const times = messages
    .map((message) => new Date(message.createdAt).getTime())
    .filter((time) => Number.isFinite(time));

  if (times.length < 2) {
    return 0;
  }

  return Math.max(0, Math.round((Math.max(...times) - Math.min(...times)) / 60000));
}

function readRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function containsForbiddenPrivateFields(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some(containsForbiddenPrivateFields);
  }

  if (!isRecord(value)) {
    return false;
  }

  for (const [key, entry] of Object.entries(value)) {
    if (isForbiddenPrivateDebugField(key)) {
      return true;
    }

    if (containsForbiddenPrivateFields(entry)) {
      return true;
    }
  }

  return false;
}

function isForbiddenPrivateDebugField(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/gu, '');

  return (
    normalized === 'private' ||
    normalized === 'privatenotes' ||
    normalized === 'privateprompt' ||
    normalized === 'privatereasoning' ||
    normalized === 'messages' ||
    normalized === 'trace' ||
    normalized.startsWith('raw') ||
    normalized.endsWith('raw') ||
    /^raw.*prompt$/u.test(normalized)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
