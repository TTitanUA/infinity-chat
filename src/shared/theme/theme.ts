export const DEFAULT_THEME_ID = 'infinity-dark';

export type ThemeId = typeof DEFAULT_THEME_ID;

export function applyTheme(themeId: ThemeId = DEFAULT_THEME_ID): void {
  document.documentElement.dataset.theme = themeId;
}
