import type { JSX } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IconButton, ModalSurface } from '@shared/ui';
import styles from './BackgroundJobsOverlay.module.css';

type BackgroundJobsOverlayProps = {
  readonly onClose: () => void;
};

export function BackgroundJobsOverlay({ onClose }: BackgroundJobsOverlayProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className={styles.backdrop}>
      <ModalSurface
        aria-modal="true"
        className={styles.surface}
        labelledBy="jobs-title"
        role="dialog"
      >
        <header className={styles.header}>
          <h2 id="jobs-title">{t('jobs.title')}</h2>
          <IconButton label={t('jobs.close')} onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        </header>
      </ModalSurface>
    </div>
  );
}
