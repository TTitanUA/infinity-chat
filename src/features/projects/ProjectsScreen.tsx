import { useEffect, useMemo, useState, type ChangeEvent, type JSX } from 'react';
import { Link } from '@tanstack/react-router';
import { Filter, Plus, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { projectPath, routePaths } from '@app/routing/routePaths';
import type { IpcResponse } from '@shared/ipc';
import { Badge, IconButton, SegmentedControl, StatusChip, TextInput } from '@shared/ui';
import {
  filterProjects,
  formatProjectLastOpened,
  getProjectStatus,
  type ProjectListItem,
  type ProjectTypeFilter,
} from './project-list-model';
import styles from './ProjectsScreen.module.css';

const ADVANCED_FILTERS_ID = 'projects-advanced-filters';

type ProjectsLoadState =
  | {
      readonly status: 'loading';
      readonly projects: readonly ProjectListItem[];
    }
  | {
      readonly status: 'loaded';
      readonly projects: readonly ProjectListItem[];
    }
  | {
      readonly status: 'error';
      readonly projects: readonly ProjectListItem[];
    };

const projectTypeLabels: Record<ProjectListItem['type'], string> = {
  chat: 'routes.projects.type.chat',
  'interactive-story': 'routes.projects.type.interactiveStory',
  roleplay: 'routes.projects.type.roleplay',
};

const projectTypeFilterOptions: readonly ProjectTypeFilter[] = [
  'all',
  'chat',
  'interactive-story',
  'roleplay',
];

function getProjectTypeFilterLabelKey(type: ProjectTypeFilter): string {
  if (type === 'all') {
    return 'routes.projects.all';
  }

  return projectTypeLabels[type];
}

function isProjectTypeFilter(value: string): value is ProjectTypeFilter {
  return projectTypeFilterOptions.includes(value as ProjectTypeFilter);
}

export function ProjectsScreen(): JSX.Element {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<ProjectTypeFilter>('all');
  const [advancedFilterVisible, setAdvancedFilterVisible] = useState(false);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [includeNsfw, setIncludeNsfw] = useState(false);
  const [needsAttentionOnly, setNeedsAttentionOnly] = useState(false);
  const [loadState, setLoadState] = useState<ProjectsLoadState>({
    projects: [],
    status: 'loading',
  });

  useEffect(() => {
    let cancelled = false;

    async function loadProjects(): Promise<void> {
      setLoadState({ projects: [], status: 'loading' });

      try {
        const projects: IpcResponse<'projects:list'> = await window.infinity.projects.list(
          includeArchived ? { includeArchived: true } : undefined,
        );

        if (!cancelled) {
          setLoadState({ projects, status: 'loaded' });
        }
      } catch {
        if (!cancelled) {
          setLoadState({ projects: [], status: 'error' });
        }
      }
    }

    void loadProjects();

    return () => {
      cancelled = true;
    };
  }, [includeArchived]);

  const filteredProjects = useMemo(
    () =>
      filterProjects(loadState.projects, {
        includeArchived,
        includeNsfw,
        needsAttentionOnly,
        query,
        type: selectedTypeFilter,
      }),
    [
      includeArchived,
      includeNsfw,
      loadState.projects,
      needsAttentionOnly,
      query,
      selectedTypeFilter,
    ],
  );
  const projectTypeSegments = useMemo(
    () =>
      projectTypeFilterOptions.map((type) => ({
        id: type,
        label: t(getProjectTypeFilterLabelKey(type)),
      })),
    [t],
  );

  function updateQuery(event: ChangeEvent<HTMLInputElement>): void {
    setQuery(event.target.value);
  }

  function handleProjectTypeFilterSelect(value: string): void {
    if (isProjectTypeFilter(value)) {
      setSelectedTypeFilter(value);
    }
  }

  function renderContent(): JSX.Element {
    if (loadState.status === 'loading') {
      return <p className={styles.message}>{t('routes.projects.loading')}</p>;
    }

    if (loadState.status === 'error') {
      return <p className={styles.message}>{t('routes.projects.loadError')}</p>;
    }

    if (loadState.projects.length === 0) {
      return <p className={styles.message}>{t('routes.projects.empty')}</p>;
    }

    if (filteredProjects.length === 0) {
      return <p className={styles.message}>{t('routes.projects.filteredEmpty')}</p>;
    }

    return (
      <div className={styles.list}>
        {filteredProjects.map((project) => {
          const status = getProjectStatus(project);
          const statusLabel = t(`routes.projects.status.${status.labelKey}`);
          const lastOpened = formatProjectLastOpened(project.lastOpenedAt, new Date(), {
            never: t('routes.projects.date.never'),
            today: t('routes.projects.date.today'),
            yesterday: t('routes.projects.date.yesterday'),
          });

          return (
            <Link className={styles.projectRow} key={project.id} to={projectPath(project.id)}>
              <span
                className={styles.identity}
                aria-label={t('routes.projects.identityLabel', { name: project.title })}
              >
                <strong>{project.title}</strong>
                <span
                  className={styles.updated}
                  aria-label={t('routes.projects.updatedLabel', { value: lastOpened })}
                >
                  {lastOpened}
                </span>
              </span>
              <span
                className={styles.meta}
                aria-label={t('routes.projects.metadataLabel', { name: project.title })}
              >
                <Badge
                  className={styles.metadataBadge}
                  tone="info"
                  title={t(projectTypeLabels[project.type])}
                >
                  {t(projectTypeLabels[project.type])}
                </Badge>
                {project.tags.map((tag) => (
                  <Badge className={styles.metadataBadge} key={tag} title={tag}>
                    {tag}
                  </Badge>
                ))}
                <Badge
                  className={`${styles.metadataBadge} ${styles.languageBadge}`}
                  title={project.language}
                >
                  {project.language}
                </Badge>
                {project.nsfw ? (
                  <Badge
                    className={`${styles.metadataBadge} ${styles.nsfwBadge}`}
                    title={t('routes.projects.nsfw')}
                  >
                    {t('routes.projects.nsfw')}
                  </Badge>
                ) : null}
                <StatusChip
                  className={styles.statusChip}
                  dotLabel={statusLabel}
                  title={statusLabel}
                  tone={status.tone}
                >
                  {statusLabel}
                </StatusChip>
              </span>
            </Link>
          );
        })}
      </div>
    );
  }

  return (
    <section className={styles.screen} aria-labelledby="projects-title">
      <header className={styles.header}>
        <h1 id="projects-title">{t('routes.projects.title')}</h1>
        <Link
          className={styles.newProjectLink}
          to={routePaths.newProject}
          title={t('common.newProject')}
        >
          <Plus size={17} aria-hidden="true" />
          <span>{t('common.newProject')}</span>
        </Link>
      </header>
      <div className={styles.toolbar}>
        <label className={styles.searchBox}>
          <Search size={17} aria-hidden="true" />
          <TextInput
            aria-label={t('common.search')}
            onChange={updateQuery}
            placeholder={t('routes.projects.searchPlaceholder')}
            value={query}
          />
        </label>
        <SegmentedControl
          className={styles.typeFilter ?? ''}
          ariaLabel={t('routes.projects.filter')}
          onSelect={handleProjectTypeFilterSelect}
          selectedId={selectedTypeFilter}
          segments={projectTypeSegments}
        />
        <IconButton
          aria-controls={ADVANCED_FILTERS_ID}
          aria-expanded={advancedFilterVisible}
          className={styles.filterButton}
          label={t('routes.projects.advancedFilterToggle')}
          onClick={() => setAdvancedFilterVisible((visible) => !visible)}
        >
          <Filter size={16} aria-hidden="true" />
        </IconButton>
      </div>
      {advancedFilterVisible ? (
        <div className={styles.advancedFilters} id={ADVANCED_FILTERS_ID}>
          <label className={styles.checkboxLabel}>
            <input
              checked={includeNsfw}
              onChange={(event) => setIncludeNsfw(event.target.checked)}
              type="checkbox"
            />
            <span>{t('routes.projects.includeNsfw')}</span>
          </label>
          <label className={styles.checkboxLabel}>
            <input
              checked={includeArchived}
              onChange={(event) => setIncludeArchived(event.target.checked)}
              type="checkbox"
            />
            <span>{t('routes.projects.includeArchived')}</span>
          </label>
          <label className={styles.checkboxLabel}>
            <input
              checked={needsAttentionOnly}
              onChange={(event) => setNeedsAttentionOnly(event.target.checked)}
              type="checkbox"
            />
            <span>{t('routes.projects.needsAttentionOnly')}</span>
          </label>
        </div>
      ) : null}
      {renderContent()}
    </section>
  );
}
