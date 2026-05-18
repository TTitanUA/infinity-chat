import { QueryClient } from '@tanstack/react-query';

export function createInfinityQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        gcTime: 1000 * 60 * 30,
        refetchOnWindowFocus: false,
        retry: 1,
        staleTime: 1000 * 5,
      },
      mutations: {
        retry: 0,
      },
    },
  });
}
