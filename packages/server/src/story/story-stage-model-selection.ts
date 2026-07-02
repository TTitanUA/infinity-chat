import type { Repositories } from '@main/db/repositories';
import { decodeJson } from '@main/db/json';
import type { ProjectAiChatSettingsRow } from '@main/db/schema';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderAdapter } from '@main/providers/types';
import type { TokenizerProfile } from '@main/chat/tokenizer-runtime';
import type { JsonValue } from '@shared/ipc';
import {
  buildStoryStageSamplingOverride,
  mergeStoryStageSamplingIntoSettings,
} from '@shared/story-stage-sampling';
import { recordStoryJournalSafely, type StoryRuntimeJournal } from './story-runtime-narrator-journal';
import { resolveTokenizerProfile } from './story-runtime-setup';

/**
 * Фактический вызов одной стадии хода v2 (Ф1 model roles): провайдер/модель/settings, которыми
 * стадия реально говорит — либо модель проекта (fallback), либо своя модель из строки
 * `project_ai_chat_settings`. Пайплайн и рассказчик используют это вместо разрозненных
 * providerId/model/settings, чтобы у каждой стадии могла быть своя пара провайдер+модель.
 */
export type StoryStageCall = {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  // Заполнено ТОЛЬКО когда резолвер реально резолвил СВОЮ модель стадии (не fallback): бюджет
  // контекста писателя (см. story-runtime-narrator-response) должен считаться по токенизатору ЭТОЙ
  // модели, а не проектной. Omit → вызывающий использует уже посчитанный профиль fallback-модели.
  readonly tokenizerProfile?: TokenizerProfile;
};

/**
 * Резолвит стадийный вызов по строке настроек (`project_ai_chat_settings`, может быть null — строки
 * ещё не создавали) поверх fallback-набора (модель проекта, уже с базовыми settings провайдера
 * проекта). Три исхода:
 * - строки нет → fallback как есть (полное наследование);
 * - строка есть, но модель не задана (provider/model null) → fallback + сэмплинг-оверлей строки;
 * - строка задаёт модель → своя пара провайдер+модель (если резолвится и валидна) + сэмплинг-оверлей
 *   строки поверх БАЗОВЫХ настроек ЭТОГО провайдера (не fallback.settings — они принадлежат другому
 *   провайдеру и могут быть несовместимы, напр. другой apiKey/baseUrl).
 *
 * Fail-soft: если провайдер/модель строки не резолвится (удалён, выключен, модель не chat-типа или
 * принадлежит другому провайдеру) — ход НЕ падает. Пишем best-effort запись в журнал и откатываемся
 * на fallback + сэмплинг-оверлей строки (протухшая модель не должна тушить сэмплинг-настройки автора).
 */
export async function resolveStoryStageCall(input: {
  readonly repositories: Pick<Repositories, 'providers'>;
  readonly adapterRegistry: ProviderAdapterRegistry;
  readonly journal?: StoryRuntimeJournal;
  readonly stageRow: ProjectAiChatSettingsRow | null;
  readonly fallback: StoryStageCall;
}): Promise<StoryStageCall> {
  const { stageRow } = input;

  if (stageRow === null) {
    return input.fallback;
  }

  const samplingOverride = buildStoryStageSamplingOverride({
    temperature: stageRow.temperature,
    topP: stageRow.top_p,
    settings: decodeJson<JsonValue>(stageRow.settings_json),
  });

  if (stageRow.provider_id === null || stageRow.chat_model_id === null) {
    return {
      ...input.fallback,
      settings: mergeStoryStageSamplingIntoSettings(input.fallback.settings, samplingOverride),
    };
  }

  const resolved = await resolveStoryStageProviderModel(input.repositories, {
    providerId: stageRow.provider_id,
    chatModelId: stageRow.chat_model_id,
  });

  if (resolved === null) {
    await recordStoryJournalSafely(input.journal, {
      level: 'warn',
      source: 'main',
      area: 'story',
      event: 'story.stage_model_selection.unavailable',
      message: 'Stage model selection is no longer available; falling back to the project model.',
      details: {
        chatKey: stageRow.chat_key,
        providerId: stageRow.provider_id,
        chatModelId: stageRow.chat_model_id,
      },
    });

    return {
      ...input.fallback,
      settings: mergeStoryStageSamplingIntoSettings(input.fallback.settings, samplingOverride),
    };
  }

  return {
    adapter: input.adapterRegistry.get(resolved.provider.kind),
    providerId: resolved.provider.id,
    model: resolved.chatModel.provider_model_id,
    settings: mergeStoryStageSamplingIntoSettings(
      decodeJson<JsonValue>(resolved.provider.settings_json),
      samplingOverride,
    ),
    tokenizerProfile: resolveTokenizerProfile(resolved.chatModel),
  };
}

// Тот же критерий валидности, что и `getAvailableChatModel`/`validateChatRuntimeSelection` (провайдер
// enabled, модель chat-типа и принадлежит именно этому провайдеру) — null вместо throw, стадия сама
// решает, что делать при недоступности (см. fail-soft выше).
async function resolveStoryStageProviderModel(
  repositories: Pick<Repositories, 'providers'>,
  input: { readonly providerId: string; readonly chatModelId: string },
): Promise<{
  readonly provider: NonNullable<Awaited<ReturnType<Repositories['providers']['getProvider']>>>;
  readonly chatModel: NonNullable<Awaited<ReturnType<Repositories['providers']['getModel']>>>;
} | null> {
  const provider = await repositories.providers.getProvider(input.providerId);

  if (provider === null || !isDbTrue(provider.enabled)) {
    return null;
  }

  const chatModel = await repositories.providers.getModel(input.chatModelId);

  if (chatModel === null || chatModel.provider_id !== provider.id || chatModel.model_type !== 'chat') {
    return null;
  }

  return { provider, chatModel };
}

function isDbTrue(value: unknown): boolean {
  return value === true || value === 1;
}
