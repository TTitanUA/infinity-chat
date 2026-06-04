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
  | 'projectSettings'
  | 'search'
  | 'storyCodex'
  | 'storyCharacterAssistant'
  | 'storyDraftAssistant'
  | 'storyLocationAssistant'
  | 'storyParametersAssistant'
  | 'storySceneAssistant';

export type UiStoreState = {
  readonly activeOverlay: UiOverlay | null;
  readonly commandPaletteQuery: string;
  readonly settingsMode: SettingsMode;
  readonly closeOverlay: () => void;
  readonly openOverlay: (overlay: UiOverlay) => void;
  readonly resetUiState: () => void;
  readonly setCommandPaletteQuery: (query: string) => void;
  readonly setSettingsMode: (mode: SettingsMode) => void;
};

const initialUiState = {
  activeOverlay: null,
  commandPaletteQuery: '',
  settingsMode: 'basic',
} satisfies Pick<UiStoreState, 'activeOverlay' | 'commandPaletteQuery' | 'settingsMode'>;

export const useUiStore = create<UiStoreState>()((set) => ({
  ...initialUiState,
  closeOverlay: () => set({ activeOverlay: null, commandPaletteQuery: '' }),
  openOverlay: (overlay) =>
    set((state) => ({
      activeOverlay: overlay,
      commandPaletteQuery: overlay === 'commandPalette' ? state.commandPaletteQuery : '',
    })),
  resetUiState: () => set(initialUiState),
  setCommandPaletteQuery: (commandPaletteQuery) => set({ commandPaletteQuery }),
  setSettingsMode: (settingsMode) => set({ settingsMode }),
}));

export const selectActiveOverlay = (state: UiStoreState): UiOverlay | null => state.activeOverlay;

export const selectCommandPaletteQuery = (state: UiStoreState): string => state.commandPaletteQuery;

export const selectSetCommandPaletteQuery = (state: UiStoreState): ((query: string) => void) =>
  state.setCommandPaletteQuery;

export const selectSettingsMode = (state: UiStoreState): SettingsMode => state.settingsMode;

export const selectSetSettingsMode = (state: UiStoreState): ((mode: SettingsMode) => void) =>
  state.setSettingsMode;

export function isSettingsMode(value: string): value is SettingsMode {
  return settingsModes.some((mode) => mode === value);
}
