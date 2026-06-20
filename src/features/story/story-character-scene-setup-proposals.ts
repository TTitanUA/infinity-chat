import type { CharacterSceneSetupPatchToolCall } from './story-character-scene-setup-assistant-tools';

export type CharacterSceneSetupFields = {
  readonly conditionsText: string;
  readonly goalsText: string;
  readonly pose: string;
  readonly where: string;
};

// Дописываем строки к построчному тексту без дублей (сравнение по тримленному нижнему регистру).
// Общий хелпер для авто-черновика целей и применения предложений ассистента.
export function appendUniqueLines(text: string, additions: readonly string[]): string {
  const existing = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const seen = new Set(existing.map((line) => line.toLowerCase()));
  const merged = [...existing];

  for (const addition of additions) {
    const trimmed = addition.trim();
    const key = trimmed.toLowerCase();

    if (trimmed.length > 0 && !seen.has(key)) {
      seen.add(key);
      merged.push(trimmed);
    }
  }

  return merged.join('\n');
}

// Применяем patch ассистента к полям окна подготовки: списки (цели/состояние) дописываем без дублей,
// позицию (где/поза) перезаписываем, когда поле присутствует в patch.
export function applyCharacterSceneSetupPatch(
  fields: CharacterSceneSetupFields,
  patch: CharacterSceneSetupPatchToolCall['patch'],
): CharacterSceneSetupFields {
  return {
    conditionsText:
      patch.conditions === undefined
        ? fields.conditionsText
        : appendUniqueLines(fields.conditionsText, patch.conditions),
    goalsText:
      patch.goals === undefined ? fields.goalsText : appendUniqueLines(fields.goalsText, patch.goals),
    pose: patch.positionPose === undefined ? fields.pose : patch.positionPose,
    where: patch.positionWhere === undefined ? fields.where : patch.positionWhere,
  };
}
