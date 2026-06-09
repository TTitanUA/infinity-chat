export type CharacterProfileFieldKey =
  | 'age'
  | 'appearance'
  | 'clothing'
  | 'extras'
  | 'fears'
  | 'gender'
  | 'goals'
  | 'manners'
  | 'personality'
  | 'relations_summary'
  | 'role';

const characterProfileFieldKeys = [
  'age',
  'appearance',
  'clothing',
  'extras',
  'fears',
  'gender',
  'goals',
  'manners',
  'personality',
  'relations_summary',
  'role',
] satisfies readonly CharacterProfileFieldKey[];

export function isCharacterProfileFieldKey(value: string): value is CharacterProfileFieldKey {
  return characterProfileFieldKeys.some((fieldKey) => fieldKey === value);
}

export function toCharacterProfileFieldKey(value: string): CharacterProfileFieldKey | null {
  return isCharacterProfileFieldKey(value) ? value : null;
}

export function normalizeImportanceInput(value: string): string {
  return String(normalizeImportanceNumber(value));
}

export function normalizeImportanceNumber(value: string): number {
  const parsed = Number.parseInt(value, 10);

  if (!Number.isFinite(parsed)) {
    return 0;
  }

  return Math.max(0, Math.min(5, parsed));
}

export function stripAgeFromAppearance(value: string | undefined, age: string | undefined): string {
  if (value === undefined) {
    return '';
  }

  return value
    .split(';')
    .map((token) => token.trim())
    .filter((token) => token.length > 0 && !isAgeOnlyToken(token, age))
    .join('; ');
}

export function extractAgeTokenFromAppearance(value: string | undefined): string | null {
  if (value === undefined) {
    return null;
  }

  return (
    value
      .split(';')
      .map((token) => token.trim())
      .find((token) => isAgeOnlyToken(token, undefined)) ?? null
  );
}

function isAgeOnlyToken(token: string, age: string | undefined): boolean {
  const normalizedToken = normalizeLooseText(token);
  const normalizedAge = normalizeLooseText(age ?? '');

  if (normalizedAge.length > 0 && normalizedToken === normalizedAge) {
    return true;
  }

  return /^(?:около\s+)?\d{1,3}\s*(?:лет|года|год)$/i.test(normalizedToken);
}

function normalizeLooseText(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}
