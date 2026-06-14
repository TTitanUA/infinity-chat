import { z } from 'zod';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { JsonValue } from '@main/db/schema';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type {
  StoryCompletionMemoryPromotion,
  StoryCompletionMemoryReflection,
} from '@shared/story-completion';
import type { StorySceneSessionSettings } from '@shared/story-settings';
import type { StorySceneCompletionCheckpointSummary } from './story-scene-completion';
import { loadStorySceneContext, resolveStoryResponsePlan } from './story-runtime-setup';

export type StorySceneMemoryReflectionRegeneratorInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly sessionTitle: string;
  readonly storySettings: StorySceneSessionSettings;
  readonly checkpointSummaries: readonly StorySceneCompletionCheckpointSummary[];
  readonly subject: StoryCompletionMemoryReflection['subject'];
  readonly topic: StoryCompletionMemoryReflection['topic'];
  readonly relation: StoryCompletionMemoryReflection['relation'];
  readonly action: StoryCompletionMemoryReflection['action'];
  readonly currentContent: string;
  readonly selectedExistingMemory: readonly StoryCompletionMemoryReflection['existingMemory'][number][];
  readonly candidatePromotions: readonly StoryCompletionMemoryPromotion[];
  readonly instructions?: string;
};

export type StorySceneMemoryReflectionRegeneratorResult = {
  readonly content: string;
  readonly rawText?: string;
};

export type StorySceneMemoryReflectionRegenerator = {
  readonly regenerate: (
    input: StorySceneMemoryReflectionRegeneratorInput,
  ) => Promise<StorySceneMemoryReflectionRegeneratorResult>;
};

const generatedMemoryReflectionSchema = z.string().trim().min(1).max(5000);

export function createStorySceneMemoryReflectionRegenerator(input: {
  readonly repositories: Repositories;
  readonly adapterRegistry: ProviderAdapterRegistry;
}): StorySceneMemoryReflectionRegenerator {
  return {
    async regenerate(request) {
      const { project, session } = await loadStorySceneContext(input.repositories, {
        projectId: request.projectId,
        sessionId: request.sessionId,
      });
      const responsePlan = await resolveStoryResponsePlan(input.repositories, project, session);
      const { provider, chatModel } = responsePlan.modelSelection;
      const adapter = input.adapterRegistry.get(provider.kind);
      const providerSettings = decodeJson<JsonValue>(provider.settings_json);
      const rawText = await collectProviderText({
        adapter,
        providerId: provider.id,
        model: chatModel.provider_model_id,
        settings: providerSettings,
        messages: buildStorySceneMemoryReflectionMessages(request),
      });

      return {
        content: parseStorySceneMemoryReflection(rawText),
        rawText,
      };
    },
  };
}

export function buildStorySceneMemoryReflectionMessages(
  input: StorySceneMemoryReflectionRegeneratorInput,
): readonly ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'Ты служебный помощник интерактивной истории.',
        'Твоя задача - переписать одну запись памяти для будущих сцен.',
        'Пиши только по-русски.',
        'Верни одну короткую консолидированную запись памяти обычным текстом.',
        'Не используй markdown, списки, кавычки, технические id и служебные пояснения.',
        'Не добавляй новых фактов. Если есть противоречие, предпочитай более позднюю сводку сцены.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: buildStorySceneMemoryReflectionPrompt(input),
    },
  ];
}

export function buildStorySceneMemoryReflectionPrompt(
  input: StorySceneMemoryReflectionRegeneratorInput,
): string {
  const candidateText =
    input.candidatePromotions.length === 0
      ? 'Кандидатов из сцены нет.'
      : input.candidatePromotions
          .map((candidate, index) => `${index + 1}. ${candidate.content}`)
          .join('\n');
  const existingText =
    input.selectedExistingMemory.length === 0
      ? 'Выбранной существующей памяти для замещения нет.'
      : input.selectedExistingMemory
          .map((memory, index) => `${index + 1}. ${memory.content}`)
          .join('\n');
  const checkpointText =
    input.checkpointSummaries.length === 0
      ? 'Сводок чекпоинтов нет.'
      : input.checkpointSummaries
          .map((checkpoint, index) => `${index + 1}. ${checkpoint.content}`)
          .join('\n');

  return [
    'Перегенерируй одну запись памяти.',
    'Нужна одна лаконичная фраза или короткое предложение для проектной памяти.',
    'Сохрани смысл темы и не меняй действие ревью; сейчас меняется только текст результата.',
    input.instructions === undefined || input.instructions.trim().length === 0
      ? null
      : `Дополнительная инструкция пользователя: ${input.instructions.trim()}`,
    '',
    `Сцена: ${input.sessionTitle}`,
    `Субъект памяти: ${input.subject.label}`,
    `Тема: ${input.topic}`,
    `Связь: ${formatMemoryReflectionRelationForPrompt(input.relation)}`,
    `Действие ревью: ${formatMemoryReflectionActionForPrompt(input.action)}`,
    '',
    'Текущий результат:',
    input.currentContent,
    '',
    'Выбранная существующая память:',
    existingText,
    '',
    'Кандидаты памяти из сцены:',
    candidateText,
    '',
    'Сводки чекпоинтов:',
    checkpointText,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function parseStorySceneMemoryReflection(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:text|markdown)?\s*([\s\S]*?)```/iu)?.[1]?.trim();
  const content = fenced ?? trimmed;

  return generatedMemoryReflectionSchema.parse(content);
}

export function buildFallbackStorySceneMemoryReflection(
  input: StorySceneMemoryReflectionRegeneratorInput,
): string {
  const selectedExisting = input.selectedExistingMemory.map((memory) => memory.content);
  const candidates = input.candidatePromotions.map((candidate) => candidate.content);
  const basis = [...candidates, ...selectedExisting, input.currentContent]
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .join(' ');
  const instruction = input.instructions?.trim();
  const content = [
    `${input.subject.label}: ${basis || input.currentContent}`,
    instruction === undefined || instruction.length === 0
      ? null
      : `Уточнение пользователя: ${instruction}`,
  ]
    .filter((line): line is string => line !== null)
    .join(' ');

  return generatedMemoryReflectionSchema.parse(content.slice(0, 5000));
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

function formatMemoryReflectionRelationForPrompt(
  relation: StoryCompletionMemoryReflection['relation'],
): string {
  switch (relation) {
    case 'new':
      return 'новая память';
    case 'duplicate':
      return 'дубликат';
    case 'refinement':
      return 'уточнение';
    case 'evolution':
      return 'развитие';
    case 'replacement':
      return 'замена';
    case 'conflict':
      return 'конфликт';
  }
}

function formatMemoryReflectionActionForPrompt(
  action: StoryCompletionMemoryReflection['action'],
): string {
  switch (action) {
    case 'create':
      return 'создать';
    case 'merge':
      return 'объединить';
    case 'keep-both':
      return 'оставить обе';
    case 'replace':
      return 'заменить';
    case 'reject':
      return 'не создавать';
  }
}
