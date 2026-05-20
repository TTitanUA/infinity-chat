import type { JSX } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IconButton, ModalSurface } from '@shared/ui';
import { HealthStatusContent } from './HealthScreen';
import styles from './HealthScreen.module.css';

type HealthOverlayProps = {
  readonly onClose: () => void;
};

export function HealthOverlay({ onClose }: HealthOverlayProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className={styles.backdrop}>
      <ModalSurface
        aria-modal="true"
        className={styles.overlaySurface}
        labelledBy="health-title"
        role="dialog"
      >
        <header className={styles.overlayHeader}>
          <h2 id="health-title">{t('routes.health.title')}</h2>
          <IconButton label={t('routes.health.close')} onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        </header>
        <HealthStatusContent />
      </ModalSurface>
    </div>
  );
}
