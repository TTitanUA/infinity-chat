import type { JSX } from 'react';
import { Send } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge, ComposerBase, IconButton } from '@shared/ui';
import styles from './ProjectWorkspace.module.css';

type ProjectSessionScreenProps = {
  readonly projectId: string;
  readonly sessionId: string;
};

export function ProjectSessionScreen({
  projectId,
  sessionId,
}: ProjectSessionScreenProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <section className={styles.workspace} aria-labelledby="session-title">
      <div className={styles.center}>
        <div className={styles.chips}>
          <Badge tone="info">{projectId}</Badge>
          <Badge tone="success">{sessionId}</Badge>
        </div>
        <h1 id="session-title">{t('routes.session.title')}</h1>
        <p>{t('routes.session.description')}</p>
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
