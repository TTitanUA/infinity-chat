import type { StorySubjectiveValue } from '@shared/story-subjective';

/**
 * Ручное GM-раскрытие (Ф4.4, §5a): ведущий «раскрывает/скрывает атрибут A для персонажа Б».
 *
 * Раскрытие пишет ТОЛЬКО L2 — durable belief холдера Б о цели A, привязанный к атрибуту через
 * `aboutAttribute`. Дефолт правдив (UI префиллит значение копией L1-правды), но текст редактируем —
 * можно подбросить ложь; тогда перспективная панель (Ф2) сама пометит belief как wrong. L1 не
 * мутируется никогда. Скрытие удаляет этот belief (персонаж «больше так не считает»).
 *
 * Чистые хелперы здесь покрываются тестами; оркестрация (upsert/delete + scope) — в storyCodex-сервисе.
 */

export const STORY_REVEAL_STATE_KEY_PREFIX = 'reveal';

// Стабильный ключ belief'а per (holder, target, attribute): повторное раскрытие того же атрибута
// обновляет тот же L2-belief, а не плодит новые.
export function storyRevealStateKey(attributeKey: string): string {
  return `${STORY_REVEAL_STATE_KEY_PREFIX}:${attributeKey.trim()}`;
}

export function buildStoryRevealBeliefValue(input: {
  readonly value: string;
  readonly attributeKey: string;
}): StorySubjectiveValue {
  return {
    summary: input.value.trim(),
    evidence: ['Раскрыто ведущим (GM)'],
    confidence: 0.95,
    polarity: 0,
    band: null,
    details: {},
    aboutAttribute: input.attributeKey.trim(),
  };
}
