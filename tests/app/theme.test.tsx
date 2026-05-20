import { QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInfinityQueryClient } from '@app/query';
import { AppThemeController } from '@app/theme';
import { applyTheme, isThemeId } from '@shared/theme/theme';
import type { ElectronBridge } from '@shared/lib/electron-api';

describe('theme helpers', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-theme');
  });

  it('accepts known theme ids and rejects unknown values', () => {
    expect(isThemeId('infinity-dark')).toBe(true);
    expect(isThemeId('infinity-contrast')).toBe(true);
    expect(isThemeId('light')).toBe(false);
    expect(isThemeId(undefined)).toBe(false);
  });

  it('applies the contrast theme to the html element', () => {
    applyTheme('infinity-contrast');

    expect(document.documentElement.dataset.theme).toBe('infinity-contrast');
  });
});

describe('AppThemeController', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-theme');
    vi.clearAllMocks();

    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        appSettings: {
          get: vi.fn().mockResolvedValue({ key: 'theme', value: 'infinity-contrast' }),
          set: vi.fn(),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  it('loads the persisted theme through typed IPC and applies it', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <AppThemeController />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(window.infinity.appSettings.get).toHaveBeenCalledWith({ key: 'theme' });
      expect(document.documentElement.dataset.theme).toBe('infinity-contrast');
    });
  });
});
