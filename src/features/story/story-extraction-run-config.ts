import type { StoryAssistantRuntimeSettings } from './story-project-hub-assistant-actions';

/**
 * Per-run, ephemeral configuration for a Story Hub draft-extraction pass. The author sets these in
 * the pre-extraction modal; defaults reproduce the historical hard-coded creative sampling so an
 * untouched modal behaves exactly as before.
 */
export type StoryExtractionRunConfig = {
  readonly customInstruction: string;
  readonly frequencyPenalty: number;
  readonly maxTokens: number;
  readonly presencePenalty: number;
  readonly repeatPenalty: number;
  readonly temperature: number;
  readonly topK: number;
  readonly topP: number;
};

export type StoryExtractionRunConfigFieldKey =
  | 'frequencyPenalty'
  | 'maxTokens'
  | 'presencePenalty'
  | 'repeatPenalty'
  | 'temperature'
  | 'topK'
  | 'topP';

export type StoryExtractionRunConfigFieldMeta = {
  readonly hint: string;
  readonly key: StoryExtractionRunConfigFieldKey;
  readonly label: string;
  readonly max: number;
  readonly min: number;
  readonly step: number;
};

/**
 * Mandatory output-language directive appended to every extraction pass. A small local model does
 * not reliably infer the answer language from the (Russian) instruction language alone, so we pin
 * it explicitly. Only technical identifiers stay in English.
 */
export const STORY_EXTRACTION_LANGUAGE_RULE =
  'Язык вывода: все значения полей, имена, прозу и любой текст пиши строго на русском языке (язык черновика и истории). На английском допустимы только технические идентификаторы: ключи полей, имена tool и ключи JSON. Иноязычные слова и имена из черновика сохраняй как в оригинале, не переводя и не транслитерируя без необходимости.';

/** Slider metadata for the modal, in display order. */
export const STORY_EXTRACTION_RUN_CONFIG_FIELDS: readonly StoryExtractionRunConfigFieldMeta[] = [
  {
    hint: 'Выше — разнообразнее и рискованнее, ниже — стабильнее и ближе к черновику.',
    key: 'temperature',
    label: 'Температура',
    max: 2,
    min: 0,
    step: 0.05,
  },
  {
    hint: 'Доля наиболее вероятных токенов (nucleus). Ниже — собраннее.',
    key: 'topP',
    label: 'Top-P',
    max: 1,
    min: 0.01,
    step: 0.01,
  },
  {
    hint: 'Сколько кандидатов-токенов рассматривать. Ниже — предсказуемее.',
    key: 'topK',
    label: 'Top-K',
    max: 200,
    min: 0,
    step: 1,
  },
  {
    hint: 'Потолок длины ответа творческого прохода.',
    key: 'maxTokens',
    label: 'Макс. токенов',
    max: 8192,
    min: 256,
    step: 128,
  },
  {
    hint: 'Штраф за повтор частых токенов.',
    key: 'frequencyPenalty',
    label: 'Штраф частоты',
    max: 2,
    min: 0,
    step: 0.05,
  },
  {
    hint: 'Штраф за повтор уже встреченных тем.',
    key: 'presencePenalty',
    label: 'Штраф присутствия',
    max: 2,
    min: 0,
    step: 0.05,
  },
  {
    hint: 'Штраф за дословные повторы (repeat penalty локальных моделей).',
    key: 'repeatPenalty',
    label: 'Штраф повтора',
    max: 1.5,
    min: 1,
    step: 0.01,
  },
];

export function createDefaultStoryExtractionRunConfig(): StoryExtractionRunConfig {
  return {
    customInstruction: '',
    frequencyPenalty: 0.25,
    maxTokens: 4096,
    presencePenalty: 0.45,
    repeatPenalty: 1.08,
    temperature: 0.9,
    topK: 90,
    topP: 0.97,
  };
}

export function clampStoryExtractionRunConfigValue(
  key: StoryExtractionRunConfigFieldKey,
  value: number,
): number {
  const meta = STORY_EXTRACTION_RUN_CONFIG_FIELDS.find((field) => field.key === key);

  if (meta === undefined || !Number.isFinite(value)) {
    return meta === undefined ? value : meta.min;
  }

  const clamped = Math.min(meta.max, Math.max(meta.min, value));

  return key === 'maxTokens' || key === 'topK' ? Math.round(clamped) : clamped;
}

export function applyStoryExtractionRunConfigPatch(
  config: StoryExtractionRunConfig,
  patch: Partial<StoryExtractionRunConfig>,
): StoryExtractionRunConfig {
  const next = { ...config, ...patch };

  return {
    customInstruction: next.customInstruction,
    frequencyPenalty: clampStoryExtractionRunConfigValue('frequencyPenalty', next.frequencyPenalty),
    maxTokens: clampStoryExtractionRunConfigValue('maxTokens', next.maxTokens),
    presencePenalty: clampStoryExtractionRunConfigValue('presencePenalty', next.presencePenalty),
    repeatPenalty: clampStoryExtractionRunConfigValue('repeatPenalty', next.repeatPenalty),
    temperature: clampStoryExtractionRunConfigValue('temperature', next.temperature),
    topK: clampStoryExtractionRunConfigValue('topK', next.topK),
    topP: clampStoryExtractionRunConfigValue('topP', next.topP),
  };
}

/**
 * Appends the mandatory language rule (always) and, on creative passes with a non-empty author
 * instruction, that instruction, to a freshly built extraction system prompt. Strict JSON passes
 * (validate/normalize) pass `creative: false` so the author instruction never tempts extra prose.
 */
export function withStoryExtractionDirectives(
  prompt: string,
  config: StoryExtractionRunConfig,
  options: { readonly creative: boolean },
): string {
  const blocks = [prompt.trimEnd(), STORY_EXTRACTION_LANGUAGE_RULE];
  const instruction = config.customInstruction.trim();

  if (options.creative && instruction.length > 0) {
    blocks.push(
      [
        'Дополнительная инструкция автора (соблюдай её, если она не противоречит формату ответа и структуре полей):',
        instruction,
      ].join('\n'),
    );
  }

  return blocks.join('\n\n');
}

/**
 * Creative-pass runtime settings driven by the run config (replaces the hard-coded creative
 * override for extraction). Returns undefined when no base model is selected, matching the existing
 * runtime-settings contract.
 */
export function buildCreativeRuntimeSettings(
  baseSettings: StoryAssistantRuntimeSettings,
  config: StoryExtractionRunConfig,
): StoryAssistantRuntimeSettings {
  if (baseSettings === undefined) {
    return undefined;
  }

  return {
    ...baseSettings,
    frequencyPenalty: config.frequencyPenalty,
    maxTokens: config.maxTokens,
    presencePenalty: config.presencePenalty,
    repeatPenalty: config.repeatPenalty,
    temperature: config.temperature,
    topK: config.topK,
    topP: config.topP,
  };
}
