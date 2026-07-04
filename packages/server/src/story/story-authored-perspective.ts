import {
  STORY_AUTHORED_SENTIMENT_STATE_KEY,
  type StorySubjectiveValue,
} from '@shared/story-subjective';

export { STORY_AUTHORED_SENTIMENT_STATE_KEY };

/**
 * Авторское засевание стартовой перспективы стороны (живая модель мира, Ф3): редактор связи даёт
 * автору задать, как одна сторона ВОСПРИНИМАЕТ другую на старте проекта. Это durable L2 sentiment
 * `holder→target` (project-scope, source=manual) — та же ось, что копится по ходу игры и видна в
 * панели «Перспективы». Связь (объективный слой) остаётся общей; перспектива на связи НЕ хранится.
 *
 * Чистые хелперы здесь покрыты тестами; оркестрация (upsert/delete + провенанс-сессия) — в
 * storyCodex-сервисе, по образцу `story-gm-reveal`.
 */

// Стабильный ключ (`baseline`) живёт в `@shared/story-subjective`: повторное сохранение обновляет
// ту же L2-строку, а не плодит новые. Рантайм-sentiment'ы из игры используют свои ключи и не
// конфликтуют.

export function buildStoryAuthoredSentimentValue(input: {
  readonly summary: string;
  readonly band: number | null;
}): StorySubjectiveValue {
  const band = input.band;

  return {
    summary: input.summary.trim(),
    evidence: ['Задано автором'],
    confidence: 0.9,
    // Band (−3..3) — авторский дискретный диск тепла; polarity (−1..1) выводим из него для рантайма.
    polarity: resolveStorySentimentPolarityFromBand(band),
    band,
    details: {},
    aboutAttribute: null,
  };
}

/**
 * Band (−3..3, авторский дискретный диск тепла) → polarity (−1..1, то, что читает рантайм).
 * Единственное место с этим правилом — переиспользуй, а не дублируй (вызывается и здесь при
 * заведении baseline, и в story-codex-service при правке карточки перспективы на вики).
 */
export function resolveStorySentimentPolarityFromBand(band: number | null): number {
  return band === null ? 0 : clampPolarity(band / 3);
}

function clampPolarity(value: number): number {
  return Math.max(-1, Math.min(1, value));
}
