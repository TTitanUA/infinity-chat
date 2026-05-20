import type { JSX } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IconButton, ModalSurface } from '@shared/ui';
import styles from './SettingsScreen.module.css';

type SettingsOverlayProps = {
  readonly onClose: () => void;
};

export function SettingsOverlay({ onClose }: SettingsOverlayProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className={styles.screen}>
      <ModalSurface
        aria-modal="true"
        className={styles.surface}
        labelledBy="settings-title"
        role="dialog"
      >
        <header className={styles.header}>
          <h1 id="settings-title">{t('routes.settings.title')}</h1>
          <IconButton label={t('routes.settings.close')} onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        </header>
      </ModalSurface>
    </div>
  );
}
