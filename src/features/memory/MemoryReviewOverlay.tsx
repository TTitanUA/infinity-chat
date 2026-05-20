import type { FormEvent, JSX } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Brain, Check, Pencil, Pin, PinOff, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { Badge, Button, IconButton, ModalSurface, SegmentedControl, StatusChip } from '@shared/ui';
import { memoryQueryKeys } from './memory-query-keys';
import {
  buildMemorySourceLabel,
  describeCandidateStatus,
  describeMemoryEventType,
  describeMemoryScope,
  describeMemoryType,
  formatConfidence,
  sortMemoryItemsForReview,
} from './memory-review-model';
import styles from './MemoryReviewOverlay.module.css';

type MemoryItem = IpcResponse<'memory:listProjectMemory'>[number];
type MemoryCandidate = IpcResponse<'memory:listCandidates'>[number];
type MemoryEvent = IpcResponse<'memory:listEvents'>[number];
type BackgroundJob = IpcResponse<'jobs:listActive'>[number];
type MemoryScope = MemoryItem['scopeType'];
type MemoryType = MemoryItem['type'];
type ActiveTab = 'items' | 'candidates' | 'events';

type FormDraft = {
  readonly editingMemoryId: string | null;
  readonly content: string;
  readonly pinned: boolean;
  readonly priority: string;
  readonly scopeType: Extract<MemoryScope, 'project' | 'session' | 'user'>;
  readonly type: MemoryType;
};

type MemoryReviewOverlayProps = {
  readonly onClose: () => void;
  readonly projectId: string;
  readonly sessionId: string | null;
};

const defaultDraft: FormDraft = {
  content: '',
  editingMemoryId: null,
  pinned: false,
  priority: '0',
  scopeType: 'project',
  type: 'fact',
};

const manualScopes: readonly FormDraft['scopeType'][] = ['project', 'session', 'user'];
const memoryTypes: readonly MemoryType[] = [
  'fact',
  'preference',
  'rule',
  'note',
  'project-state',
  'session-state',
];

export function MemoryReviewOverlay({
  onClose,
  projectId,
  sessionId,
}: MemoryReviewOverlayProps): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<ActiveTab>('items');
  const [draft, setDraft] = useState<FormDraft>(defaultDraft);
  const [pendingCandidateIds, setPendingCandidateIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [pendingMemoryActionIds, setPendingMemoryActionIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const projectMemoryQuery = useQuery({
    queryKey: memoryQueryKeys.projectMemory(projectId, sessionId),
    queryFn: () => window.infinity.memory.listProjectMemory({ projectId, sessionId }),
  });
  const candidatesQuery = useQuery({
    queryKey: memoryQueryKeys.candidates(projectId, sessionId),
    queryFn: () =>
      window.infinity.memory.listCandidates({ projectId, sessionId, status: 'pending' }),
  });
  const eventsQuery = useQuery({
    queryKey: memoryQueryKeys.events(projectId, sessionId),
    queryFn: () =>
      window.infinity.memory.listEvents({
        limit: 50,
        projectId,
        ...(sessionId === null ? {} : { sessionId }),
      }),
  });
  const activeJobsQuery = useQuery({
    queryKey: memoryQueryKeys.activeJobs(),
    queryFn: () => window.infinity.jobs.listActive(),
    refetchInterval: 1500,
  });

  const activeExtractionJob = useMemo(
    () => findActiveExtractionJob(activeJobsQuery.data ?? [], projectId, sessionId),
    [activeJobsQuery.data, projectId, sessionId],
  );
  const items = useMemo(
    () => sortMemoryItemsForReview(projectMemoryQuery.data ?? []),
    [projectMemoryQuery.data],
  );

  const invalidateMemoryQueries = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: memoryQueryKeys.projectMemory(projectId, sessionId),
      }),
      queryClient.invalidateQueries({
        queryKey: memoryQueryKeys.candidates(projectId, sessionId),
      }),
      queryClient.invalidateQueries({
        queryKey: memoryQueryKeys.events(projectId, sessionId),
      }),
      queryClient.invalidateQueries({ queryKey: memoryQueryKeys.activeJobs() }),
    ]);
  };

  const createManualMutation = useMutation({
    mutationFn: (input: IpcRequest<'memory:createManual'>) =>
      window.infinity.memory.createManual(input),
    onSuccess: () => {
      setDraft(defaultDraft);
      void invalidateMemoryQueries();
    },
  });
  const formUpdateMutation = useMutation({
    mutationFn: (input: IpcRequest<'memory:update'>) => window.infinity.memory.update(input),
    onSuccess: () => {
      setDraft(defaultDraft);
      void invalidateMemoryQueries();
    },
  });
  const rowPinMutation = useMutation({
    mutationFn: (input: IpcRequest<'memory:update'>) => window.infinity.memory.update(input),
    onMutate: (input) => {
      setPendingMemoryActionIds((current) => new Set(current).add(input.id));

      const pinned = input.pinned;

      if (pinned !== undefined) {
        setDraft((current) =>
          current.editingMemoryId === input.id ? { ...current, pinned } : current,
        );
      }
    },
    onSettled: async (_data, _error, input) => {
      await invalidateMemoryQueries();
      setPendingMemoryActionIds((current) => withoutId(current, input.id));
    },
  });
  const deleteMutation = useMutation({
    mutationFn: (input: IpcRequest<'memory:delete'>) => window.infinity.memory.delete(input),
    onMutate: (input) => {
      setPendingMemoryActionIds((current) => new Set(current).add(input.id));
    },
    onSuccess: (_deleted, input) => {
      setDraft((current) => (current.editingMemoryId === input.id ? defaultDraft : current));
    },
    onSettled: async (_data, _error, input) => {
      await invalidateMemoryQueries();
      setPendingMemoryActionIds((current) => withoutId(current, input.id));
    },
  });
  const approveMutation = useMutation({
    mutationFn: (input: IpcRequest<'memory:approveCandidate'>) =>
      window.infinity.memory.approveCandidate(input),
    onMutate: (input) => {
      setPendingCandidateIds((current) => new Set(current).add(input.candidateId));
    },
    onSettled: async (_data, _error, input) => {
      await invalidateMemoryQueries();
      setPendingCandidateIds((current) => withoutId(current, input.candidateId));
    },
  });
  const rejectMutation = useMutation({
    mutationFn: (input: IpcRequest<'memory:rejectCandidate'>) =>
      window.infinity.memory.rejectCandidate(input),
    onMutate: (input) => {
      setPendingCandidateIds((current) => new Set(current).add(input.candidateId));
    },
    onSettled: async (_data, _error, input) => {
      await invalidateMemoryQueries();
      setPendingCandidateIds((current) => withoutId(current, input.candidateId));
    },
  });
  const extractMutation = useMutation({
    mutationFn: () => {
      if (sessionId === null) {
        throw new Error('Session is required for memory extraction.');
      }

      return window.infinity.memory.extractCandidates({ projectId, sessionId });
    },
    onSuccess: () => {
      void invalidateMemoryQueries();
    },
  });

  const isEditedMemoryActionPending =
    draft.editingMemoryId !== null && pendingMemoryActionIds.has(draft.editingMemoryId);
  const hasLoadError = projectMemoryQuery.isError || candidatesQuery.isError || eventsQuery.isError;
  const hasMutationError =
    createManualMutation.isError ||
    formUpdateMutation.isError ||
    rowPinMutation.isError ||
    deleteMutation.isError ||
    approveMutation.isError ||
    rejectMutation.isError ||
    extractMutation.isError;

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);

    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  function patchDraft(patch: Partial<FormDraft>): void {
    setDraft((current) => ({ ...current, ...patch }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();

    const content = draft.content.trim();
    const priority = toPriority(draft.priority);

    if (content.length === 0) {
      return;
    }

    if (draft.editingMemoryId !== null) {
      if (isEditedMemoryActionPending) {
        return;
      }

      formUpdateMutation.mutate({
        id: draft.editingMemoryId,
        content,
        pinned: draft.pinned,
        priority,
        type: draft.type,
      });
      return;
    }

    createManualMutation.mutate({
      content,
      pinned: draft.pinned,
      priority,
      projectId,
      scopeType: draft.scopeType,
      ...(draft.scopeType === 'session' && sessionId !== null ? { sessionId } : {}),
      type: draft.type,
    });
  }

  function startEditing(item: MemoryItem): void {
    setDraft({
      content: item.content,
      editingMemoryId: item.id,
      pinned: item.pinned,
      priority: String(item.priority),
      scopeType: item.scopeType === 'file' ? 'project' : item.scopeType,
      type: item.type,
    });
  }

  return (
    <div className={styles.backdrop}>
      <ModalSurface
        aria-modal="true"
        className={styles.surface}
        labelledBy="memory-title"
        role="dialog"
      >
        <header className={styles.header}>
          <div className={styles.titleBlock}>
            <h2 id="memory-title">{t('memory.title')}</h2>
            <p>{t('memory.description')}</p>
          </div>
          <IconButton label={t('memory.close')} onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        </header>

        <div className={styles.toolbar}>
          <SegmentedControl
            ariaLabel={t('memory.title')}
            className={styles.tabs ?? ''}
            onSelect={(id) => setActiveTab(id as ActiveTab)}
            selectedId={activeTab}
            segments={[
              { id: 'items', label: t('memory.tabs.items') },
              { id: 'candidates', label: t('memory.tabs.candidates') },
              { id: 'events', label: t('memory.tabs.events') },
            ]}
          />
          <div className={styles.toolbarActions}>
            <Button
              disabled={extractMutation.isPending || sessionId === null}
              onClick={() => extractMutation.mutate()}
            >
              <RefreshCw size={16} aria-hidden="true" />
              {t('memory.extract')}
            </Button>
          </div>
        </div>

        <MemoryForm
          draft={draft}
          isPending={
            createManualMutation.isPending ||
            formUpdateMutation.isPending ||
            isEditedMemoryActionPending
          }
          onChange={patchDraft}
          onSubmit={handleSubmit}
        />

        <div className={styles.statusRow}>
          {activeExtractionJob === undefined ? (
            <span className={styles.meta}>
              <Brain size={14} aria-hidden="true" />
              {t('memory.title')}
            </span>
          ) : (
            <StatusChip dotLabel={t('memory.extracting')} tone="info">
              {activeExtractionJob.userStatus}
            </StatusChip>
          )}
          {hasLoadError ? (
            <StatusChip dotLabel={t('memory.loadError')} tone="warning">
              {t('memory.loadError')}
            </StatusChip>
          ) : null}
          {hasMutationError ? (
            <StatusChip dotLabel={t('memory.mutationError')} tone="warning">
              {t('memory.mutationError')}
            </StatusChip>
          ) : null}
        </div>

        {activeTab === 'items' ? (
          <MemoryItemList
            isLoading={projectMemoryQuery.isLoading}
            items={items}
            onDelete={(item) => deleteMutation.mutate({ id: item.id })}
            onEdit={startEditing}
            onTogglePin={(item) => rowPinMutation.mutate({ id: item.id, pinned: !item.pinned })}
            pendingMemoryActionIds={pendingMemoryActionIds}
          />
        ) : null}
        {activeTab === 'candidates' ? (
          <CandidateList
            candidates={candidatesQuery.data ?? []}
            isLoading={candidatesQuery.isLoading}
            onApprove={(candidate) =>
              approveMutation.mutate({ candidateId: candidate.id, pinned: false, priority: 0 })
            }
            onReject={(candidate) => rejectMutation.mutate({ candidateId: candidate.id })}
            pendingCandidateIds={pendingCandidateIds}
          />
        ) : null}
        {activeTab === 'events' ? (
          <EventList events={eventsQuery.data ?? []} isLoading={eventsQuery.isLoading} />
        ) : null}
      </ModalSurface>
    </div>
  );
}

function MemoryForm({
  draft,
  isPending,
  onChange,
  onSubmit,
}: {
  readonly draft: FormDraft;
  readonly isPending: boolean;
  readonly onChange: (patch: Partial<FormDraft>) => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}): JSX.Element {
  const { t } = useTranslation();
  const contentLabel =
    draft.editingMemoryId === null ? t('memory.form.content') : t('memory.form.editContent');

  return (
    <form className={styles.form} onSubmit={onSubmit}>
      <label className={styles.field}>
        <span>{contentLabel}</span>
        <textarea
          aria-label={contentLabel}
          onChange={(event) => onChange({ content: event.currentTarget.value })}
          value={draft.content}
        />
      </label>
      {draft.editingMemoryId === null ? (
        <label className={styles.field}>
          <span>{t('memory.form.scope')}</span>
          <select
            aria-label={t('memory.form.scope')}
            onChange={(event) =>
              onChange({ scopeType: event.currentTarget.value as FormDraft['scopeType'] })
            }
            value={draft.scopeType}
          >
            {manualScopes.map((scope) => (
              <option key={scope} value={scope}>
                {describeMemoryScope(scope)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className={styles.field}>
        <span>{t('memory.form.type')}</span>
        <select
          aria-label={t('memory.form.type')}
          onChange={(event) => onChange({ type: event.currentTarget.value as MemoryType })}
          value={draft.type}
        >
          {memoryTypes.map((type) => (
            <option key={type} value={type}>
              {describeMemoryType(type)}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.field}>
        <span>{t('memory.form.priority')}</span>
        <input
          aria-label={t('memory.form.priority')}
          onChange={(event) => onChange({ priority: event.currentTarget.value })}
          type="number"
          value={draft.priority}
        />
      </label>
      <label className={styles.checkField}>
        <input
          aria-label={t('memory.form.pinned')}
          checked={draft.pinned}
          onChange={(event) => onChange({ pinned: event.currentTarget.checked })}
          type="checkbox"
        />
        <span>{t('memory.form.pinned')}</span>
      </label>
      <Button
        disabled={isPending || draft.content.trim().length === 0}
        type="submit"
        variant="primary"
      >
        {draft.editingMemoryId === null ? (
          <Plus size={16} aria-hidden="true" />
        ) : (
          <Pencil size={16} aria-hidden="true" />
        )}
        {draft.editingMemoryId === null ? t('memory.add') : t('memory.save')}
      </Button>
    </form>
  );
}

function MemoryItemList({
  isLoading,
  items,
  onDelete,
  onEdit,
  onTogglePin,
  pendingMemoryActionIds,
}: {
  readonly isLoading: boolean;
  readonly items: readonly MemoryItem[];
  readonly onDelete: (item: MemoryItem) => void;
  readonly onEdit: (item: MemoryItem) => void;
  readonly onTogglePin: (item: MemoryItem) => void;
  readonly pendingMemoryActionIds: ReadonlySet<string>;
}): JSX.Element {
  const { t } = useTranslation();

  if (isLoading) {
    return <p className={styles.quietState}>{t('memory.loading')}</p>;
  }

  if (items.length === 0) {
    return (
      <div className={styles.emptyState}>
        <Brain size={18} aria-hidden="true" />
        <p>{t('memory.empty')}</p>
      </div>
    );
  }

  return (
    <ol className={styles.list}>
      {items.map((item) => {
        const isMemoryActionPending = pendingMemoryActionIds.has(item.id);

        return (
          <li className={styles.row} key={item.id}>
            <div className={styles.identity}>
              <p className={styles.content}>{item.content}</p>
              <div className={styles.meta}>
                <span>{describeMemoryScope(item.scopeType)}</span>
                <span>{describeMemoryType(item.type)}</span>
                <span>{buildMemorySourceLabel(item)}</span>
                <span>{t('memory.priority', { value: item.priority })}</span>
              </div>
              <div className={styles.badges}>
                {item.pinned ? <Badge tone="info">{t('memory.pinned')}</Badge> : null}
                {formatConfidence(item.confidence) === null ? null : (
                  <Badge>
                    {t('memory.confidence', { value: formatConfidence(item.confidence) })}
                  </Badge>
                )}
              </div>
            </div>
            <div className={styles.rowActions}>
              <IconButton
                disabled={isMemoryActionPending}
                label={t('memory.edit')}
                onClick={() => onEdit(item)}
              >
                <Pencil size={16} aria-hidden="true" />
              </IconButton>
              <IconButton
                disabled={isMemoryActionPending}
                label={item.pinned ? t('memory.unpin') : t('memory.pin')}
                onClick={() => onTogglePin(item)}
              >
                {item.pinned ? (
                  <PinOff size={16} aria-hidden="true" />
                ) : (
                  <Pin size={16} aria-hidden="true" />
                )}
              </IconButton>
              <IconButton
                disabled={isMemoryActionPending}
                label={t('memory.delete')}
                onClick={() => onDelete(item)}
                tone="danger"
              >
                <Trash2 size={16} aria-hidden="true" />
              </IconButton>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function CandidateList({
  candidates,
  isLoading,
  onApprove,
  onReject,
  pendingCandidateIds,
}: {
  readonly candidates: readonly MemoryCandidate[];
  readonly isLoading: boolean;
  readonly onApprove: (candidate: MemoryCandidate) => void;
  readonly onReject: (candidate: MemoryCandidate) => void;
  readonly pendingCandidateIds: ReadonlySet<string>;
}): JSX.Element {
  const { t } = useTranslation();

  if (isLoading) {
    return <p className={styles.quietState}>{t('memory.loading')}</p>;
  }

  if (candidates.length === 0) {
    return <p className={styles.quietState}>{t('memory.noCandidates')}</p>;
  }

  return (
    <ol className={styles.list}>
      {candidates.map((candidate) => {
        const isCandidatePending = pendingCandidateIds.has(candidate.id);

        return (
          <li className={styles.row} key={candidate.id}>
            <div className={styles.identity}>
              <p className={styles.content}>{candidate.content}</p>
              <div className={styles.meta}>
                <span>{describeMemoryScope(candidate.scopeType)}</span>
                <span>{describeMemoryType(candidate.type)}</span>
                <span>{buildMemorySourceLabel(candidate)}</span>
              </div>
              <div className={styles.badges}>
                <StatusChip dotLabel={describeCandidateStatus(candidate.status)} tone="info">
                  {describeCandidateStatus(candidate.status)}
                </StatusChip>
                {formatConfidence(candidate.confidence) === null ? null : (
                  <Badge>
                    {t('memory.confidence', { value: formatConfidence(candidate.confidence) })}
                  </Badge>
                )}
              </div>
            </div>
            <div className={styles.rowActions}>
              <Button
                disabled={isCandidatePending}
                onClick={() => onApprove(candidate)}
                variant="primary"
              >
                <Check size={16} aria-hidden="true" />
                {t('memory.approve')}
              </Button>
              <Button disabled={isCandidatePending} onClick={() => onReject(candidate)}>
                <X size={16} aria-hidden="true" />
                {t('memory.reject')}
              </Button>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function EventList({
  events,
  isLoading,
}: {
  readonly events: readonly MemoryEvent[];
  readonly isLoading: boolean;
}): JSX.Element {
  const { t } = useTranslation();

  if (isLoading) {
    return <p className={styles.quietState}>{t('memory.loading')}</p>;
  }

  if (events.length === 0) {
    return <p className={styles.quietState}>{t('memory.noEvents')}</p>;
  }

  return (
    <ol className={styles.list}>
      {events.map((event) => (
        <li className={styles.row} key={event.id}>
          <div className={styles.identity}>
            <p className={styles.content}>{describeMemoryEventType(event.eventType)}</p>
            <time className={styles.detail} dateTime={event.createdAt}>
              {formatDateTime(event.createdAt)}
            </time>
          </div>
        </li>
      ))}
    </ol>
  );
}

function findActiveExtractionJob(
  jobs: readonly BackgroundJob[],
  projectId: string,
  sessionId: string | null,
): BackgroundJob | undefined {
  return jobs.find(
    (job) =>
      job.type === 'memory.extract' &&
      job.projectId === projectId &&
      job.sessionId === sessionId &&
      (job.status === 'queued' || job.status === 'running'),
  );
}

function toPriority(value: string): number {
  const priority = Number.parseInt(value, 10);

  return Number.isFinite(priority) ? priority : 0;
}

function withoutId(ids: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const nextIds = new Set(ids);
  nextIds.delete(id);

  return nextIds;
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}
