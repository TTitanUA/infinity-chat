import type { JSX } from 'react';
import { Send } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge, ComposerBase, IconButton } from '@shared/ui';
import styles from './ProjectWorkspace.module.css';

type ProjectScreenProps = {
  readonly projectId: string;
};

export function ProjectScreen({ projectId }: ProjectScreenProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <section className={styles.workspace} aria-labelledby="project-title">
      <div className={styles.center}>
        <Badge tone="info">{projectId}</Badge>
        <h1 id="project-title">{t('routes.project.title')}</h1>
        <p>{t('routes.project.description')}</p>
      </div>
      <ComposerBase
        aria-label={t('composer.placeholder')}
        placeholder={t('composer.placeholder')}
        trailingActions={
          <IconButton label={t('composer.send')}>
            <Send size={17} aria-hidden="true" />
          </IconButton>
        }
      />
    </section>
  );
}
