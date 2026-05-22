import type { JSX } from 'react';
import { SettingsSurface } from './SettingsSurface';
import styles from './SettingsScreen.module.css';

export type SettingsScreenProps = {
  readonly onBack?: (() => void) | undefined;
};

export function SettingsScreen({ onBack }: SettingsScreenProps): JSX.Element {
  return (
    <div className={styles.screen}>
      <SettingsSurface onBack={onBack} />
    </div>
  );
}
