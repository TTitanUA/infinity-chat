import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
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
import { projectSessionPath, routePaths } from '@app/routing/routePaths';
import { MemoryReviewDrawer } from '@features/memory';
import { StoryProjectHub } from '@features/story';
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
import { ProjectSearchOverlay } from './ProjectSearchOverlay';
import { ProjectSettingsOverlay } from './ProjectSettingsOverlay';
import styles from './ProjectWorkspace.module.css';

type ProjectScreenProps = {
  readonly projectId: string;
};

type Project = NonNullable<IpcResponse<'projects:get'>>;
type ProjectLocalOverlay = 'memory' | 'projectSettings' | 'search';
type ProjectSessionsLoadStatus = 'loaded' | 'error';

type ProjectHubLoadState =
  | {
      readonly project: null;
      readonly sessions: readonly ProjectSessionListItem[];
      readonly status: 'loading';
    }
  | {
      readonly project: Project;
      readonly sessions: readonly ProjectSessionListItem[];
      readonly sessionsStatus: ProjectSessionsLoadStatus;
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

const sessionStatusFilters: readonly SessionStatusFilter[] = ['active', 'archived', 'all'];

function isSessionStatusFilter(value: string): value is SessionStatusFilter {
  return sessionStatusFilters.includes(value as SessionStatusFilter);
}

async function readProjectHubState(projectId: string): Promise<ProjectHubLoadState> {
  const [projectResult, sessionsResult] = await Promise.allSettled([
    window.infinity.projects.get({ id: projectId }),
    window.infinity.sessions.list({ projectId }),
  ]);

  if (projectResult.status === 'rejected' || !projectResult.value) {
    return { project: null, sessions: [], status: 'error' };
  }

  return {
    project: projectResult.value,
    sessions: sessionsResult.status === 'fulfilled' ? sessionsResult.value : [],
    sessionsStatus: sessionsResult.status === 'fulfilled' ? 'loaded' : 'error',
    status: 'loaded',
  };
}

export function ProjectScreen({ projectId }: ProjectScreenProps): JSX.Element {
  return <ProjectScreenBody key={projectId} projectId={projectId} />;
}

function ProjectScreenBody({ projectId }: ProjectScreenProps): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const currentProjectIdRef = useRef(projectId);
  const loadRequestIdRef = useRef(0);
  const mountedRef = useRef(false);
  const [loadState, setLoadState] = useState<ProjectHubLoadState>({
    project: null,
    sessions: [],
    status: 'loading',
  });
  const [sessionFilter, setSessionFilter] = useState<SessionStatusFilter>('active');
  const [renameTarget, setRenameTarget] = useState<ProjectSessionListItem | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ProjectSessionListItem | null>(null);
  const [activeProjectOverlay, setActiveProjectOverlay] = useState<ProjectLocalOverlay | null>(
    null,
  );
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [modalMutationError, setModalMutationError] = useState<string | null>(null);

  const loadProject = useCallback(async (targetProjectId: string): Promise<boolean> => {
    const requestId = loadRequestIdRef.current + 1;
    loadRequestIdRef.current = requestId;
    setLoadState({ project: null, sessions: [], status: 'loading' });

    const nextState = await readProjectHubState(targetProjectId);

    if (
      !mountedRef.current ||
      loadRequestIdRef.current !== requestId ||
      currentProjectIdRef.current !== targetProjectId
    ) {
      return false;
    }

    setLoadState(nextState);
    return nextState.status === 'loaded';
  }, []);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      loadRequestIdRef.current += 1;
    };
  }, []);

  useEffect(() => {
    currentProjectIdRef.current = projectId;
    const requestId = loadRequestIdRef.current + 1;
    loadRequestIdRef.current = requestId;

    async function loadInitialProject(): Promise<void> {
      const nextState = await readProjectHubState(projectId);

      if (
        mountedRef.current &&
        loadRequestIdRef.current === requestId &&
        currentProjectIdRef.current === projectId
      ) {
        setLoadState(nextState);
      }
    }

    void loadInitialProject();

    return () => {
      loadRequestIdRef.current += 1;
    };
  }, [projectId]);

  const sessionStatusSegments = useMemo(
    () =>
      sessionStatusFilters.map((status) => ({
        id: status,
        label:
          status === 'all' ? t('routes.projects.all') : t(`routes.project.sessionStatus.${status}`),
      })),
    [t],
  );
  const filteredSessions =
    loadState.status === 'loaded' && loadState.sessionsStatus === 'loaded'
      ? filterProjectSessions(loadState.sessions, sessionFilter)
      : [];

  function handleSessionStatusSelect(value: string): void {
    if (isSessionStatusFilter(value)) {
      setSessionFilter(value);
    }
  }

  async function handleCreateSession(): Promise<void> {
    setMutationError(null);

    if (loadState.status !== 'loaded') {
      return;
    }

    try {
      let session: IpcResponse<'sessions:create'>;

      if (loadState.project.type === 'chat') {
        session = await window.infinity.sessions.create({
          projectId,
          title: t('routes.project.defaultSessionTitle'),
        });
      } else if (loadState.project.type === 'interactive-story') {
        session = await window.infinity.storyScenes.create({
          projectId,
          title: t('routes.project.defaultStorySceneTitle'),
        });
      } else {
        setMutationError(t('routes.project.sessionMutationError'));
        return;
      }

      if (currentProjectIdRef.current !== projectId) {
        return;
      }

      const refreshed = await loadProject(projectId);

      if (refreshed && currentProjectIdRef.current === projectId) {
        await navigate({ to: projectSessionPath(projectId, session.id) });
      }
    } catch {
      if (currentProjectIdRef.current === projectId) {
        setMutationError(t('routes.project.sessionMutationError'));
      }
    }
  }

  async function handleProjectSearchJump(messageId: string, sessionId: string): Promise<void> {
    setActiveProjectOverlay(null);
    await navigate({
      to: projectSessionPath(projectId, sessionId),
      search: { messageId },
    });
  }

  function openRenameDialog(session: ProjectSessionListItem): void {
    setMutationError(null);
    setModalMutationError(null);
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
      if (currentProjectIdRef.current !== projectId) {
        return;
      }

      setRenameTarget(null);
      setModalMutationError(null);
      await loadProject(projectId);
    } catch {
      if (currentProjectIdRef.current === projectId) {
        setModalMutationError(t('routes.project.sessionMutationError'));
      }
    }
  }

  async function updateSessionStatus(
    session: ProjectSessionListItem,
    status: ProjectSessionListItem['status'],
  ): Promise<void> {
    setMutationError(null);

    try {
      await window.infinity.sessions.update({
        id: session.id,
        status,
      });
      if (currentProjectIdRef.current === projectId) {
        await loadProject(projectId);
      }
    } catch {
      if (currentProjectIdRef.current === projectId) {
        setMutationError(t('routes.project.sessionMutationError'));
      }
    }
  }

  async function handleDeleteSession(): Promise<void> {
    if (!deleteTarget) {
      return;
    }

    setMutationError(null);
    setModalMutationError(null);

    try {
      await window.infinity.sessions.delete({ id: deleteTarget.id });
      if (currentProjectIdRef.current !== projectId) {
        return;
      }

      setDeleteTarget(null);
      setModalMutationError(null);
      await loadProject(projectId);
    } catch {
      if (currentProjectIdRef.current === projectId) {
        setModalMutationError(t('routes.project.sessionMutationError'));
      }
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

    if (project.type === 'interactive-story') {
      return (
        <StoryProjectHub
          onProjectChanged={async () => {
            await loadProject(projectId);
          }}
          onProjectSettingsOpen={() => setActiveProjectOverlay('projectSettings')}
          project={project}
        />
      );
    }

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
            <IconButton
              label={t('routes.project.projectSettings')}
              onClick={() => setActiveProjectOverlay('projectSettings')}
            >
              <SlidersHorizontal size={17} aria-hidden="true" />
            </IconButton>
            <IconButton
              label={t('routes.project.projectMemory')}
              onClick={() => setActiveProjectOverlay('memory')}
            >
              <Brain size={17} aria-hidden="true" />
            </IconButton>
            <IconButton
              label={t('routes.project.projectSearch')}
              onClick={() => setActiveProjectOverlay('search')}
            >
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

    if (loadState.sessionsStatus === 'error') {
      return <p className={styles.message}>{t('routes.project.sessionsLoadError')}</p>;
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
                  label={t('routes.project.renameSessionWithTitle', { name: session.title })}
                  onClick={() => openRenameDialog(session)}
                >
                  <Pencil size={15} aria-hidden="true" />
                </IconButton>
                {session.status === 'archived' ? (
                  <IconButton
                    label={t('routes.project.restoreSessionWithTitle', { name: session.title })}
                    onClick={() => void updateSessionStatus(session, 'active')}
                  >
                    <RotateCcw size={15} aria-hidden="true" />
                  </IconButton>
                ) : (
                  <IconButton
                    label={t('routes.project.archiveSessionWithTitle', { name: session.title })}
                    onClick={() => void updateSessionStatus(session, 'archived')}
                  >
                    <Archive size={15} aria-hidden="true" />
                  </IconButton>
                )}
                <IconButton
                  label={t('routes.project.deleteSessionWithTitle', { name: session.title })}
                  onClick={() => {
                    setModalMutationError(null);
                    setDeleteTarget(session);
                  }}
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

  const workspaceClassName =
    loadState.status === 'loaded' && loadState.project.type === 'interactive-story'
      ? `${styles.workspace} ${styles.storyWorkspace}`
      : styles.workspace;

  return (
    <section
      className={workspaceClassName}
      aria-labelledby={loadState.status === 'loaded' ? 'project-title' : undefined}
    >
      {renderContent()}
      {activeProjectOverlay === 'search' ? (
        <ProjectSearchOverlay
          onClose={() => setActiveProjectOverlay(null)}
          onJumpToMessage={handleProjectSearchJump}
          projectId={projectId}
        />
      ) : null}
      {activeProjectOverlay === 'memory' ? (
        <MemoryReviewDrawer
          onClose={() => setActiveProjectOverlay(null)}
          projectId={projectId}
          sessionId={null}
        />
      ) : null}
      {activeProjectOverlay === 'projectSettings' ? (
        <ProjectSettingsOverlay
          onClose={() => setActiveProjectOverlay(null)}
          onDeleted={() => {
            setActiveProjectOverlay(null);
            void navigate({ to: routePaths.projects });
          }}
          onProjectChanged={() => {
            if (currentProjectIdRef.current === projectId) {
              void loadProject(projectId);
            }
          }}
          projectId={projectId}
        />
      ) : null}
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
                {modalMutationError ? (
                  <StatusChip
                    className={styles.modalError}
                    dotLabel={modalMutationError}
                    role="alert"
                    tone="warning"
                  >
                    {modalMutationError}
                  </StatusChip>
                ) : null}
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
              {modalMutationError ? (
                <StatusChip
                  className={styles.modalError}
                  dotLabel={modalMutationError}
                  role="alert"
                  tone="warning"
                >
                  {modalMutationError}
                </StatusChip>
              ) : null}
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
