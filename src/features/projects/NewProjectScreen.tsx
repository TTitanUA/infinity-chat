import type { JSX } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { routePaths } from '@app/routing/routePaths';
import { Button, ModalSurface } from '@shared/ui';
import styles from './NewProjectScreen.module.css';

export function NewProjectScreen(): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className={styles.screen}>
      <ModalSurface labelledBy="new-project-title">
        <h1 id="new-project-title">{t('routes.newProject.title')}</h1>
        <p>{t('routes.newProject.description')}</p>
        <footer className={styles.actions}>
          <Link className={styles.cancelLink} to={routePaths.projects}>
            {t('common.cancel')}
          </Link>
          <Button variant="primary">{t('common.done')}</Button>
        </footer>
      </ModalSurface>
    </div>
  );
}
