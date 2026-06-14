import { z } from 'zod';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { JsonValue } from '@main/db/schema';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { StorySceneSessionSettings } from '@shared/story-settings';
import type { StorySceneCompletionCheckpointSummary } from './story-scene-completion';
import { loadStorySceneContext, resolveStoryResponsePlan } from './story-runtime-setup';

export type StorySceneCompletionSummaryRegeneratorInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly sessionTitle: string;
  readonly storySettings: StorySceneSessionSettings;
  readonly checkpointSummaries: readonly StorySceneCompletionCheckpointSummary[];
  readonly instructions?: string;
};

export type StorySceneCompletionSummaryRegeneratorResult = {
  readonly content: string;
  readonly rawText?: string;
};

export type StorySceneCompletionSummaryRegenerator = {
  readonly regenerate: (
    input: StorySceneCompletionSummaryRegeneratorInput,
  ) => Promise<StorySceneCompletionSummaryRegeneratorResult>;
};

const completionSummaryEnvelopeSchema = z
  .object({
    summary: z.string().trim().min(1).max(5000),
  })
  .strict();

export function createStorySceneCompletionSummaryRegenerator(input: {
  readonly repositories: Repositories;
  readonly adapterRegistry: ProviderAdapterRegistry;
}): StorySceneCompletionSummaryRegenerator {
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
        messages: buildStorySceneCompletionSummaryMessages(request),
      });

      return {
        content: parseStorySceneCompletionSummary(rawText),
        rawText,
      };
    },
  };
}

export function buildStorySceneCompletionSummaryMessages(
  input: StorySceneCompletionSummaryRegeneratorInput,
): readonly ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'Ты служебный помощник интерактивной истории.',
        'Твоя задача - собрать короткий финальный итог завершенной сцены для будущего канона.',
        'Пиши только по-русски. Не используй английские служебные подписи, markdown и кодовые блоки.',
        'Не копируй сводки чекпоинтов целиком и не пересказывай сцену по ходам.',
        'Не добавляй новых фактов. Если есть противоречие, предпочитай более позднюю или явно исправленную сводку.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: buildStorySceneCompletionSummaryPrompt(input),
    },
  ];
}

export function buildStorySceneCompletionSummaryPrompt(
  input: StorySceneCompletionSummaryRegeneratorInput,
): string {
  const setup = input.storySettings.sceneSetup;
  const checkpointText =
    input.checkpointSummaries.length === 0
      ? 'Сводок чекпоинтов нет. Сделай краткий итог только из данных сцены, без выдумывания.'
      : input.checkpointSummaries
          .map((checkpoint, index) => `${index + 1}. ${checkpoint.content}`)
          .join('\n');

  return [
    'Собери финальный итог сцены в 3-6 коротких предложений.',
    'Итог должен отвечать на вопросы: где закончилась сцена, что изменилось в ситуации, отношениях или знаниях персонажей, что важно помнить дальше.',
    'Не включай технические id, refSlug, слово "чекпоинт" и служебные рассуждения.',
    'Верни строго JSON без markdown: {"summary":"..."}',
    input.instructions === undefined || input.instructions.trim().length === 0
      ? null
      : `Дополнительная инструкция пользователя: ${input.instructions.trim()}`,
    '',
    `Название сцены: ${input.sessionTitle}`,
    setup?.location ? `Место: ${setup.location}` : null,
    setup?.openingSituation ? `Начальная ситуация: ${setup.openingSituation}` : null,
    '',
    'Проверенные сводки чекпоинтов:',
    checkpointText,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function parseStorySceneCompletionSummary(rawText: string): string {
  const parsed = completionSummaryEnvelopeSchema.parse(parseJsonObjectFromProviderText(rawText));

  return parsed.summary;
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

  throw new RangeError('Модель не вернула корректный JSON с итогом сцены.');
}
