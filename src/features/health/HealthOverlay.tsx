import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalBackdrop, ModalBody, ModalDialog, ModalHeader } from '@shared/ui';
import { HealthStatusContent } from './HealthScreen';
import styles from './HealthScreen.module.css';

type HealthOverlayProps = {
  readonly onClose: () => void;
};

export function HealthOverlay({ onClose }: HealthOverlayProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <ModalBackdrop className={styles.backdropVariant}>
      <ModalDialog
        className={styles.overlaySurface}
        labelledBy="health-title"
      >
        <ModalHeader
          closeLabel={t('routes.health.close')}
          onClose={onClose}
          title={t('routes.health.title')}
          titleId="health-title"
        />
        <ModalBody className={styles.overlayBody}>
          <HealthStatusContent />
        </ModalBody>
      </ModalDialog>
    </ModalBackdrop>
  );
}
