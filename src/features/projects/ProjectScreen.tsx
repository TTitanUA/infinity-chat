import { useCallback, useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import {
  Archive,
  Brain,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { projectSessionPath } from '@app/routing/routePaths';
import type { IpcResponse } from '@shared/ipc';
import {
  Badge,
  Button,
  Field,
  FormActions,
  IconButton,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  SegmentedControl,
  StatusChip,
  TextInput,
} from '@shared/ui';
import { formatProjectLastOpened, getProjectStatus } from './project-list-model';
import {
  filterProjectSessions,
  getSessionActivityAt,
  getSessionStatus,
  type ProjectSessionListItem,
  type SessionStatusFilter,
} from './project-session-list-model';
import styles from './ProjectWorkspace.module.css';

type ProjectScreenProps = {
  readonly projectId: string;
};

type Project = NonNullable<IpcResponse<'projects:get'>>;

type ProjectHubLoadState =
  | {
      readonly project: null;
      readonly sessions: readonly ProjectSessionListItem[];
      readonly status: 'loading';
    }
  | {
      readonly project: Project;
      readonly sessions: readonly ProjectSessionListItem[];
      readonly status: 'loaded';
    }
  | {
      readonly project: null;
      readonly sessions: readonly ProjectSessionListItem[];
      readonly status: 'error';
    };

const projectTypeLabels: Record<Project['type'], string> = {
  chat: 'routes.projects.type.chat',
  'interactive-story': 'routes.projects.type.interactiveStory',
  roleplay: 'routes.projects.type.roleplay',
};

const sessionStatusFilters: readonly SessionStatusFilter[] = ['active', 'archived'];

function isSessionStatusFilter(value: string): value is SessionStatusFilter {
  return sessionStatusFilters.includes(value as SessionStatusFilter);
}

export function ProjectScreen({ projectId }: ProjectScreenProps): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [loadState, setLoadState] = useState<ProjectHubLoadState>({
    project: null,
    sessions: [],
    status: 'loading',
  });
  const [sessionFilter, setSessionFilter] = useState<SessionStatusFilter>('active');
  const [renameTarget, setRenameTarget] = useState<ProjectSessionListItem | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ProjectSessionListItem | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);

  const loadProject = useCallback(async () => {
    setLoadState({ project: null, sessions: [], status: 'loading' });

    try {
      const [project, sessions] = await Promise.all([
        window.infinity.projects.get({ id: projectId }),
        window.infinity.sessions.list({ projectId }),
      ]);

      if (!project) {
        setLoadState({ project: null, sessions: [], status: 'error' });
        return;
      }

      setLoadState({ project, sessions, status: 'loaded' });
    } catch {
      setLoadState({ project: null, sessions: [], status: 'error' });
    }
  }, [projectId]);

  useEffect(() => {
    let cancelled = false;

    async function loadScopedProject(): Promise<void> {
      setLoadState({ project: null, sessions: [], status: 'loading' });

      try {
        const [project, sessions] = await Promise.all([
          window.infinity.projects.get({ id: projectId }),
          window.infinity.sessions.list({ projectId }),
        ]);

        if (cancelled) {
          return;
        }

        if (!project) {
          setLoadState({ project: null, sessions: [], status: 'error' });
          return;
        }

        setLoadState({ project, sessions, status: 'loaded' });
      } catch {
        if (!cancelled) {
          setLoadState({ project: null, sessions: [], status: 'error' });
        }
      }
    }

    void loadScopedProject();

    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const sessionStatusSegments = useMemo(
    () =>
      sessionStatusFilters.map((status) => ({
        id: status,
        label: t(`routes.project.sessionStatus.${status}`),
      })),
    [t],
  );
  const filteredSessions =
    loadState.status === 'loaded' ? filterProjectSessions(loadState.sessions, sessionFilter) : [];

  function handleSessionStatusSelect(value: string): void {
    if (isSessionStatusFilter(value)) {
      setSessionFilter(value);
    }
  }

  async function handleCreateSession(): Promise<void> {
    setMutationError(null);

    try {
      const session = await window.infinity.sessions.create({
        projectId,
        title: t('routes.project.defaultSessionTitle'),
      });

      await loadProject();
      await navigate({ to: projectSessionPath(projectId, session.id) });
    } catch {
      setMutationError(t('routes.project.sessionMutationError'));
    }
  }

  function openRenameDialog(session: ProjectSessionListItem): void {
    setMutationError(null);
    setRenameDraft(session.title);
    setRenameTarget(session);
  }

  async function handleRenameSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (!renameTarget) {
      return;
    }

    const title = renameDraft.trim();

    if (!title) {
      return;
    }

    setMutationError(null);

    try {
      await window.infinity.sessions.update({
        id: renameTarget.id,
        title,
      });
      setRenameTarget(null);
      await loadProject();
    } catch {
      setMutationError(t('routes.project.sessionMutationError'));
    }
  }

  async function updateSessionStatus(
    session: ProjectSessionListItem,
    status: SessionStatusFilter,
  ): Promise<void> {
    setMutationError(null);

    try {
      await window.infinity.sessions.update({
        id: session.id,
        status,
      });
      await loadProject();
    } catch {
      setMutationError(t('routes.project.sessionMutationError'));
    }
  }

  async function handleDeleteSession(): Promise<void> {
    if (!deleteTarget) {
      return;
    }

    setMutationError(null);

    try {
      await window.infinity.sessions.delete({ id: deleteTarget.id });
      setDeleteTarget(null);
      await loadProject();
    } catch {
      setMutationError(t('routes.project.sessionMutationError'));
    }
  }

  function renderContent(): JSX.Element {
    if (loadState.status === 'loading') {
      return <p className={styles.message}>{t('routes.project.loading')}</p>;
    }

    if (loadState.status === 'error') {
      return <p className={styles.message}>{t('routes.project.loadError')}</p>;
    }

    const { project } = loadState;
    const projectStatus = getProjectStatus(project);
    const projectStatusLabel = t(`routes.projects.status.${projectStatus.labelKey}`);

    return (
      <>
        <header className={styles.header}>
          <div className={styles.titleBlock}>
            <h1 id="project-title">{project.title}</h1>
            <div className={styles.metadata} aria-label={t('routes.project.metadata')}>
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
                <Badge className={styles.metadataBadge} title={t('routes.projects.nsfw')}>
                  {t('routes.projects.nsfw')}
                </Badge>
              ) : null}
              <StatusChip
                className={styles.statusChip}
                dotLabel={projectStatusLabel}
                title={projectStatusLabel}
                tone={projectStatus.tone}
              >
                {projectStatusLabel}
              </StatusChip>
            </div>
          </div>
          <div
            className={styles.topActions}
            role="toolbar"
            aria-label={t('routes.project.actions')}
          >
            <IconButton label={t('routes.project.createSession')} onClick={handleCreateSession}>
              <Plus size={17} aria-hidden="true" />
            </IconButton>
            <IconButton label={t('routes.project.projectSettings')}>
              <SlidersHorizontal size={17} aria-hidden="true" />
            </IconButton>
            <IconButton label={t('routes.project.projectMemory')}>
              <Brain size={17} aria-hidden="true" />
            </IconButton>
            <IconButton label={t('routes.project.projectSearch')}>
              <Search size={17} aria-hidden="true" />
            </IconButton>
          </div>
        </header>
        {mutationError ? <p className={styles.mutationError}>{mutationError}</p> : null}
        <section className={styles.sessionSection} aria-labelledby="project-sessions-title">
          <div className={styles.sessionHeader}>
            <h2 id="project-sessions-title">{t('routes.project.sessionList')}</h2>
            <SegmentedControl
              ariaLabel={t('routes.project.sessionStatusFilter')}
              onSelect={handleSessionStatusSelect}
              selectedId={sessionFilter}
              segments={sessionStatusSegments}
            />
          </div>
          {renderSessions(filteredSessions)}
        </section>
      </>
    );
  }

  function renderSessions(sessions: readonly ProjectSessionListItem[]): JSX.Element {
    if (loadState.status !== 'loaded') {
      return <></>;
    }

    if (loadState.sessions.length === 0) {
      return <p className={styles.message}>{t('routes.project.noSessions')}</p>;
    }

    if (sessions.length === 0) {
      return (
        <p className={styles.message}>
          {sessionFilter === 'active'
            ? t('routes.project.noActiveSessions')
            : t('routes.project.noArchivedSessions')}
        </p>
      );
    }

    return (
      <div className={styles.sessionList}>
        {sessions.map((session) => {
          const status = getSessionStatus(session);
          const statusLabel = t(`routes.project.sessionStatusLabel.${status.labelKey}`);
          const activityAt = formatProjectLastOpened(getSessionActivityAt(session), new Date(), {
            never: t('routes.project.sessionDate.never'),
            today: t('routes.projects.date.today'),
            yesterday: t('routes.projects.date.yesterday'),
          });

          return (
            <div className={styles.sessionRow} key={session.id}>
              <Link className={styles.sessionLink} to={projectSessionPath(projectId, session.id)}>
                <span className={styles.sessionIdentity}>
                  <strong>{session.title}</strong>
                  <span className={styles.updated}>{activityAt}</span>
                </span>
                <span className={styles.sessionMeta}>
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
              <div
                className={styles.rowActions}
                role="group"
                aria-label={t('routes.project.sessionActions', { name: session.title })}
              >
                <IconButton
                  label={t('routes.project.renameSession')}
                  onClick={() => openRenameDialog(session)}
                >
                  <Pencil size={15} aria-hidden="true" />
                </IconButton>
                {session.status === 'archived' ? (
                  <IconButton
                    label={t('routes.project.restoreSession')}
                    onClick={() => void updateSessionStatus(session, 'active')}
                  >
                    <RotateCcw size={15} aria-hidden="true" />
                  </IconButton>
                ) : (
                  <IconButton
                    label={t('routes.project.archiveSession')}
                    onClick={() => void updateSessionStatus(session, 'archived')}
                  >
                    <Archive size={15} aria-hidden="true" />
                  </IconButton>
                )}
                <IconButton
                  label={t('routes.project.deleteSession')}
                  onClick={() => setDeleteTarget(session)}
                  tone="danger"
                >
                  <Trash2 size={15} aria-hidden="true" />
                </IconButton>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <section className={styles.workspace} aria-labelledby="project-title">
      {renderContent()}
      {renameTarget ? (
        <ModalBackdrop>
          <ModalDialog labelledBy="rename-session-title">
            <form className={styles.modalForm} onSubmit={handleRenameSubmit}>
              <ModalHeader
                closeLabel={t('common.cancel')}
                onClose={() => setRenameTarget(null)}
                title={t('routes.project.renameSession')}
                titleId="rename-session-title"
              />
              <ModalBody>
                <Field label={t('routes.project.sessionTitleLabel')}>
                  <TextInput
                    aria-label={t('routes.project.sessionTitleLabel')}
                    onChange={(event) => setRenameDraft(event.target.value)}
                    value={renameDraft}
                  />
                </Field>
              </ModalBody>
              <ModalFooter>
                <FormActions>
                  <Button onClick={() => setRenameTarget(null)}>{t('common.cancel')}</Button>
                  <Button
                    disabled={renameDraft.trim().length === 0}
                    type="submit"
                    variant="primary"
                  >
                    {t('routes.project.saveSession')}
                  </Button>
                </FormActions>
              </ModalFooter>
            </form>
          </ModalDialog>
        </ModalBackdrop>
      ) : null}
      {deleteTarget ? (
        <ModalBackdrop>
          <ModalDialog labelledBy="delete-session-title">
            <ModalHeader
              closeLabel={t('common.cancel')}
              onClose={() => setDeleteTarget(null)}
              title={t('routes.project.deleteSessionTitle')}
              titleId="delete-session-title"
            />
            <ModalBody>
              <p className={styles.modalText}>
                {t('routes.project.deleteSessionDescription', { name: deleteTarget.title })}
              </p>
            </ModalBody>
            <ModalFooter>
              <FormActions>
                <Button onClick={() => setDeleteTarget(null)}>{t('common.cancel')}</Button>
                <Button onClick={handleDeleteSession} variant="primary">
                  {t('routes.project.confirmDelete')}
                </Button>
              </FormActions>
            </ModalFooter>
          </ModalDialog>
        </ModalBackdrop>
      ) : null}
    </section>
  );
}
