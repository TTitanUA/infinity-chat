import type { JSX } from 'react';
import { InfinityQueryProvider } from '@app/query';
import { AppThemeController } from '@app/theme';
import { AppRouterProvider } from './routing/router';

export function App(): JSX.Element {
  return (
    <InfinityQueryProvider>
      <AppThemeController />
      <AppRouterProvider />
    </InfinityQueryProvider>
  );
}
