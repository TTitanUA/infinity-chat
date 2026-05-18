import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@shared/ui';
import styles from './SetupScreen.module.css';

type SetupScreenProps = {
  readonly onCompleted?: () => void;
};

export function SetupScreen({ onCompleted }: SetupScreenProps): JSX.Element {
  const { t } = useTranslation();

  async function handleComplete(): Promise<void> {
    await window.infinity.setup.complete({
      dataDirectoryConfirmed: true,
      locale: 'ru',
      providerMode: 'mock',
    });
    onCompleted?.();
  }

  return (
    <div className={styles.screen}>
      <section className={styles.content} aria-labelledby="setup-title">
        <h1 id="setup-title">{t('routes.setup.title')}</h1>
        <p>{t('routes.setup.description')}</p>
        <Button onClick={() => void handleComplete()} variant="primary">
          {t('routes.setup.primaryAction')}
        </Button>
      </section>
    </div>
  );
}
