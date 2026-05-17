import type { JSX } from 'react';
import { Link } from '@tanstack/react-router';
import { Filter, Plus, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { projectPath, routePaths } from '@app/routing/routePaths';
import { Badge, Button, SegmentedControl, StatusChip, TextInput } from '@shared/ui';
import styles from './ProjectsScreen.module.css';

const sampleProjects = [
  {
    id: 'personal-assistant',
    mode: 'Chat',
    name: 'Personal Assistant',
    statusTranslationKey: 'routes.projects.status.providerRequired',
    tags: ['local-first', 'memory'],
    updated: 'Сегодня',
  },
  {
    id: 'worldbuilding-notes',
    mode: 'Story',
    name: 'Worldbuilding Notes',
    statusTranslationKey: 'routes.projects.status.draft',
    tags: ['story', 'lore'],
    updated: 'Вчера',
  },
  {
    id: 'roleplay-lab',
    mode: 'Roleplay',
    name: 'Roleplay Lab',
    statusTranslationKey: 'routes.projects.status.draft',
    tags: ['npc', 'dialogue'],
    updated: 'Пн',
  },
] as const;

export function ProjectsScreen(): JSX.Element {
  const { t } = useTranslation();

  return (
    <section className={styles.screen} aria-labelledby="projects-title">
      <header className={styles.header}>
        <h1 id="projects-title">{t('routes.projects.title')}</h1>
        <Link className={styles.newProjectLink} to={routePaths.newProject}>
          <Plus size={17} aria-hidden="true" />
          {t('common.newProject')}
        </Link>
      </header>
      <div className={styles.toolbar}>
        <label className={styles.searchBox}>
          <Search size={17} aria-hidden="true" />
          <TextInput
            aria-label={t('common.search')}
            placeholder={t('routes.projects.searchPlaceholder')}
          />
        </label>
        <SegmentedControl
          ariaLabel={t('routes.projects.filter')}
          onSelect={() => undefined}
          selectedId="all"
          segments={[
            { id: 'all', label: t('routes.projects.all') },
            { id: 'chat', label: t('routes.projects.chat') },
            { id: 'story', label: t('routes.projects.story') },
            { id: 'roleplay', label: t('routes.projects.roleplay') },
          ]}
        />
        <Button>
          <Filter size={16} aria-hidden="true" />
          {t('routes.projects.filter')}
        </Button>
      </div>
      <div className={styles.list}>
        {sampleProjects.map((project) => {
          const statusLabel = t(project.statusTranslationKey);

          return (
            <Link className={styles.projectRow} key={project.id} to={projectPath(project.id)}>
              <strong>{project.name}</strong>
              <span className={styles.meta}>
                {project.tags.map((tag) => (
                  <Badge key={tag}>{tag}</Badge>
                ))}
              </span>
              <span className={styles.muted}>{project.mode}</span>
              <span className={styles.muted}>{project.updated}</span>
              <StatusChip dotLabel={statusLabel} tone="warning">
                {statusLabel}
              </StatusChip>
              <span className={styles.open}>{t('common.open')}</span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
