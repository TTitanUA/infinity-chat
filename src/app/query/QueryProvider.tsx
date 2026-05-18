import type { JSX, ReactNode } from 'react';
import { useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { createInfinityQueryClient } from './query-client';

type InfinityQueryProviderProps = {
  readonly children: ReactNode;
};

export function InfinityQueryProvider({ children }: InfinityQueryProviderProps): JSX.Element {
  const [queryClient] = useState(createInfinityQueryClient);

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
