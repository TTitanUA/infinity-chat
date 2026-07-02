import { parseAssistantModelExtraSettings } from './assistant-model-settings';
import type { JsonValue } from './ipc';

/**
 * Per-stage роли истории (НПС / рассказчик / планировщик / экстракция / копилот): своя МОДЕЛЬ
 * (provider_id/chat_model_id, Ф1 model roles) и параметры генерации (temperature, top_p, …) поверх
 * модели проекта. Храним в той же таблице `project_ai_chat_settings`, что и настройки тулзов-
 * ассистентов (черновик/связи), под отдельными well-known `chat_key`. Строки нет ИЛИ модель строки
 * не задана (provider/model null) → стадия наследует модель проекта; сэмплинг-оверлей строки (если
 * есть) накладывается поверх неё. Модель задана → стадия говорит этой моделью (см.
 * `resolveStoryStageCall` в `packages/server/src/story/story-stage-model-selection.ts`).
 *
 * `chat_key` ограничен схемой `^[a-z][a-z0-9-]*$` (без двоеточий), поэтому id сущности (lowercase
 * UUID) кладём через дефис: `story-npc-<entityId>`. Остальные роли — фиксированные строки.
 */
export const STORY_NARRATOR_SAMPLING_CHAT_KEY = 'story-narrator';
// Ф1 model roles: планировщик сцены (выбор реагирующих/битов) и постадийная экстракция (9a сцена +
// 9b психика) после прозы — те же per-stage роли, что и рассказчик/НПС.
export const STORY_PLANNER_SAMPLING_CHAT_KEY = 'story-planner';
export const STORY_EXTRACTION_SAMPLING_CHAT_KEY = 'story-extraction';
// Задел под соавтора (00docs/story-author-copilot-design.md): диспетчер операций и исполнитель
// конкретной операции. В рантайм v2 пока не врезаны — ключи зарезервированы заранее, чтобы UI и
// storage-слой не меняли схему повторно, когда копилот появится.
export const STORY_COPILOT_DISPATCHER_CHAT_KEY = 'copilot-dispatcher';
export const STORY_COPILOT_EXECUTOR_CHAT_KEY = 'copilot-executor';

const STORY_NPC_SAMPLING_CHAT_KEY_PREFIX = 'story-npc-';

export function storyNpcSamplingChatKey(entityId: string): string {
  return `${STORY_NPC_SAMPLING_CHAT_KEY_PREFIX}${entityId}`;
}

export function parseStoryNpcSamplingChatKey(chatKey: string): string | null {
  return chatKey.startsWith(STORY_NPC_SAMPLING_CHAT_KEY_PREFIX)
    ? chatKey.slice(STORY_NPC_SAMPLING_CHAT_KEY_PREFIX.length)
    : null;
}

export function isStoryStageSamplingChatKey(chatKey: string): boolean {
  return (
    chatKey === STORY_NARRATOR_SAMPLING_CHAT_KEY ||
    chatKey === STORY_PLANNER_SAMPLING_CHAT_KEY ||
    chatKey === STORY_EXTRACTION_SAMPLING_CHAT_KEY ||
    chatKey === STORY_COPILOT_DISPATCHER_CHAT_KEY ||
    chatKey === STORY_COPILOT_EXECUTOR_CHAT_KEY ||
    parseStoryNpcSamplingChatKey(chatKey) !== null
  );
}

/**
 * Оверлей сэмплинга в форме, которую читает provider-адаптер (camelCase-ключи). temperature/topP —
 * всегда (это явные колонки строки), extra-параметры — только если заданы (null = наследовать этот
 * параметр базовых настроек провайдера); reasoningEffort кладём, только если он не 'auto'.
 */
export function buildStoryStageSamplingOverride(input: {
  readonly temperature: number;
  readonly topP: number;
  readonly settings: JsonValue;
}): Record<string, JsonValue> {
  const extra = parseAssistantModelExtraSettings(input.settings);
  const override: Record<string, JsonValue> = {
    temperature: input.temperature,
    topP: input.topP,
  };

  if (extra.topK !== null) {
    override.topK = extra.topK;
  }

  if (extra.maxTokens !== null) {
    override.maxTokens = extra.maxTokens;
  }

  if (extra.frequencyPenalty !== null) {
    override.frequencyPenalty = extra.frequencyPenalty;
  }

  if (extra.presencePenalty !== null) {
    override.presencePenalty = extra.presencePenalty;
  }

  if (extra.repeatPenalty !== null) {
    override.repeatPenalty = extra.repeatPenalty;
  }

  if (extra.reasoningEffort !== 'auto') {
    override.reasoningEffort = extra.reasoningEffort;
  }

  return override;
}

/**
 * Retrieval Top-K истории (№ 9 п.2): сколько фрагментов памяти/связей реранкер выбирает персонажу
 * под его запрос. ОТЛИЧАЕТСЯ от sampling-topK (топ-K токенов LLM): это RAG-параметр, в провайдера он
 * НЕ уходит (поэтому НЕ кладётся в buildStoryStageSamplingOverride). Живёт в том же settings-JSON
 * стейджа под отдельным ключом — переживает правки сэмплинга, т.к. merge спредит весь объект. Нет
 * ключа → наследуется дефолт `STORY_RETRIEVAL_TOP_K_DEFAULT`.
 */
export const STORY_RETRIEVAL_TOP_K_DEFAULT = 12;
export const STORY_RETRIEVAL_TOP_K_MIN = 2;
export const STORY_RETRIEVAL_TOP_K_MAX = 40;
const STORY_RETRIEVAL_TOP_K_KEY = 'storyRetrievalTopK';

function clampStoryRetrievalTopK(value: number): number {
  return Math.min(
    STORY_RETRIEVAL_TOP_K_MAX,
    Math.max(STORY_RETRIEVAL_TOP_K_MIN, Math.round(value)),
  );
}

function asJsonRecord(value: JsonValue): Record<string, JsonValue> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  // `Array.isArray` не сужает readonly-массив в типе JsonValue — после рантайм-проверки каст безопасен.
  return value as Record<string, JsonValue>;
}

export function parseStoryRetrievalTopK(settings: JsonValue): number | null {
  const record = asJsonRecord(settings);

  if (record === null) {
    return null;
  }

  const raw = record[STORY_RETRIEVAL_TOP_K_KEY];

  return typeof raw === 'number' && Number.isFinite(raw) ? clampStoryRetrievalTopK(raw) : null;
}

export function mergeStoryRetrievalTopKIntoSettings(
  settings: JsonValue,
  value: number,
): Record<string, JsonValue> {
  return { ...(asJsonRecord(settings) ?? {}), [STORY_RETRIEVAL_TOP_K_KEY]: clampStoryRetrievalTopK(value) };
}

/**
 * Накладывает оверрайд сэмплинга поверх базовых settings провайдера. `override === null` (нет строки)
 * → база без изменений (наследование модели/сэмплинга проекта).
 */
export function mergeStoryStageSamplingIntoSettings(
  base: JsonValue,
  override: Record<string, JsonValue> | null,
): JsonValue {
  if (override === null) {
    return base;
  }

  const baseObject =
    base !== null && typeof base === 'object' && !Array.isArray(base) ? base : {};

  return { ...baseObject, ...override };
}
