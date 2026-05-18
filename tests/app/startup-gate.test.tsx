import { RouterProvider, createMemoryHistory } from '@tanstack/react-router';
import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import type { IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';
import { createAppRouter } from '@app/routing/router';

beforeAll(() => {
  Object.defineProperty(window, 'scrollTo', {
    configurable: true,
    value: vi.fn(),
  });
});

function setupStatus(configured: boolean): IpcResponse<'setup:getStatus'> {
  return {
    configured,
    dataDirectory: 'F:\\mock-user-data\\data',
    databasePath: 'F:\\mock-user-data\\data\\infinity.sqlite',
    embeddings: {
      configured: false,
      count: 0,
    },
    locale: 'ru',
    models: {
      chatConfigured: false,
      chatCount: 0,
    },
    providers: {
      configured: false,
      count: 0,
      enabledCount: 0,
    },
    vision: {
      available: false,
      count: 0,
    },
  };
}

function healthStatus(): IpcResponse<'health:get'> {
  return {
    backgroundJobs: {
      active: 0,
    },
    database: {
      path: 'F:\\mock-user-data\\data\\infinity.sqlite',
      status: 'ok',
    },
    embeddings: {
      configured: false,
      count: 0,
    },
    models: {
      chatConfigured: false,
      chatCount: 0,
    },
    overall: 'warning',
    providers: {
      configured: false,
      count: 0,
      enabledCount: 0,
    },
    vision: {
      available: false,
      count: 0,
    },
  };
}

function mockInfinity(configured: boolean): void {
  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      setup: {
        complete: vi.fn().mockResolvedValue(setupStatus(true)),
        getStatus: vi.fn().mockResolvedValue(setupStatus(configured)),
      },
      health: {
        get: vi.fn().mockResolvedValue(healthStatus()),
      },
      jobs: {
        listActive: vi.fn().mockResolvedValue([]),
      },
      windowControls: {
        close: vi.fn().mockResolvedValue(undefined),
        getState: vi.fn().mockResolvedValue({ isMaximized: false }),
        minimize: vi.fn().mockResolvedValue(undefined),
        toggleMaximize: vi.fn().mockResolvedValue({ isMaximized: false }),
      },
    } satisfies Partial<ElectronBridge>,
  });
}

function renderRoute(path: string) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));

  render(<RouterProvider router={router} />);

  return router;
}

describe('StartupGate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('redirects unconfigured launch from home to setup', async () => {
    mockInfinity(false);
    const router = renderRoute('/');

    expect(
      await screen.findByRole('heading', { name: 'Первичная настройка' }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/setup');
    });
  });

  it('redirects configured launch from home to startup health', async () => {
    mockInfinity(true);
    const router = renderRoute('/');

    expect(
      await screen.findByRole('heading', { name: 'Состояние приложения' }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/health/startup');
    });
  });

  it('opens direct configured projects route without redirecting', async () => {
    mockInfinity(true);
    const router = renderRoute('/projects');

    expect(await screen.findByRole('heading', { name: 'Проекты' })).toBeInTheDocument();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects');
    });
  });

  it('redirects unconfigured direct settings route to setup', async () => {
    mockInfinity(false);
    const router = renderRoute('/settings');

    expect(
      await screen.findByRole('heading', { name: 'Первичная настройка' }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/setup');
    });
  });

  it('redirects configured direct setup route to startup health', async () => {
    mockInfinity(true);
    const router = renderRoute('/setup');

    expect(
      await screen.findByRole('heading', { name: 'Состояние приложения' }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/health/startup');
    });
  });

  it('keeps configured in-app navigation stable without checking flicker', async () => {
    mockInfinity(true);
    const router = renderRoute('/projects');

    expect(await screen.findByRole('heading', { name: 'Проекты' })).toBeInTheDocument();
    expect(window.infinity.setup.getStatus).toHaveBeenCalledTimes(1);

    await router.navigate({ to: '/settings' });

    expect(await screen.findByRole('heading', { name: 'Настройки' })).toBeInTheDocument();
    expect(screen.queryByText('Проверяем первый запуск...')).toBeNull();
    expect(window.infinity.setup.getStatus).toHaveBeenCalledTimes(1);
  });

  it('blocks known-unconfigured navigation away from setup before redirecting', async () => {
    mockInfinity(false);
    const router = renderRoute('/setup');

    expect(
      await screen.findByRole('heading', { name: 'Первичная настройка' }),
    ).toBeInTheDocument();
    vi.mocked(window.infinity.setup.getStatus).mockReturnValue(new Promise(() => undefined));

    await act(async () => {
      await router.navigate({ to: '/settings' });
    });

    expect(screen.queryByRole('heading', { name: 'Настройки' })).not.toBeInTheDocument();
    expect(screen.getByText('Проверяем первый запуск...')).toBeInTheDocument();
  });

  it('blocks known-configured setup route before redirecting', async () => {
    mockInfinity(true);
    const router = renderRoute('/projects');

    expect(await screen.findByRole('heading', { name: 'Проекты' })).toBeInTheDocument();
    vi.mocked(window.infinity.setup.getStatus).mockReturnValue(new Promise(() => undefined));

    await act(async () => {
      await router.navigate({ to: '/setup' });
    });

    expect(
      screen.queryByRole('heading', { name: 'Первичная настройка' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Проверяем первый запуск...')).toBeInTheDocument();
  });
});
