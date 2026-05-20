import { create } from 'zustand';

export const settingsModes = ['basic', 'advanced', 'expert'] as const;

export type SettingsMode = (typeof settingsModes)[number];

export type UiOverlay =
  | 'backgroundJobs'
  | 'commandPalette'
  | 'files'
  | 'health'
  | 'journal'
  | 'memory'
  | 'search'
  | 'settings';

export type UiStoreState = {
  readonly activeOverlay: UiOverlay | null;
  readonly settingsMode: SettingsMode;
  readonly closeOverlay: () => void;
  readonly openOverlay: (overlay: UiOverlay) => void;
  readonly resetUiState: () => void;
  readonly setSettingsMode: (mode: SettingsMode) => void;
};

const initialUiState = {
  activeOverlay: null,
  settingsMode: 'basic',
} satisfies Pick<UiStoreState, 'activeOverlay' | 'settingsMode'>;

export const useUiStore = create<UiStoreState>()((set) => ({
  ...initialUiState,
  closeOverlay: () => set({ activeOverlay: null }),
  openOverlay: (overlay) => set({ activeOverlay: overlay }),
  resetUiState: () => set(initialUiState),
  setSettingsMode: (settingsMode) => set({ settingsMode }),
}));

export const selectActiveOverlay = (state: UiStoreState): UiOverlay | null => state.activeOverlay;

export const selectSettingsMode = (state: UiStoreState): SettingsMode => state.settingsMode;

export const selectSetSettingsMode = (state: UiStoreState): ((mode: SettingsMode) => void) =>
  state.setSettingsMode;

export function isSettingsMode(value: string): value is SettingsMode {
  return settingsModes.some((mode) => mode === value);
}
