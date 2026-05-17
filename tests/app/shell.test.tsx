import { RouterProvider, createMemoryHistory } from '@tanstack/react-router';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import type { ElectronBridge } from '@shared/lib/electron-api';
import { createAppRouter } from '@app/routing/router';

beforeAll(() => {
  Object.defineProperty(window, 'scrollTo', {
    configurable: true,
    value: vi.fn(),
  });
});

const windowControls: ElectronBridge['windowControls'] = {
  close: vi.fn().mockResolvedValue(undefined),
  getState: vi.fn().mockResolvedValue({ isMaximized: false }),
  minimize: vi.fn().mockResolvedValue(undefined),
  toggleMaximize: vi.fn().mockResolvedValue({ isMaximized: true }),
};

function renderShell(): void {
  const router = createAppRouter(createMemoryHistory({ initialEntries: ['/projects'] }));

  render(<RouterProvider router={router} />);
}

describe('TitleBar', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        getAppInfo: vi.fn().mockResolvedValue({
          name: 'Infinity Chat',
          platform: 'win32',
          version: '0.1.0',
        }),
        ping: vi.fn().mockResolvedValue('pong'),
        windowControls,
      } satisfies ElectronBridge,
    });
  });

  it('shows shell affordances', async () => {
    renderShell();

    expect(await screen.findByText('Infinity Chat')).toBeInTheDocument();
    expect(screen.getByText('Ctrl+K')).toBeInTheDocument();
    expect(screen.getByLabelText('Открыть настройки')).toBeInTheDocument();
    expect(screen.getByLabelText('Свернуть')).toBeInTheDocument();
    expect(screen.getByLabelText('Развернуть')).toBeInTheDocument();
    expect(screen.getByLabelText('Закрыть')).toBeInTheDocument();
  });

  it('calls safe window control methods', async () => {
    renderShell();

    fireEvent.click(await screen.findByLabelText('Свернуть'));

    expect(window.infinity.windowControls.minimize).toHaveBeenCalledTimes(1);
    expect(vi.isMockFunction(window.infinity.windowControls.minimize)).toBe(true);
  });

  it('handles rejected window control promises without breaking the title bar', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(windowControls.toggleMaximize).mockRejectedValueOnce(new Error('ipc failed'));

    renderShell();

    fireEvent.click(await screen.findByLabelText('Развернуть'));
    await vi.waitFor(() => {
      expect(warnSpy).toHaveBeenCalledWith(
        'Infinity window control failed',
        expect.objectContaining({ action: 'toggleMaximize' }),
      );
    });

    expect(screen.getByText('Infinity Chat')).toBeInTheDocument();
    expect(screen.getByLabelText('Развернуть')).toBeInTheDocument();

    warnSpy.mockRestore();
  });
});
