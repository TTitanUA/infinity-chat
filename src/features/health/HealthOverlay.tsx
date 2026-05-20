import type { JSX } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IconButton, ModalSurface } from '@shared/ui';
import styles from './HealthScreen.module.css';

type HealthOverlayProps = {
  readonly onClose: () => void;
};

export function HealthOverlay({ onClose }: HealthOverlayProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className={styles.screen}>
      <ModalSurface
        aria-modal="true"
        className={styles.content}
        labelledBy="health-title"
        role="dialog"
      >
        <header>
          <h1 id="health-title">{t('routes.health.title')}</h1>
          <IconButton label={t('routes.health.close')} onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        </header>
      </ModalSurface>
    </div>
  );
}
