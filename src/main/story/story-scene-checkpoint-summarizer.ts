import { z } from 'zod';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { JsonValue, MessageRow } from '@main/db/schema';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import { loadStorySceneContext, resolveStoryResponsePlan } from './story-runtime-setup';
import { projectStoryMessageForMemoryVisible } from './story-message-projection';

export type StorySceneCheckpointSummarizerInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly messages: readonly MessageRow[];
  readonly instructions?: string;
};

export type StorySceneCheckpointSummarizerResult = {
  readonly content: string;
  readonly rawText?: string;
};

export type StorySceneCheckpointSummarizer = {
  readonly summarize: (
    input: StorySceneCheckpointSummarizerInput,
  ) => Promise<StorySceneCheckpointSummarizerResult>;
};

const checkpointEnvelopeSchema = z
  .object({
    summary: z.string().trim().min(1).max(5000),
  })
  .strict();

export function createStorySceneCheckpointSummarizer(input: {
  readonly repositories: Repositories;
  readonly adapterRegistry: ProviderAdapterRegistry;
}): StorySceneCheckpointSummarizer {
  return {
    async summarize(request) {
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
        messages: buildStorySceneCheckpointMessages(request),
      });

      return {
        content: parseStorySceneCheckpointSummary(rawText),
        rawText,
      };
    },
  };
}

export function buildStorySceneCheckpointMessages(
  input: StorySceneCheckpointSummarizerInput,
): readonly ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'Ты служебный помощник интерактивной истории.',
        'Твоя задача - сделать краткую проверяемую сводку уже зафиксированных ходов сцены.',
        'Пиши только по-русски. Не используй английские служебные подписи, термины UI, markdown и кодовые блоки.',
        'Не продолжай прозу и не добавляй новые факты.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: buildStorySceneCheckpointPrompt(input),
    },
  ];
}

export function buildStorySceneCheckpointPrompt(
  input: StorySceneCheckpointSummarizerInput,
): string {
  const transcript = input.messages
    .map((message) => {
      const projectedMessage = projectStoryMessageForMemoryVisible(message);

      return `${projectedMessage.role === 'user' ? 'Игрок' : 'Нарратор'}: ${
        projectedMessage.content
      }`;
    })
    .join('\n\n');

  return [
    'Сожми следующий закрытый фрагмент сцены в 4-8 коротких предложений.',
    'Сводка должна помочь позже завершить сцену без перечитывания всей прозы.',
    'Сохрани: действия игрока, ответ нарратора, важные изменения отношений/настроения, новые факты сцены.',
    'Не используй местоимения без понятного референта, если можно назвать персонажа по имени или роли из текста.',
    'Верни строго JSON без markdown: {"summary":"..."}',
    input.instructions === undefined || input.instructions.trim().length === 0
      ? null
      : `Дополнительная инструкция пользователя: ${input.instructions.trim()}`,
    '',
    'Фрагмент сцены:',
    transcript,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function parseStorySceneCheckpointSummary(rawText: string): string {
  const parsed = checkpointEnvelopeSchema.parse(parseJsonObjectFromProviderText(rawText));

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

  throw new RangeError('Модель не вернула корректный JSON со сводкой сцены.');
}
