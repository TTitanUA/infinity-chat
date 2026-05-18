import type { JSX } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useQuery } from '@tanstack/react-query';
import { InfinityQueryProvider, createInfinityQueryClient } from '@app/query';

function Probe(): JSX.Element {
  const query = useQuery({
    queryKey: ['query-provider-probe'],
    queryFn: async () => 'ready',
  });

  return <span>{query.data ?? 'loading'}</span>;
}

describe('InfinityQueryProvider', () => {
  it('provides TanStack Query context to renderer features', async () => {
    render(
      <InfinityQueryProvider>
        <Probe />
      </InfinityQueryProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('ready')).toBeInTheDocument();
    });
  });

  it('creates conservative query defaults for local IPC data', () => {
    const client = createInfinityQueryClient();
    const defaults = client.getDefaultOptions();

    expect(defaults.queries?.retry).toBe(1);
    expect(defaults.queries?.refetchOnWindowFocus).toBe(false);
  });
});
