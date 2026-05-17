import type { JSX } from 'react';
import { useEffect } from 'react';
import { AppRouterProvider } from './routing/router';
import { applyTheme } from '@shared/theme/theme';

export function App(): JSX.Element {
  useEffect(() => {
    applyTheme();
  }, []);

  return <AppRouterProvider />;
}
