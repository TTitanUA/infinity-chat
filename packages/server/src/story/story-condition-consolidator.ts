import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import {
  buildStoryConditionConsolidationDeltas,
  selectStoryConditionKeepDrops,
  selectStoryConditionSubstringDrops,
} from '@shared/story-condition-consolidation';
import type { StorySceneCondition, StorySceneConditionDelta } from '@shared/story-state';
import { extractStoryJsonObject, toStoryStageTrace, type StoryStageTrace } from './story-llm-json';

/**
 * Санитар окна состояний (фоновый прогон после прозы, каждый ход). Берёт состояния персонажей
 * ПОСЛЕ мёржа экстракта и снимает дубли, чтобы окно `conditions` не превращалось в стопку из 5–7
 * синонимов одного настроения (см. `story-condition-consolidation.ts` — зачем).
 *
 * Два шага:
 *  1. Детерминированный схлоп подстрочных дублей — бесплатно, всегда (даже если LLM упадёт).
 *  2. LLM-слияние семантических синонимов — best-effort: модель получает оставшиеся теги и
 *     возвращает по персонажу сокращённый keep-список (ДОСЛОВНО из входа). Падение/мусор → шаг 1.
 *
 * Заземление против галлюцинаций: модель только ВЫБИРАЕТ из данных тегов (clear лишь существующих),
 * новые формулировки не вводим. Если модель перефразировала всё (ни одного совпадения) — её решение
 * для этого персонажа игнорируем, оставляя только детерминированный схлоп.
 */

const STORY_CONDITION_CONSOLIDATION_MAX_DELTAS = 32;

export type ConsolidateStoryConditionsInput = {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly signal?: AbortSignal;
  // Окно состояний после мёржа экстракта: entityId → активные теги.
  readonly conditions: Readonly<Record<string, readonly StorySceneCondition[]>>;
  // Кого консолидируем (обычно present сцены). Остальных не трогаем.
  readonly presentEntityIds: readonly string[];
  // entityId → отображаемое имя для промпта (имя персонажа, фолбэк — label/id).
  readonly labelOf: (entityId: string) => string;
  readonly captureTrace?: (trace: StoryStageTrace) => void;
};

export type ConsolidateStoryConditionsResult = {
  // Готовые clear-дельты для consolidation-дельты (op:"clear"). Пусто — чистить нечего.
  readonly clears: readonly StorySceneConditionDelta[];
  // Подключался ли LLM-шаг (для метаданных/диагностики).
  readonly llmApplied: boolean;
};

type EntityConditionWindow = {
  readonly entityId: string;
  readonly conditions: readonly StorySceneCondition[];
};

export async function consolidateStoryConditions(
  input: ConsolidateStoryConditionsInput,
): Promise<ConsolidateStoryConditionsResult> {
  const present = new Set(input.presentEntityIds);
  const windows: EntityConditionWindow[] = [];

  for (const [entityId, conditions] of Object.entries(input.conditions)) {
    if (present.has(entityId) && conditions.length >= 2) {
      windows.push({ entityId, conditions });
    }
  }

  if (windows.length === 0) {
    return { clears: [], llmApplied: false };
  }

  // Шаг 1 — детерминированный схлоп подстрочных дублей; считаем оставшихся после него.
  const dropsByEntity = new Map<string, string[]>();
  const survivorsByEntity = new Map<string, StorySceneCondition[]>();

  for (const window of windows) {
    const substringDrops = selectStoryConditionSubstringDrops(window.conditions);
    const droppedNorm = new Set(substringDrops.map((tag) => tag.toLocaleLowerCase('ru')));
    const survivors = window.conditions.filter(
      (condition) => !droppedNorm.has(condition.tag.toLocaleLowerCase('ru')),
    );

    if (substringDrops.length > 0) {
      dropsByEntity.set(window.entityId, [...substringDrops]);
    }

    survivorsByEntity.set(window.entityId, survivors);
  }

  // Шаг 2 — LLM только там, где после схлопа осталось ≥2 тегов (есть что сливать семантически).
  const llmTargets = [...survivorsByEntity.entries()].filter(
    ([, survivors]) => survivors.length >= 2,
  );
  let llmApplied = false;

  if (llmTargets.length > 0) {
    const keepByEntity = await runStoryConditionConsolidationLlm({
      adapter: input.adapter,
      providerId: input.providerId,
      model: input.model,
      settings: input.settings,
      ...(input.signal ? { signal: input.signal } : {}),
      targets: llmTargets.map(([entityId, survivors]) => ({
        entityId,
        name: input.labelOf(entityId),
        conditions: survivors,
      })),
      ...(input.captureTrace ? { captureTrace: input.captureTrace } : {}),
    });

    if (keepByEntity !== null) {
      llmApplied = true;

      for (const [entityId, survivors] of llmTargets) {
        const keepTags = keepByEntity.get(entityId);

        if (keepTags === undefined) {
          continue;
        }

        const { drops, keptMatched } = selectStoryConditionKeepDrops(survivors, keepTags);

        // keptMatched === 0 ⇒ модель перефразировала всё; её решение не применяем (иначе снесли бы
        // реальные состояния). drops пустой — нечего добавлять.
        if (keptMatched === 0 || drops.length === 0) {
          continue;
        }

        const existing = dropsByEntity.get(entityId) ?? [];
        dropsByEntity.set(entityId, [...existing, ...drops]);
      }
    }
  }

  const clears = buildStoryConditionConsolidationDeltas(dropsByEntity).slice(
    0,
    STORY_CONDITION_CONSOLIDATION_MAX_DELTAS,
  );

  return { clears, llmApplied };
}

type StoryConditionConsolidationTarget = {
  readonly entityId: string;
  readonly name: string;
  readonly conditions: readonly StorySceneCondition[];
};

const STORY_CONDITION_CONSOLIDATION_MAX_ATTEMPTS = 2;

async function runStoryConditionConsolidationLlm(input: {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly signal?: AbortSignal;
  readonly targets: readonly StoryConditionConsolidationTarget[];
  readonly captureTrace?: (trace: StoryStageTrace) => void;
}): Promise<Map<string, string[]> | null> {
  const messages = buildStoryConditionConsolidationMessages(input.targets);
  const nameToEntityId = new Map(
    input.targets.map((target) => [normalizeName(target.name), target.entityId] as const),
  );

  for (let attempt = 1; attempt <= STORY_CONDITION_CONSOLIDATION_MAX_ATTEMPTS; attempt += 1) {
    try {
      const completion = await input.adapter.completeChat({
        providerId: input.providerId,
        model: input.model,
        settings: input.settings,
        messages,
        signal: input.signal ?? new AbortController().signal,
      });
      input.captureTrace?.(toStoryStageTrace(messages, completion.content));

      const parsed = parseStoryConditionConsolidation(completion.content, nameToEntityId);

      if (parsed !== null) {
        return parsed;
      }
    } catch {
      // Best-effort: падение провайдера/таймаут не валит ход — вернём null, останется шаг 1.
    }
  }

  return null;
}

function buildStoryConditionConsolidationMessages(
  targets: readonly StoryConditionConsolidationTarget[],
): ProviderChatMessage[] {
  const systemContent = [
    'Ты приводишь в порядок списки состояний персонажей сцены (эмоции, телесные состояния).',
    'Для каждого персонажа тебе дан его текущий список тегов-состояний. Верни СОКРАЩЁННЫЙ список:',
    '- слей близкие по смыслу синонимы в ОДИН тег, оставив самый точный/ёмкий из них;',
    '- держи РАЗНЫЕ по смыслу состояния раздельно; не выбрасывай уникальное;',
    '- телесные состояния (ранен, отравлен, связан, без сознания, истощён) НЕ сливай с эмоциональными;',
    '- НЕ придумывай новых формулировок — выбирай теги ДОСЛОВНО из данных.',
    'Верни ТОЛЬКО JSON без markdown и пояснений: {"Имя": ["тег", ...], ...}. Теги копируй дословно из входа.',
  ].join('\n');

  const userContent = targets
    .map((target) => `${target.name}: ${target.conditions.map((condition) => condition.tag).join(' | ')}`)
    .join('\n');

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: userContent },
  ];
}

function parseStoryConditionConsolidation(
  rawText: string,
  nameToEntityId: ReadonlyMap<string, string>,
): Map<string, string[]> | null {
  const extracted = extractStoryJsonObject(rawText);

  if (extracted === null || typeof extracted !== 'object' || Array.isArray(extracted)) {
    return null;
  }

  const keepByEntity = new Map<string, string[]>();

  for (const [name, value] of Object.entries(extracted as Record<string, unknown>)) {
    const entityId = nameToEntityId.get(normalizeName(name));

    if (entityId === undefined || !Array.isArray(value)) {
      continue;
    }

    const keepTags = value
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);

    if (keepTags.length > 0) {
      keepByEntity.set(entityId, keepTags);
    }
  }

  return keepByEntity.size > 0 ? keepByEntity : null;
}

function normalizeName(name: string): string {
  return name.trim().toLocaleLowerCase('ru').replace(/ё/gu, 'е').replace(/\s+/gu, ' ');
}
