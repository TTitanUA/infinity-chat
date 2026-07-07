import type { CharacterSceneSetupPatchToolCall } from './story-character-scene-setup-assistant-tools';

export type CharacterSceneSetupFields = {
  readonly boundariesText: string;
  readonly conditionsText: string;
  readonly goalsText: string;
  readonly pose: string;
};

const TAG_SEPARATOR = '; ';
const TAG_SPLIT_PATTERN = /[\n,;]+/;

function mergeUnique(
  text: string,
  additions: readonly string[],
  splitPattern: RegExp,
  separator: string,
): string {
  const existing = text
    .split(splitPattern)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  const seen = new Set(existing.map((part) => part.toLowerCase()));
  const merged = [...existing];

  for (const addition of additions) {
    const trimmed = addition.trim();
    const key = trimmed.toLowerCase();

    if (trimmed.length > 0 && !seen.has(key)) {
      seen.add(key);
      merged.push(trimmed);
    }
  }

  return merged.join(separator);
}

// Цели — по одной на строку (фразы, могут содержать запятую): дописываем без дублей, режем по строкам.
export function appendUniqueLines(text: string, additions: readonly string[]): string {
  return mergeUnique(text, additions, /\n/, '\n');
}

// Теги-состояния — короткие: принимаем «;», «,» или перенос строки, нормализуем в «; » без дублей.
export function appendUniqueTags(text: string, additions: readonly string[]): string {
  return mergeUnique(text, additions, TAG_SPLIT_PATTERN, TAG_SEPARATOR);
}

// Применяем patch ассистента к полям окна подготовки: списки (цели/состояние) дописываем без дублей,
// позу перезаписываем, когда поле присутствует в patch.
export function applyCharacterSceneSetupPatch(
  fields: CharacterSceneSetupFields,
  patch: CharacterSceneSetupPatchToolCall['patch'],
): CharacterSceneSetupFields {
  return {
    // Границы — фразы-табу по одной на строку (как цели): дописываем без дублей.
    boundariesText:
      patch.boundaries === undefined
        ? fields.boundariesText
        : appendUniqueLines(fields.boundariesText, patch.boundaries),
    conditionsText:
      patch.conditions === undefined
        ? fields.conditionsText
        : appendUniqueTags(fields.conditionsText, patch.conditions),
    goalsText:
      patch.goals === undefined ? fields.goalsText : appendUniqueLines(fields.goalsText, patch.goals),
    pose: patch.positionPose === undefined ? fields.pose : patch.positionPose,
  };
}
