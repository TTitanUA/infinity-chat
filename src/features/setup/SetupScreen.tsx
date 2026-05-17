import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@shared/ui';
import styles from './SetupScreen.module.css';

export function SetupScreen(): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className={styles.screen}>
      <section className={styles.content} aria-labelledby="setup-title">
        <h1 id="setup-title">{t('routes.setup.title')}</h1>
        <p>{t('routes.setup.description')}</p>
        <Button variant="primary">{t('routes.setup.primaryAction')}</Button>
      </section>
    </div>
  );
}
