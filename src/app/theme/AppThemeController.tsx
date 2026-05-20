import type { JSX } from 'react';
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { applyTheme, DEFAULT_THEME_ID, isThemeId } from '@shared/theme/theme';

export const appThemeQueryKey = ['app', 'theme'] as const;

export function AppThemeController(): JSX.Element | null {
  const themeQuery = useQuery({
    queryKey: appThemeQueryKey,
    queryFn: () => window.infinity.appSettings.get({ key: 'theme' }),
  });
  const themeId = isThemeId(themeQuery.data?.value) ? themeQuery.data.value : DEFAULT_THEME_ID;

  useEffect(() => {
    applyTheme(themeId);
  }, [themeId]);

  return null;
}
