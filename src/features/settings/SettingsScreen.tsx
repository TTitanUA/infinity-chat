import type { JSX } from 'react';
import { SettingsSurface } from './SettingsSurface';
import styles from './SettingsScreen.module.css';

export function SettingsScreen(): JSX.Element {
  return (
    <div className={styles.screen}>
      <SettingsSurface />
    </div>
  );
}
