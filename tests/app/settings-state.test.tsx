import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import '@shared/i18n';
import { useUiStore } from '@app/state';
import { SettingsScreen } from '@features/settings/SettingsScreen';

describe('SettingsScreen state integration', () => {
  afterEach(() => {
    useUiStore.getState().resetUiState();
  });

  it('stores the selected settings visibility mode in the app UI store', () => {
    render(<SettingsScreen />);

    fireEvent.click(screen.getByRole('tab', { name: 'Advanced' }));

    expect(useUiStore.getState().settingsMode).toBe('advanced');
  });
});
