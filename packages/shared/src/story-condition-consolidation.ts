// Консолидация тегов-состояний персонажа (санитар окна conditions). Чистые помощники: сам прогон
// (детерминированный схлоп + LLM-слияние синонимов) живёт на сервере, а решение «какие теги снять»
// и сборку clear-дельт держим здесь — их и покрываем юнит-тестами.
//
// Зачем: экстракт хода за один проход эмитит по 5–7 почти-одинаковых эмоциональных тегов на
// персонажа («застывшее оцепенение», «…с лихорадочным любопытством», «лихорадочное любопытство»…).
// Они копятся в окне и скармливаются писателю/НПС каждый ход → модель зеркалит тот же кадр и
// «топчется». Консолидация снимает дубли, оставляя РАЗНЫЕ по смыслу состояния.

import type { StorySceneCondition, StorySceneConditionDelta } from './story-state';

// Нормализация тега для СРАВНЕНИЯ (не для показа): регистр + ё→е + срез хвостовой пунктуации +
// схлопывание пробелов. Совпадает по духу с дедупом в merge, но дополнительно гасит висящую
// пунктуацию, чтобы «испуган.» и «испуган» считались одним.
export function normalizeStoryConditionComparisonTag(tag: string): string {
  return tag
    .trim()
    .toLocaleLowerCase('ru')
    .replace(/ё/gu, 'е')
    .replace(/[.,;:!?]+$/u, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

// Детерминированный схлоп подстрочных дублей в окне одного персонажа: если нормализованный тег A
// строго содержится в более длинном теге B (A ≠ B), A считаем поглощённым более конкретным B и
// помечаем к снятию. Возвращает ИСХОДНЫЕ строки тегов к снятию (clear идёт по тегу как в стейте).
// Безопасно по построению: снимаем A только когда его смысл сохранён в остающемся B.
export function selectStoryConditionSubstringDrops(
  conditions: readonly StorySceneCondition[],
): string[] {
  const normalized = conditions.map((condition) => ({
    tag: condition.tag,
    norm: normalizeStoryConditionComparisonTag(condition.tag),
  }));
  const drops: string[] = [];

  for (const candidate of normalized) {
    if (candidate.norm.length === 0) {
      continue;
    }

    const swallowed = normalized.some(
      (other) =>
        other !== candidate &&
        other.norm.length > candidate.norm.length &&
        other.norm.includes(candidate.norm),
    );

    if (swallowed) {
      drops.push(candidate.tag);
    }
  }

  return drops;
}

// Из решения LLM «какие теги оставить у персонажа» строим теги к снятию: всё, что НЕ в keep-сете
// (сопоставление по нормализованному тегу), снимаем. Нераспознанные/выдуманные теги в keep молча
// игнорируем — clear только из реально существующих. Возвращает { drops, keptMatched }, где
// keptMatched — сколько входных тегов реально совпало с keep-сетом; вызывающий по нему решает,
// доверять ли решению модели (0 совпадений ⇒ модель перефразировала всё, её решение применять нельзя).
export function selectStoryConditionKeepDrops(
  conditions: readonly StorySceneCondition[],
  keepTags: readonly string[],
): { readonly drops: string[]; readonly keptMatched: number } {
  const keepNorm = new Set(
    keepTags.map(normalizeStoryConditionComparisonTag).filter((tag) => tag.length > 0),
  );
  const drops: string[] = [];
  let keptMatched = 0;

  for (const condition of conditions) {
    if (keepNorm.has(normalizeStoryConditionComparisonTag(condition.tag))) {
      keptMatched += 1;
    } else {
      drops.push(condition.tag);
    }
  }

  return { drops, keptMatched };
}

// Собрать clear-дельты из карты «entityId → теги к снятию». Дедуп по нормализованному тегу в пределах
// владельца; пустые/повторные пропускаем. Это и есть консолидационная дельта (op:"clear") — мёрж в
// `mergeStorySceneState` снимет эти теги из окна.
export function buildStoryConditionConsolidationDeltas(
  dropsByEntityId: ReadonlyMap<string, readonly string[]>,
): StorySceneConditionDelta[] {
  const deltas: StorySceneConditionDelta[] = [];

  for (const [entityId, tags] of dropsByEntityId) {
    const seen = new Set<string>();

    for (const tag of tags) {
      const key = normalizeStoryConditionComparisonTag(tag);

      if (key.length === 0 || seen.has(key)) {
        continue;
      }

      seen.add(key);
      deltas.push({ entityId, op: 'clear', tag });
    }
  }

  return deltas;
}
