import type { JSX } from 'react';
import { useUiStore } from '@app/state';
import { SettingsSurface } from './SettingsSurface';
import styles from './SettingsScreen.module.css';

type SettingsOverlayProps = {
  readonly onClose: () => void;
};

export function SettingsOverlay({ onClose }: SettingsOverlayProps): JSX.Element {
  const openOverlay = useUiStore((state) => state.openOverlay);

  return (
    <div className={styles.backdrop}>
      <SettingsSurface onClose={onClose} onOpenOverlay={openOverlay} />
    </div>
  );
}
