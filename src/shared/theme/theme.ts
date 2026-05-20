export const DEFAULT_THEME_ID = 'infinity-dark';

export const themeIds = ['infinity-dark', 'infinity-contrast'] as const;

export type ThemeId = (typeof themeIds)[number];

export const themeLabels: Record<ThemeId, string> = {
  'infinity-dark': 'Infinity Dark',
  'infinity-contrast': 'Infinity Contrast',
};

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && themeIds.includes(value as ThemeId);
}

export function applyTheme(themeId: ThemeId = DEFAULT_THEME_ID): void {
  document.documentElement.dataset.theme = themeId;
}
