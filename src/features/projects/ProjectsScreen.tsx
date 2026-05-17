import type { JSX } from 'react';
import { Link } from '@tanstack/react-router';
import { BookOpen, Drama, Filter, MessageSquare, Plus, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { projectPath, routePaths } from '@app/routing/routePaths';
import { Badge, IconButton, SegmentedControl, StatusChip, TextInput } from '@shared/ui';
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

const projectModeIcons = {
  Chat: MessageSquare,
  Roleplay: Drama,
  Story: BookOpen,
} as const;

export function ProjectsScreen(): JSX.Element {
  const { t } = useTranslation();

  return (
    <section className={styles.screen} aria-labelledby="projects-title">
      <header className={styles.header}>
        <h1 id="projects-title">{t('routes.projects.title')}</h1>
        <Link
          className={styles.newProjectLink}
          to={routePaths.newProject}
          aria-label={t('common.newProject')}
          title={t('common.newProject')}
        >
          <Plus size={18} aria-hidden="true" />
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
        <IconButton className={styles.filterButton} label={t('routes.projects.filter')}>
          <Filter size={16} aria-hidden="true" />
        </IconButton>
      </div>
      <div className={styles.list}>
        {sampleProjects.map((project) => {
          const ModeIcon = projectModeIcons[project.mode];
          const statusLabel = t(project.statusTranslationKey);

          return (
            <Link className={styles.projectRow} key={project.id} to={projectPath(project.id)}>
              <span
                className={styles.identity}
                aria-label={t('routes.projects.identityLabel', { name: project.name })}
              >
                <strong>{project.name}</strong>
                <span
                  className={styles.updated}
                  aria-label={t('routes.projects.updatedLabel', { value: project.updated })}
                >
                  {project.updated}
                </span>
              </span>
              <span
                className={styles.meta}
                aria-label={t('routes.projects.metadataLabel', { name: project.name })}
              >
                {project.tags.map((tag) => (
                  <Badge key={tag}>{tag}</Badge>
                ))}
                <Badge className={styles.modeBadge} tone="info" title={project.mode}>
                  <ModeIcon size={13} aria-hidden="true" />
                  {project.mode}
                </Badge>
                <StatusChip dotLabel={statusLabel} tone="warning">
                  {statusLabel}
                </StatusChip>
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
