import {
  createEstimatedTokenizerRuntime,
  type TokenizerRuntime,
} from '@main/chat/tokenizer-runtime';
import { createId, nowIso } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { MessageRow } from '@main/db/schema';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { buildStoryCanonContext } from '@main/story/story-canon-context';
import type { StoryCanonSemanticRetriever } from '@main/story/story-canon-semantic-retriever';
import { assembleStoryRuntimeContextWithReport } from '@main/story/story-runtime-assembly';
import { storyMechanicsStateSchema } from '@shared/story-state';
import { type JsonValue } from '@shared/ipc';
import { z } from 'zod';
import {
  validatePreparedStoryScene,
  validatePreparedStorySceneEntityRefs,
} from './story-runtime-context';
import {
  projectStoryMessageForPublicTranscript,
  projectStoryMessagesForPublicTranscript,
} from './story-message-projection';
import {
  loadPreparedStoryScene,
  loadProjectStoryEntities,
  mapStoryEntityRefs,
  resolveStoryResponsePlan,
  resolveTokenizerProfile,
} from './story-runtime-setup';
import {
  buildStoryRuntimeProfileContext,
  collectStoryProfileContextSceneEntityIds,
  loadStoryRuntimeProfileFields,
} from './story-runtime-profile-context';
import { loadOrCreateCurrentStoryStateSnapshot } from './story-runtime-state';

export type StoryGeneratedChoiceDto = {
  readonly id: string;
  readonly label: string;
  readonly actionText: string;
  readonly tags: string[];
  readonly risk: string | null;
  readonly tone: string | null;
  readonly mechanicHooks: JsonValue;
  readonly rationale: string | null;
  readonly createdAt: string;
};

export type GenerateStoryChoicesInput = {
  readonly adapterRegistry: ProviderAdapterRegistry;
  readonly assistantMessageId: string;
  readonly projectId: string;
  readonly repositories: Repositories;
  readonly sessionId: string;
  readonly storyCanonSemanticRetriever?: StoryCanonSemanticRetriever;
  readonly tokenizerRuntime?: TokenizerRuntime;
};

export type GenerateStoryChoicesResult = {
  readonly assistantMessage: MessageRow;
  readonly choices: StoryGeneratedChoiceDto[];
};

const generatedStoryChoiceSchema = z.object({
  label: z.string().trim().min(1).max(120),
  actionText: z.string().trim().min(1).max(1200),
  tags: z.array(z.string().trim().min(1).max(80)).max(12).default([]),
  risk: z.string().trim().max(240).nullable().default(null),
  tone: z.string().trim().max(160).nullable().default(null),
  mechanicHooks: z.unknown().default({}),
  rationale: z.string().trim().max(1200).nullable().default(null),
});

const generatedStoryChoicesEnvelopeSchema = z.object({
  choices: z.array(generatedStoryChoiceSchema).min(1).max(6),
});

export async function generateStoryChoices(
  input: GenerateStoryChoicesInput,
): Promise<GenerateStoryChoicesResult> {
  const { project, session } = await loadPreparedStoryScene(input.repositories, {
    projectId: input.projectId,
    sessionId: input.sessionId,
  });
  const assistantMessage = await input.repositories.messages.getMessage(input.assistantMessageId);

  if (
    assistantMessage === null ||
    assistantMessage.project_id !== project.id ||
    assistantMessage.session_id !== session.id
  ) {
    throw new RangeError('Сообщение ассистента недоступно.');
  }

  if (assistantMessage.role !== 'assistant' || assistantMessage.status !== 'complete') {
    throw new RangeError('Варианты можно генерировать только для завершенного ответа.');
  }

  const recentMessages = await input.repositories.messages.listRecentMessages(session.id, 100);
  const publicRecentMessages = projectStoryMessagesForPublicTranscript(recentMessages);

  if (recentMessages.some((message) => message.order_index > assistantMessage.order_index)) {
    throw new RangeError('Варианты можно генерировать только для последнего ответа нарратора.');
  }

  const responsePlan = await resolveStoryResponsePlan(input.repositories, project, session);
  const { provider, chatModel } = responsePlan.modelSelection;
  const adapter = input.adapterRegistry.get(provider.kind);
  const providerSettings = decodeJson<JsonValue>(provider.settings_json);
  const preparedSceneContext = validatePreparedStoryScene({ project, session });

  // agencyMode=open → choicesPerTurn=0: вариантов не предлагаем вовсе и не тратим вызов модели.
  // Пишем пустой набор (а не просто выходим), чтобы «Обновить варианты» убрало ранее сгенерированные
  // варианты, если режим переключили после их создания. См. mapStoryParameterChoicesPerTurn в @shared/story-settings.
  if (preparedSceneContext.projectSettings.choicesPerTurn <= 0) {
    const clearedMetadata = readMessageMetadata(assistantMessage);
    const clearedAssistant = await input.repositories.messages.updateMessage({
      id: assistantMessage.id,
      metadata: mergeStoryChoicesMetadata(clearedMetadata, {
        sourceAssistantMessageId: assistantMessage.id,
        stateSnapshotId: resolveChoiceStateSnapshotId(clearedMetadata),
        generatedAt: nowIso(),
        rawText: '',
        choices: [],
      }),
    });

    return { assistantMessage: clearedAssistant, choices: [] };
  }

  const storyEntities = await loadProjectStoryEntities(input.repositories, project);
  const storyEntityRefs = mapStoryEntityRefs(storyEntities);

  validatePreparedStorySceneEntityRefs({
    sceneSetup: preparedSceneContext.sceneSetup,
    storyEntityRefs,
  });
  const storyProfileFields = await loadStoryRuntimeProfileFields({
    kindIds: storyEntities.map((entity) => entity.kind_id),
    projectId: project.id,
    repositories: input.repositories,
  });
  const storyProfileContext = buildStoryRuntimeProfileContext({
    entities: storyEntities,
    profileFields: storyProfileFields,
    sceneEntityIds: collectStoryProfileContextSceneEntityIds(preparedSceneContext.sceneSetup),
  });

  const stateSnapshot = await loadOrCreateCurrentStoryStateSnapshot({
    repositories: input.repositories,
    project,
    session,
    stateContext: preparedSceneContext,
  });
  const state = storyMechanicsStateSchema.parse(stateSnapshot.state_json);
  const tokenizerRuntime = input.tokenizerRuntime ?? createEstimatedTokenizerRuntime();
  const tokenizerProfile = resolveTokenizerProfile(chatModel);
  const storyCanonContext = await buildStoryCanonContext({
    repositories: input.repositories,
    project,
    session,
    entities: storyEntities,
    semanticQuery: buildChoiceStoryCanonSemanticQuery(publicRecentMessages, assistantMessage),
    ...(input.storyCanonSemanticRetriever === undefined
      ? {}
      : { semanticRetriever: input.storyCanonSemanticRetriever }),
  });
  const choicePromptMessage = {
    role: 'user',
    content: buildStoryChoiceGenerationPrompt({
      assistantMessage,
      choiceCount: preparedSceneContext.projectSettings.choicesPerTurn,
    }),
  } as const satisfies ProviderChatMessage;
  const context = await assembleStoryRuntimeContextWithReport({
    project,
    session,
    recentMessages: publicRecentMessages.slice(-50),
    selectedModelContextWindow: chatModel.context_window,
    tokenizerRuntime,
    tokenizerProfile,
    state,
    storyEntityRefs,
    storyProfileContext,
    storyCanonContextMessage: storyCanonContext.message,
    transientInstructionMessage: choicePromptMessage,
  });
  const rawText = await collectProviderText({
    adapter,
    providerId: provider.id,
    model: chatModel.provider_model_id,
    settings: providerSettings,
    messages: context.messages,
  });
  const choices = parseGeneratedStoryChoices(rawText, {
    choiceCount: preparedSceneContext.projectSettings.choicesPerTurn,
  });
  const createdAt = nowIso();
  const choiceDtos = choices.map((choice) => ({
    id: createId(),
    label: choice.label,
    actionText: choice.actionText,
    tags: choice.tags,
    risk: choice.risk,
    tone: choice.tone,
    mechanicHooks: normalizeChoiceMechanicHooks(choice.mechanicHooks),
    rationale: choice.rationale,
    createdAt,
  }));
  const metadata = readMessageMetadata(assistantMessage);
  const updatedAssistant = await input.repositories.messages.updateMessage({
    id: assistantMessage.id,
    metadata: mergeStoryChoicesMetadata(metadata, {
      sourceAssistantMessageId: assistantMessage.id,
      stateSnapshotId: resolveChoiceStateSnapshotId(metadata) ?? stateSnapshot.id,
      generatedAt: createdAt,
      rawText,
      choices: choiceDtos,
    }),
  });

  return {
    assistantMessage: updatedAssistant,
    choices: choiceDtos,
  };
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

function buildStoryChoiceGenerationPrompt(input: {
  readonly assistantMessage: MessageRow;
  readonly choiceCount: number;
}): string {
  const choiceCount = normalizeChoiceCount(input.choiceCount);

  return [
    'Сгенерируй варианты следующего действия игрока для интерактивной истории.',
    'Это отдельный служебный запрос: не продолжай прозу, не пересказывай сцену, не добавляй scene-state/debug в видимый текст.',
    `Верни строго JSON без markdown, формат: {"choices":[{"label":"...","actionText":"...","tags":["..."],"risk":null,"tone":"...","mechanicHooks":{},"rationale":"..."}]}.`,
    'mechanicHooks - legacy compatibility field: always return {} and do not encode stats, checks, success/failure, or hidden outcomes.',
    `Нужно ${choiceCount} вариантов. Варианты должны быть короткими, применимыми как действие игрока, и не детерминировать исход сцены.`,
    `sourceAssistantMessageId: ${input.assistantMessage.id}`,
    '',
    'Narrator prose:',
    input.assistantMessage.content,
  ].join('\n');
}

function parseGeneratedStoryChoices(
  rawText: string,
  input: { readonly choiceCount: number },
): z.output<typeof generatedStoryChoiceSchema>[] {
  const json = parseJsonObjectFromProviderText(rawText);
  const parsed = generatedStoryChoicesEnvelopeSchema.parse(json);
  const choiceCount = normalizeChoiceCount(input.choiceCount);

  return parsed.choices.slice(0, choiceCount);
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

  throw new RangeError('Модель не вернула корректный JSON с вариантами действий.');
}

function normalizeChoiceCount(value: number): number {
  if (!Number.isFinite(value)) {
    return 3;
  }

  return Math.min(Math.max(Math.floor(value), 1), 4);
}

function normalizeChoiceMechanicHooks(value: unknown): JsonValue {
  void value;

  return {};
}

function mergeStoryChoicesMetadata(
  metadata: Record<string, unknown>,
  choices: Record<string, unknown>,
): Record<string, unknown> {
  const story = isRecord(metadata.story) ? metadata.story : {};

  return {
    ...metadata,
    story: {
      ...story,
      choices,
    },
  };
}

function resolveChoiceStateSnapshotId(metadata: Record<string, unknown>): string | null {
  if (!isRecord(metadata.story) || !isRecord(metadata.story.mechanics)) {
    return null;
  }

  const stateAfterSnapshotId = metadata.story.mechanics.stateAfterSnapshotId;

  return typeof stateAfterSnapshotId === 'string' && stateAfterSnapshotId.length > 0
    ? stateAfterSnapshotId
    : null;
}

function readMessageMetadata(message: MessageRow): Record<string, unknown> {
  const metadata = decodeJson<unknown>(message.metadata_json);

  if (!isRecord(metadata)) {
    return {};
  }

  return metadata;
}

function buildChoiceStoryCanonSemanticQuery(
  recentMessages: readonly MessageRow[],
  assistantMessage: MessageRow,
): string {
  const previousUserMessage = [...recentMessages]
    .reverse()
    .find(
      (message) =>
        message.role === 'user' &&
        message.status === 'complete' &&
        message.order_index < assistantMessage.order_index,
    );

  return [
    previousUserMessage === undefined
      ? undefined
      : projectStoryMessageForPublicTranscript(previousUserMessage).content,
    assistantMessage.content,
  ]
    .filter(Boolean)
    .join('\n');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
