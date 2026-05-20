import type { SettingsMode } from '@app/state';

const modeRank: Record<SettingsMode, number> = {
  basic: 0,
  advanced: 1,
  expert: 2,
};

export function isVisibleInSettingsMode(
  minimumMode: SettingsMode,
  currentMode: SettingsMode,
): boolean {
  return modeRank[currentMode] >= modeRank[minimumMode];
}
