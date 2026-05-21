import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { useUiStore } from '@app/state';
import { SettingsScreen } from '@features/settings/SettingsScreen';
import type { ElectronBridge } from '@shared/lib/electron-api';

function renderSettingsScreen(): void {
  render(
    <QueryClientProvider client={createInfinityQueryClient()}>
      <SettingsScreen />
    </QueryClientProvider>,
  );
}

describe('SettingsScreen state integration', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        appSettings: {
          get: vi.fn().mockResolvedValue({ key: 'theme', value: 'infinity-dark' }),
          set: vi
            .fn()
            .mockImplementation(async (input) => ({ key: input.key, value: input.value })),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  afterEach(() => {
    useUiStore.getState().resetUiState();
  });

  it('stores the selected settings visibility mode in the app UI store', () => {
    renderSettingsScreen();

    fireEvent.click(screen.getByRole('tab', { name: 'Advanced' }));

    expect(useUiStore.getState().settingsMode).toBe('advanced');
  });

  it('does not expose removed expert settings actions', () => {
    renderSettingsScreen();

    expect(screen.queryByRole('tab', { name: 'Эксперт' })).not.toBeInTheDocument();
    expect(screen.queryByText('Журнал диагностики')).not.toBeInTheDocument();
    expect(screen.queryByText('Открыть фоновые задачи')).not.toBeInTheDocument();
  });
});
