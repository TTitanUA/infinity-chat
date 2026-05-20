import type { JSX } from 'react';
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
  sortMemoryItems,
} from './memory-review-model';
import styles from './MemoryReviewOverlay.module.css';

type MemoryItem = IpcResponse<'memory:listProjectMemory'>[number];
type MemoryCandidate = IpcResponse<'memory:listCandidates'>[number];
type MemoryEvent = IpcResponse<'memory:listEvents'>[number];
type BackgroundJob = IpcResponse<'jobs:listActive'>[number];
type MemoryType = IpcRequest<'memory:createManual'>['type'];
type MemoryScope = IpcRequest<'memory:createManual'>['scopeType'];
type ActiveTab = 'items' | 'candidates' | 'events';

type ManualDraft = {
  readonly content: string;
  readonly pinned: boolean;
  readonly priority: string;
  readonly scopeType: MemoryScope;
  readonly type: MemoryType;
};

type EditDraft = {
  readonly content: string;
  readonly priority: string;
  readonly type: MemoryType;
};

type MemoryReviewOverlayProps = {
  readonly onClose: () => void;
  readonly projectId: string;
  readonly sessionId: string | null;
};

const defaultManualDraft: ManualDraft = {
  content: '',
  pinned: false,
  priority: '0',
  scopeType: 'project',
  type: 'fact',
};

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
  const [manualDraft, setManualDraft] = useState<ManualDraft>(defaultManualDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<EditDraft>({
    content: '',
    priority: '0',
    type: 'fact',
  });

  const projectMemoryQuery = useQuery({
    queryKey: memoryQueryKeys.projectMemory(projectId, sessionId),
    queryFn: () => window.infinity.memory.listProjectMemory({ projectId, sessionId }),
  });
  const candidatesQuery = useQuery({
    queryKey: memoryQueryKeys.candidates(projectId, sessionId),
    queryFn: () => window.infinity.memory.listCandidates({ projectId, sessionId }),
  });
  const eventsQuery = useQuery({
    queryKey: memoryQueryKeys.events(projectId, sessionId),
    queryFn: () =>
      window.infinity.memory.listEvents({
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
    () => sortMemoryItems(projectMemoryQuery.data ?? []),
    [projectMemoryQuery.data],
  );

  const invalidateMemoryQueries = (): void => {
    void queryClient.invalidateQueries({
      queryKey: memoryQueryKeys.projectMemory(projectId, sessionId),
    });
    void queryClient.invalidateQueries({
      queryKey: memoryQueryKeys.candidates(projectId, sessionId),
    });
    void queryClient.invalidateQueries({
      queryKey: memoryQueryKeys.events(projectId, sessionId),
    });
    void queryClient.invalidateQueries({ queryKey: memoryQueryKeys.activeJobs() });
  };

  const createManualMutation = useMutation({
    mutationFn: (draft: ManualDraft) =>
      window.infinity.memory.createManual({
        projectId,
        sessionId,
        scopeType: draft.scopeType,
        type: draft.type,
        priority: toPriority(draft.priority),
        content: draft.content.trim(),
        pinned: draft.pinned,
      }),
    onSuccess: () => {
      setManualDraft(defaultManualDraft);
      invalidateMemoryQueries();
    },
  });
  const updateMutation = useMutation({
    mutationFn: (input: IpcRequest<'memory:update'>) => window.infinity.memory.update(input),
    onSuccess: () => {
      setEditingId(null);
      invalidateMemoryQueries();
    },
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => window.infinity.memory.delete({ id }),
    onSuccess: invalidateMemoryQueries,
  });
  const approveMutation = useMutation({
    mutationFn: (candidateId: string) =>
      window.infinity.memory.approveCandidate({ candidateId, priority: 0, pinned: false }),
    onSuccess: invalidateMemoryQueries,
  });
  const rejectMutation = useMutation({
    mutationFn: (candidateId: string) => window.infinity.memory.rejectCandidate({ candidateId }),
    onSuccess: invalidateMemoryQueries,
  });
  const extractMutation = useMutation({
    mutationFn: () => {
      if (sessionId === null) {
        throw new Error('Session is required for memory extraction.');
      }

      return window.infinity.memory.extractCandidates({ projectId, sessionId });
    },
    onSuccess: invalidateMemoryQueries,
  });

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

  function handleManualSubmit(): void {
    if (manualDraft.content.trim().length === 0 || createManualMutation.isPending) {
      return;
    }

    createManualMutation.mutate(manualDraft);
  }

  function startEditing(item: MemoryItem): void {
    setEditingId(item.id);
    setEditDraft({
      content: item.content,
      priority: String(item.priority),
      type: item.type,
    });
  }

  function saveEdit(item: MemoryItem): void {
    const content = editDraft.content.trim();

    if (content.length === 0 || updateMutation.isPending) {
      return;
    }

    updateMutation.mutate({
      id: item.id,
      content,
      priority: toPriority(editDraft.priority),
      type: editDraft.type,
    });
  }

  const hasLoadError = projectMemoryQuery.isError || candidatesQuery.isError || eventsQuery.isError;
  const hasMutationError =
    createManualMutation.isError ||
    updateMutation.isError ||
    deleteMutation.isError ||
    approveMutation.isError ||
    rejectMutation.isError ||
    extractMutation.isError;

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

        <ManualMemoryForm
          draft={manualDraft}
          isPending={createManualMutation.isPending}
          onChange={setManualDraft}
          onSubmit={handleManualSubmit}
        />

        <div className={styles.statusRow}>
          {activeExtractionJob === undefined ? <span /> : <StatusChip dotLabel={t('memory.extracting')} tone="info">{t('memory.extracting')}</StatusChip>}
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
            editingId={editingId}
            editDraft={editDraft}
            isLoading={projectMemoryQuery.isLoading}
            items={items}
            onDelete={(id) => deleteMutation.mutate(id)}
            onEditChange={setEditDraft}
            onPin={(item) => updateMutation.mutate({ id: item.id, pinned: !item.pinned })}
            onSave={saveEdit}
            onStartEdit={startEditing}
          />
        ) : null}
        {activeTab === 'candidates' ? (
          <CandidateList
            candidates={candidatesQuery.data ?? []}
            isLoading={candidatesQuery.isLoading}
            onApprove={(id) => approveMutation.mutate(id)}
            onReject={(id) => rejectMutation.mutate(id)}
          />
        ) : null}
        {activeTab === 'events' ? (
          <EventList events={eventsQuery.data ?? []} isLoading={eventsQuery.isLoading} />
        ) : null}
      </ModalSurface>
    </div>
  );
}

function ManualMemoryForm({
  draft,
  isPending,
  onChange,
  onSubmit,
}: {
  readonly draft: ManualDraft;
  readonly isPending: boolean;
  readonly onChange: (draft: ManualDraft) => void;
  readonly onSubmit: () => void;
}): JSX.Element {
  const { t } = useTranslation();

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label className={styles.field}>
        {t('memory.fields.content')}
        <textarea
          aria-label={t('memory.fields.content')}
          onChange={(event) => onChange({ ...draft, content: event.currentTarget.value })}
          value={draft.content}
        />
      </label>
      <label className={styles.field}>
        {t('memory.fields.type')}
        <select
          onChange={(event) => onChange({ ...draft, type: event.currentTarget.value as MemoryType })}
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
        {t('memory.fields.priority')}
        <input
          onChange={(event) => onChange({ ...draft, priority: event.currentTarget.value })}
          type="number"
          value={draft.priority}
        />
      </label>
      <label className={styles.checkField}>
        <input
          checked={draft.pinned}
          onChange={(event) => onChange({ ...draft, pinned: event.currentTarget.checked })}
          type="checkbox"
        />
        {t('memory.pin')}
      </label>
      <Button disabled={isPending || draft.content.trim().length === 0} type="submit" variant="primary">
        <Plus size={16} aria-hidden="true" />
        {t('memory.add')}
      </Button>
    </form>
  );
}

function MemoryItemList({
  editingId,
  editDraft,
  isLoading,
  items,
  onDelete,
  onEditChange,
  onPin,
  onSave,
  onStartEdit,
}: {
  readonly editingId: string | null;
  readonly editDraft: EditDraft;
  readonly isLoading: boolean;
  readonly items: readonly MemoryItem[];
  readonly onDelete: (id: string) => void;
  readonly onEditChange: (draft: EditDraft) => void;
  readonly onPin: (item: MemoryItem) => void;
  readonly onSave: (item: MemoryItem) => void;
  readonly onStartEdit: (item: MemoryItem) => void;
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
      {items.map((item) => (
        <li className={styles.row} key={item.id}>
          <div className={styles.identity}>
            {editingId === item.id ? (
              <EditMemoryFields draft={editDraft} onChange={onEditChange} />
            ) : (
              <p className={styles.content}>{item.content}</p>
            )}
            <div className={styles.meta}>
              <span>{describeMemoryScope(item.scopeType)}</span>
              <span>{describeMemoryType(item.type)}</span>
              <span>{buildMemorySourceLabel(item)}</span>
              <span>{t('memory.priority', { value: item.priority })}</span>
            </div>
            <div className={styles.badges}>
              {item.pinned ? <Badge tone="info">{t('memory.pinned')}</Badge> : null}
              {formatConfidence(item.confidence) === null ? null : (
                <Badge>{t('memory.confidence', { value: formatConfidence(item.confidence) })}</Badge>
              )}
            </div>
          </div>
          <div className={styles.rowActions}>
            {editingId === item.id ? (
              <IconButton label={t('memory.save')} onClick={() => onSave(item)}>
                <Check size={16} aria-hidden="true" />
              </IconButton>
            ) : (
              <IconButton label={t('memory.edit')} onClick={() => onStartEdit(item)}>
                <Pencil size={16} aria-hidden="true" />
              </IconButton>
            )}
            <IconButton label={item.pinned ? t('memory.unpin') : t('memory.pin')} onClick={() => onPin(item)}>
              {item.pinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />}
            </IconButton>
            <IconButton label={t('memory.delete')} onClick={() => onDelete(item.id)} tone="danger">
              <Trash2 size={16} aria-hidden="true" />
            </IconButton>
          </div>
        </li>
      ))}
    </ol>
  );
}

function EditMemoryFields({
  draft,
  onChange,
}: {
  readonly draft: EditDraft;
  readonly onChange: (draft: EditDraft) => void;
}): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className={styles.form}>
      <label className={styles.field}>
        {t('memory.fields.content')}
        <textarea
          aria-label={t('memory.fields.editContent')}
          onChange={(event) => onChange({ ...draft, content: event.currentTarget.value })}
          value={draft.content}
        />
      </label>
      <label className={styles.field}>
        {t('memory.fields.type')}
        <select
          onChange={(event) => onChange({ ...draft, type: event.currentTarget.value as MemoryType })}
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
        {t('memory.fields.priority')}
        <input
          onChange={(event) => onChange({ ...draft, priority: event.currentTarget.value })}
          type="number"
          value={draft.priority}
        />
      </label>
    </div>
  );
}

function CandidateList({
  candidates,
  isLoading,
  onApprove,
  onReject,
}: {
  readonly candidates: readonly MemoryCandidate[];
  readonly isLoading: boolean;
  readonly onApprove: (id: string) => void;
  readonly onReject: (id: string) => void;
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
      {candidates.map((candidate) => (
        <li className={styles.row} key={candidate.id}>
          <div className={styles.identity}>
            <p className={styles.content}>{candidate.content}</p>
            <div className={styles.meta}>
              <span>{describeMemoryScope(candidate.scopeType)}</span>
              <span>{describeMemoryType(candidate.type)}</span>
              <span>{buildMemorySourceLabel({ sourceType: candidate.sourceType })}</span>
            </div>
            <div className={styles.badges}>
              <StatusChip dotLabel={describeCandidateStatus(candidate.status)} tone="info">
                {describeCandidateStatus(candidate.status)}
              </StatusChip>
              {formatConfidence(candidate.confidence) === null ? null : (
                <Badge>{t('memory.confidence', { value: formatConfidence(candidate.confidence) })}</Badge>
              )}
            </div>
          </div>
          <div className={styles.rowActions}>
            <Button onClick={() => onApprove(candidate.id)} variant="primary">
              <Check size={16} aria-hidden="true" />
              {t('memory.approve')}
            </Button>
            <Button onClick={() => onReject(candidate.id)}>
              <X size={16} aria-hidden="true" />
              {t('memory.reject')}
            </Button>
          </div>
        </li>
      ))}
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
            <p className={styles.detail}>{formatDateTime(event.createdAt)}</p>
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

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}
