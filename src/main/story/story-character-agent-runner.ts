import { z } from 'zod';
import type { Repositories } from '@main/db/repositories';
import type { MessageRow, ProjectRow, SessionRow } from '@main/db/schema';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { StoryMechanicsState } from '@shared/story-state';
import type { StoryScenePreparation } from '@shared/story-settings';
import {
  storyCharacterAgentImageIntentSchema,
  storyCharacterAgentPsycheSignalSchema,
  storyCharacterAgentIntentSchema,
  type StoryCharacterAgentIntent,
} from '@shared/story-character-agents';
import { formatStoryEntityRef } from '@shared/story-entity-refs';
import type { JsonValue } from '@shared/ipc';
import { readStoryAgenticActors } from './story-agentic-runtime';
import { normalizeGeneratedCharacterAgentIntentJson } from './story-character-agent-intent-normalizer';
import {
  projectStoryMessageForPublicTranscript,
  projectStoryUserContentForPublicTranscript,
} from './story-message-projection';
import { buildStorySubjectiveContextByHolder } from './story-subjective-context';
import type { StoryRuntimeEntityRef } from './story-runtime-context';

export type StoryCharacterAgentRunDebug = StoryCharacterAgentIntent & {
  readonly runId: string;
  readonly refSlug: string;
};

export type RunStoryCharacterAgentsResult = {
  readonly intents: readonly StoryCharacterAgentIntent[];
  readonly debugRuns: readonly StoryCharacterAgentRunDebug[];
};

export type RunStoryCharacterAgentsInput = {
  readonly repositories: Repositories;
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly userMessage: MessageRow;
  readonly narratorAssistantMessageId: string;
  readonly turnRunId: string;
  readonly recentMessages: readonly MessageRow[];
  readonly sceneSetup: StoryScenePreparation;
  readonly state: StoryMechanicsState;
  readonly storyProfileContext?: string | null;
  readonly storyEntityRefs?: readonly StoryRuntimeEntityRef[];
};

const generatedIntentSchema = z.object({
  intent: z.string().trim().max(2000).default(''),
  line: z.string().trim().max(1200).nullable().default(null),
  feeling: z.string().trim().max(500).nullable().default(null),
  noticed: z.string().trim().max(1000).nullable().default(null),
  imageIntent: storyCharacterAgentImageIntentSchema.strip().nullable().default(null),
  psycheSignals: z.array(storyCharacterAgentPsycheSignalSchema.strip()).max(8).default([]),
  publicIntent: z.string().trim().max(2000).default(''),
  speech: z.string().trim().max(1200).nullable().default(null),
  action: z.string().trim().max(1200).nullable().default(null),
  visibleEmotion: z.string().trim().max(500).nullable().default(null),
  publicConstraints: z.array(z.string().trim().max(500)).max(20).default([]),
});

const PRIVATE_REDACTION = '[redacted]';

// Hidden character-agent passes are independent per actor, so run a bounded
// number concurrently instead of strictly one-at-a-time. Keep the cap small to
// stay friendly to provider rate limits on many-NPC scenes.
const MAX_CHARACTER_AGENT_CONCURRENCY = 4;

class SafeCharacterAgentError extends Error {}

export async function runStoryCharacterAgents(
  input: RunStoryCharacterAgentsInput,
): Promise<RunStoryCharacterAgentsResult> {
  const selectedAgentIds = selectStoryCharacterAgentEntityIds(input.sceneSetup);

  if (selectedAgentIds.length === 0) {
    return { intents: [], debugRuns: [] };
  }

  const storyEntityRefs = input.storyEntityRefs ?? [];
  const subjectiveRows = await input.repositories.storySubjective.listStatesForHolders({
    projectId: input.project.id,
    sessionId: input.session.id,
    holderEntityIds: selectedAgentIds,
  });
  const subjectiveContextBlocks = buildStorySubjectiveContextByHolder({
    holderEntityIds: selectedAgentIds,
    presentEntityIds: collectPresentSceneEntityIds(input.sceneSetup),
    rows: subjectiveRows,
    storyEntityRefs,
  });
  const agents = await input.repositories.storyCharacterAgents.listEnabledByEntityIds({
    projectId: input.project.id,
    entityIds: selectedAgentIds,
  });
  const order = new Map(selectedAgentIds.map((entityId, index) => [entityId, index]));
  const entityRefIndex = createStoryEntityRefIdIndex(storyEntityRefs);
  const orderedAgents = [...agents].sort(
    (left, right) => (order.get(left.entity_id) ?? 0) - (order.get(right.entity_id) ?? 0),
  );
  const runSingleCharacterAgent = async (
    agent: (typeof orderedAgents)[number],
  ): Promise<{
    readonly intent: StoryCharacterAgentIntent | null;
    readonly debugRun: StoryCharacterAgentRunDebug;
  }> => {
    const agentEntityRef = entityRefIndex.get(agent.entity_id);
    if (agentEntityRef === undefined) {
      throw new RangeError(
        `Unknown story entity id in character agent runtime: ${agent.entity_id}.`,
      );
    }

    const displayName = agent.display_name || agentEntityRef.label;
    const subjectiveContextBlock =
      subjectiveContextBlocks.get(agent.entity_id) ??
      'Субъективный контекст персонажа:\nnone';
    const subjectiveContextItems = countSubjectiveContextItems(subjectiveContextBlock);

    try {
      const rawText = await collectProviderText({
        adapter: input.adapter,
        providerId: input.providerId,
        model: input.model,
        settings: input.settings,
        messages: buildAgentMessages({
          agent: {
            entityRef: agentEntityRef,
            displayName,
            publicPersona: agent.public_persona,
            privateNotes: agent.private_notes,
            goals: stringifyJsonList(agent.goals_json),
            boundaries: stringifyJsonList(agent.boundaries_json),
            subjectiveContextBlock,
          },
          project: input.project,
          session: input.session,
          userMessage: input.userMessage,
          recentMessages: input.recentMessages,
          sceneSetup: input.sceneSetup,
          state: input.state,
          ...(input.storyProfileContext === undefined
            ? {}
            : { storyProfileContext: input.storyProfileContext }),
          entityRefIndex,
        }),
      });
      const intent = parseAgentIntent(rawText, {
        entityId: agent.entity_id,
        displayName,
        privateNotes: agent.private_notes,
        storyEntityRefs,
      });
      const run = await input.repositories.storyCharacterAgents.createRun({
        turnRunId: input.turnRunId,
        projectId: input.project.id,
        sessionId: input.session.id,
        agentId: agent.id,
        entityId: agent.entity_id,
        userMessageId: input.userMessage.id,
        narratorAssistantMessageId: input.narratorAssistantMessageId,
        status: 'ok',
        sanitizedIntent: intent,
        trace: { redacted: true, responseLength: rawText.length, subjectiveContextItems },
        error: null,
      });

      return { intent, debugRun: { runId: run.id, refSlug: agentEntityRef.refSlug, ...intent } };
    } catch (error) {
      const safeError = formatSafeErrorMessage(error);
      const intent = storyCharacterAgentIntentSchema.parse({
        entityId: agent.entity_id,
        displayName,
        status: 'error',
        publicIntent: '',
        error: safeError,
      });
      const run = await input.repositories.storyCharacterAgents.createRun({
        turnRunId: input.turnRunId,
        projectId: input.project.id,
        sessionId: input.session.id,
        agentId: agent.id,
        entityId: agent.entity_id,
        userMessageId: input.userMessage.id,
        narratorAssistantMessageId: input.narratorAssistantMessageId,
        status: 'error',
        sanitizedIntent: intent,
        trace: { redacted: true, subjectiveContextItems },
        error: { message: safeError },
      });

      return {
        intent: null,
        debugRun: { runId: run.id, refSlug: agentEntityRef.refSlug, ...intent },
      };
    }
  };
  // Run independent per-actor passes with bounded concurrency while keeping the
  // intents/debugRuns output in deterministic actor order.
  const settled = await mapWithConcurrency(
    orderedAgents,
    MAX_CHARACTER_AGENT_CONCURRENCY,
    runSingleCharacterAgent,
  );
  const intents: StoryCharacterAgentIntent[] = [];
  const debugRuns: StoryCharacterAgentRunDebug[] = [];

  for (const result of settled) {
    if (result.intent !== null) {
      intents.push(result.intent);
    }

    debugRuns.push(result.debugRun);
  }

  return { intents, debugRuns };
}

async function mapWithConcurrency<Item, Result>(
  items: readonly Item[],
  limit: number,
  task: (item: Item) => Promise<Result>,
): Promise<Result[]> {
  const results = new Array<Result>(items.length);
  let cursor = 0;
  const workerCount = Math.min(Math.max(1, limit), items.length);
  const runWorker = async (): Promise<void> => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      const item = items[index];
      if (item === undefined) {
        continue;
      }

      results[index] = await task(item);
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

  return results;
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

function buildAgentMessages(input: {
  readonly agent: {
    readonly entityRef: StoryRuntimeEntityRef | null;
    readonly displayName: string;
    readonly publicPersona: string;
    readonly privateNotes: string;
    readonly goals: readonly string[];
    readonly boundaries: readonly string[];
    readonly subjectiveContextBlock: string;
  };
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly userMessage: MessageRow;
  readonly recentMessages: readonly MessageRow[];
  readonly sceneSetup: StoryScenePreparation;
  readonly state: StoryMechanicsState;
  readonly storyProfileContext?: string | null;
  readonly entityRefIndex: ReadonlyMap<string, StoryRuntimeEntityRef>;
}): ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'запрос намерения агента персонажа',
        'Ты приватный агент отдельного персонажа. Верни только намерение персонажа для следующего хода нарратора.',
        'Не пиши прозу сцены. Не раскрывай приватные заметки в ответе. Ответ строго JSON без markdown.',
        'Все текстовые поля ответа JSON пиши на русском языке проекта; JSON-ключи остаются как в схеме.',
        'В psycheSignals.summary, evidence и rationale не оставляй безымянные местоимения про присутствующих персонажей: называй цель именем или refSlug.',
        'currentThought и drive остаются внутренними self/default слотами; если мысль или мотивация фактически описывает отношение к другому персонажу, дополнительно верни направленный sentiment, belief, phantom или desiredImage с targetEntityId этого персонажа.',
        'Не копируй английские технические подсказки в пользовательские текстовые поля.',
        'Используй psycheSignals только для заметных приватных внутренних сдвигов. Каждый сигнал — самоотчет этого персонажа, а не финальная проза.',
        'psycheSignals.targetEntityId должен быть известным id сущности сцены или null. Допустимые kind: sentiment, belief, phantom, desiredImage, currentThought, drive.',
        'Для drive-сигналов targetEntityId и stateKey будут нормализованы к self/default; используй их только для приватной устойчивой мотивации.',
        `agent.displayName: ${input.agent.displayName}`,
        `agent.entity: ${formatNullableStoryEntityRef(input.agent.entityRef)}`,
        `agent.publicPersona: ${input.agent.publicPersona || 'none'}`,
        `agent.privateNotes: ${input.agent.privateNotes || 'none'}`,
        `agent.goals: ${formatList(input.agent.goals)}`,
        `agent.boundaries: ${formatList(input.agent.boundaries)}`,
        '',
        'Правила субъективного контекста:',
        'currentThought — приватная подсказка намерения: используй ее для вывода намерения, но не раскрывай дословно в публичной прозе, пока персонаж не выберет видимое поведение или реплику.',
        'drive — приватный внутренний контекст: используй для устойчивой мотивации, намерения, сдержанности, выбора реплики/действия и будущего самоотчета, не раскрывая дословно.',
        'desiredImage и phantoms — состояние управления образом/восприятия: desiredImage — то, каким этот персонаж хочет казаться другим, а phantoms — то, что этот персонаж воспринимает или воображает о других.',
        'beliefs и sentiments субъективны и могут быть ошибочны; пусть влияют на поведение, но не считай их объективными фактами сцены.',
        'imageIntent.targetEntityId должен быть известным id присутствующей сущности сцены или null.',
        'imageIntent.aboutEntityId равен null для себя либо известному id присутствующей сущности сцены.',
        'Если цель/аудитория imageIntent неоднозначна, оставь imageIntent null, а не угадывай.',
        'Никогда не раскрывай приватный субъективный контекст, приватные заметки или скрытые подсказки прямо в публичных полях.',
        '',
        input.agent.subjectiveContextBlock,
        '',
        'Сцена:',
        `projectId: ${input.project.id}`,
        `sessionId: ${input.session.id}`,
        `startLocation: ${input.sceneSetup.location} (начало сцены)`,
        `currentLocation: ${input.state.scene.location} (актуальная локация — важнее startLocation)`,
        `participants: ${formatStoryEntityIdList(
          input.sceneSetup.participants,
          input.entityRefIndex,
        )}`,
        `openingSituation: ${input.sceneSetup.openingSituation} (начало сцены)`,
        `currentStats: ${input.state.stats.map((stat) => `${stat.id}=${stat.value}`).join('; ')}`,
        `establishedFacts: ${formatList(input.state.scene.establishedFacts ?? [])}`,
        ...formatStoryProfileContext(input.storyProfileContext),
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `Действие игрока: ${projectStoryUserContentForPublicTranscript(input.userMessage.content)}`,
        '',
        'Недавний публичный транскрипт:',
        formatRecentMessages(input.recentMessages),
        '',
        'Верни JSON такой формы:',
        '{"intent":"...","line":null,"action":null,"feeling":null,"noticed":null,"imageIntent":{"audience":"","targetEntityId":null,"about":"self","aboutEntityId":null,"desiredShift":"","method":""},"psycheSignals":[{"targetEntityId":null,"kind":"currentThought","stateKey":"default","summary":"...","evidence":[],"confidence":0.65,"polarity":0,"band":null,"rationale":""}],"publicIntent":"...","speech":null,"visibleEmotion":null,"publicConstraints":[]}',
      ].join('\n'),
    },
  ];
}

function parseAgentIntent(
  rawText: string,
  input: {
    readonly entityId: string;
    readonly displayName: string;
    readonly privateNotes: string;
    readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  },
): StoryCharacterAgentIntent {
  const json = parseJsonObjectFromProviderText(rawText);
  const generated = generatedIntentSchema.parse(
    normalizeGeneratedCharacterAgentIntentJson(json, {
      holderEntityId: input.entityId,
      holderDisplayName: input.displayName,
      entityRefs: input.storyEntityRefs,
    }),
  );
  const publicIntent = generated.publicIntent || generated.intent;
  const speech = generated.speech ?? generated.line;
  const visibleEmotion = generated.visibleEmotion ?? generated.feeling;

  return redactIntentPrivateFragments(
    storyCharacterAgentIntentSchema.parse({
      entityId: input.entityId,
      displayName: input.displayName,
      status: 'ok',
      ...generated,
      intent: generated.intent || publicIntent,
      line: generated.line ?? speech,
      feeling: generated.feeling ?? visibleEmotion,
      publicIntent,
      speech,
      visibleEmotion,
    }),
    input.privateNotes,
  );
}

function redactIntentPrivateFragments(
  intent: StoryCharacterAgentIntent,
  privateNotes: string,
): StoryCharacterAgentIntent {
  const fragments = collectPrivateFragments(privateNotes);

  if (fragments.length === 0) {
    return intent;
  }

  return storyCharacterAgentIntentSchema.parse({
    ...intent,
    intent: redactText(intent.intent, fragments),
    line: redactNullableText(intent.line, fragments),
    feeling: redactNullableText(intent.feeling, fragments),
    noticed: redactNullableText(intent.noticed, fragments),
    imageIntent: redactImageIntent(intent.imageIntent, fragments),
    psycheSignals: intent.psycheSignals.map((signal) => ({
      ...signal,
      summary: redactText(signal.summary, fragments),
      evidence: signal.evidence.map((entry) => redactText(entry, fragments)),
      rationale: redactText(signal.rationale, fragments),
    })),
    publicIntent: redactText(intent.publicIntent, fragments),
    speech: redactNullableText(intent.speech, fragments),
    action: redactNullableText(intent.action, fragments),
    visibleEmotion: redactNullableText(intent.visibleEmotion, fragments),
    publicConstraints: intent.publicConstraints.map((constraint) =>
      redactText(constraint, fragments),
    ),
  });
}

function redactImageIntent(
  imageIntent: StoryCharacterAgentIntent['imageIntent'],
  fragments: readonly string[],
): StoryCharacterAgentIntent['imageIntent'] {
  if (imageIntent === null) {
    return null;
  }

  return {
    audience: redactText(imageIntent.audience, fragments),
    targetEntityId: imageIntent.targetEntityId,
    about: redactText(imageIntent.about, fragments),
    aboutEntityId: imageIntent.aboutEntityId,
    desiredShift: redactText(imageIntent.desiredShift, fragments),
    method: redactText(imageIntent.method, fragments),
  };
}

function collectPrivateFragments(privateNotes: string): string[] {
  const trimmed = privateNotes.trim();

  if (trimmed.length === 0) {
    return [];
  }

  const fragments = new Set<string>();
  const candidates = [
    trimmed,
    ...trimmed.split(/[\r\n]+/u),
    ...trimmed.split(/[.!?;。！？；]+/u),
    ...(trimmed.match(/[\p{L}\p{N}_-]{8,}/gu) ?? []),
  ];

  for (const candidate of candidates) {
    const fragment = candidate.trim();

    if (fragment.length >= 8) {
      fragments.add(fragment);
    }
  }

  return [...fragments].sort((left, right) => right.length - left.length);
}

function redactNullableText(value: string | null, fragments: readonly string[]): string | null {
  return value === null ? null : redactText(value, fragments);
}

function redactText(value: string, fragments: readonly string[]): string {
  return fragments.reduce(
    (current, fragment) =>
      current.replace(new RegExp(escapeRegExp(fragment), 'giu'), PRIVATE_REDACTION),
    value,
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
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

  throw new SafeCharacterAgentError('Character agent did not return valid JSON.');
}

function stringifyJsonList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((entry): entry is string => typeof entry === 'string');
  }

  return [];
}

function formatRecentMessages(messages: readonly MessageRow[]): string {
  if (messages.length === 0) {
    return 'none';
  }

  return messages
    .slice(-16)
    .map((message) => {
      const projectedMessage = projectStoryMessageForPublicTranscript(message);

      return `${projectedMessage.role}: ${projectedMessage.content}`;
    })
    .join('\n');
}

function formatList(values: readonly string[]): string {
  return values.length === 0 ? 'none' : values.join(' | ');
}

function formatStoryProfileContext(context: string | null | undefined): string[] {
  const trimmed = context?.trim();

  return trimmed === undefined || trimmed.length === 0 ? [] : ['', trimmed];
}

function selectStoryCharacterAgentEntityIds(sceneSetup: StoryScenePreparation): string[] {
  const aiPersonalActors = readStoryAgenticActors(sceneSetup)
    .filter((actor) => actor.controller === 'ai-personal')
    .map((actor) => actor.entityId);

  if (aiPersonalActors.length > 0) {
    return aiPersonalActors;
  }

  return sceneSetup.npcAgents.filter((agent) => agent.enabled).map((agent) => agent.entityId);
}

function collectPresentSceneEntityIds(sceneSetup: StoryScenePreparation): string[] {
  return [
    ...new Set([
      ...sceneSetup.participants,
      ...readStoryAgenticActors(sceneSetup).map((actor) => actor.entityId),
    ]),
  ];
}

function countSubjectiveContextItems(block: string): number {
  return block.split('\n').filter((line) => line.startsWith('- ')).length;
}

function createStoryEntityRefIdIndex(
  refs: readonly StoryRuntimeEntityRef[],
): ReadonlyMap<string, StoryRuntimeEntityRef> {
  return new Map(refs.map((ref) => [ref.id, ref]));
}

function formatNullableStoryEntityRef(ref: StoryRuntimeEntityRef | null): string {
  if (ref === null) {
    throw new RangeError('Missing story entity ref in character agent prompt.');
  }

  return formatStoryEntityRef(ref);
}

function formatStoryEntityIdList(
  ids: readonly string[],
  entityRefIndex: ReadonlyMap<string, StoryRuntimeEntityRef>,
): string {
  return ids.length === 0
    ? 'none'
    : ids
        .map((id) => {
          const ref = entityRefIndex.get(id);

          if (ref === undefined) {
            throw new RangeError(`Unknown story entity id in character agent prompt: ${id}.`);
          }

          return formatStoryEntityRef(ref);
        })
        .join(', ');
}

function formatSafeErrorMessage(error: unknown): string {
  if (error instanceof SafeCharacterAgentError) {
    return error.message;
  }

  if (error instanceof z.ZodError) {
    return 'Character agent returned an invalid sanitized intent.';
  }

  return 'Character agent failed before producing a sanitized intent.';
}
