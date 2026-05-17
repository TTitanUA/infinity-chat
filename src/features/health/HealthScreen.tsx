import type { JSX } from 'react';
import { Activity } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { StatusChip } from '@shared/ui';
import styles from './HealthScreen.module.css';

export function HealthScreen(): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className={styles.screen}>
      <section className={styles.content} aria-labelledby="health-title">
        <Activity size={32} aria-hidden="true" />
        <h1 id="health-title">{t('routes.health.title')}</h1>
        <p>{t('routes.health.description')}</p>
        <StatusChip dotLabel={t('titleBar.healthy')} tone="success">
          {t('titleBar.healthy')}
        </StatusChip>
      </section>
    </div>
  );
}
