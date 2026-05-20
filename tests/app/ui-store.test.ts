import { afterEach, describe, expect, it } from 'vitest';
import { isSettingsMode, selectActiveOverlay, selectSettingsMode, useUiStore } from '@app/state';

describe('useUiStore', () => {
  afterEach(() => {
    useUiStore.getState().resetUiState();
  });

  it('starts with the default settings mode and no active overlay', () => {
    const state = useUiStore.getState();

    expect(selectSettingsMode(state)).toBe('basic');
    expect(selectActiveOverlay(state)).toBeNull();
  });

  it('updates settings mode through a typed action', () => {
    useUiStore.getState().setSettingsMode('expert');

    expect(useUiStore.getState().settingsMode).toBe('expert');
  });

  it('opens and closes exactly one app overlay', () => {
    useUiStore.getState().openOverlay('commandPalette');
    expect(useUiStore.getState().activeOverlay).toBe('commandPalette');

    useUiStore.getState().openOverlay('memory');
    expect(useUiStore.getState().activeOverlay).toBe('memory');

    useUiStore.getState().closeOverlay();
    expect(useUiStore.getState().activeOverlay).toBeNull();
  });

  it('stores command palette query as renderer-only UI state', () => {
    useUiStore.getState().setCommandPaletteQuery('память');

    expect(useUiStore.getState().commandPaletteQuery).toBe('память');
  });

  it('clears command palette query when the palette closes', () => {
    useUiStore.getState().openOverlay('commandPalette');
    useUiStore.getState().setCommandPaletteQuery('settings');

    useUiStore.getState().closeOverlay();

    expect(useUiStore.getState().activeOverlay).toBeNull();
    expect(useUiStore.getState().commandPaletteQuery).toBe('');
  });

  it('clears command palette query when opening a non-palette overlay', () => {
    useUiStore.getState().openOverlay('commandPalette');
    useUiStore.getState().setCommandPaletteQuery('files');

    useUiStore.getState().openOverlay('settings');

    expect(useUiStore.getState().activeOverlay).toBe('settings');
    expect(useUiStore.getState().commandPaletteQuery).toBe('');
  });

  it('narrows settings mode strings safely', () => {
    expect(isSettingsMode('advanced')).toBe(true);
    expect(isSettingsMode('invalid')).toBe(false);
  });
});
