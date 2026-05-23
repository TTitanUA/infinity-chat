import type { FormEvent, JSX, ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Brain,
  Check,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import {
  Badge,
  Button,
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
import { memoryQueryKeys } from './memory-query-keys';
import {
  buildCandidateProvenance,
  buildMemoryContextDebugState,
  buildMemorySourceLabel,
  describeCandidateConfidenceFilter,
  describeCandidateStatus,
  describeMemoryDebugFailureArea,
  describeMemoryDebugRunStatus,
  describeMemoryCombination,
  describeMemoryEventType,
  describeMemoryScope,
  describeMemoryScopeDetails,
  describeMemoryType,
  filterMemoryCandidatesForReview,
  filterMemoryItemsForReview,
  formatConfidence,
  getCandidateExtractorName,
  getMemoryTypesForScope,
  sortMemoryItemsForReview,
  type CandidateConfidenceFilter,
  type CandidateSourceFilter,
  type CandidateTypeFilter,
  type MemoryContextDebugState,
  type MemoryDebugMemoryRef,
} from './memory-review-model';
import styles from './MemoryReviewOverlay.module.css';

type MemoryItem = IpcResponse<'memory:listProjectMemory'>[number];
type MemoryCandidate = IpcResponse<'memory:listCandidates'>[number];
type MemoryEvent = IpcResponse<'memory:listEvents'>[number];
type BackgroundJob = IpcResponse<'jobs:listActive'>[number];
type MemoryScope = MemoryItem['scopeType'];
type MemoryType = MemoryItem['type'];
type ActiveTab = 'items' | 'candidates' | 'events' | 'context';
type WritableMemoryScope = Extract<MemoryScope, 'project' | 'session' | 'user'>;
type MemoryScopeFilter = MemoryScope | 'all';

type FormDraft = {
  readonly editingMemoryId: string | null;
  readonly content: string;
  readonly pinned: boolean;
  readonly priority: string;
  readonly scopeType: WritableMemoryScope;
  readonly type: MemoryType;
};

type MemoryReviewDrawerProps = {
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

const manualScopes: readonly WritableMemoryScope[] = ['project', 'session', 'user'];
const memoryScopeFilters: readonly MemoryScopeFilter[] = [
  'all',
  'user',
  'project',
  'session',
  'file',
];
const candidateSourceFilters: readonly Exclude<CandidateSourceFilter, 'all'>[] = [
  'message',
  'file',
  'summary',
];
const candidateTypeFilters: readonly MemoryType[] = [
  'fact',
  'preference',
  'rule',
  'note',
  'project-state',
  'session-state',
];
const candidateConfidenceFilters: readonly CandidateConfidenceFilter[] = [
  'all',
  'high',
  'medium',
  'low',
  'unknown',
];

function describeMemoryScopeFilter(scope: MemoryScopeFilter, allLabel: string): string {
  if (scope === 'all') {
    return allLabel;
  }

  if (scope === 'user') {
    return 'Пол...';
  }

  return describeMemoryScope(scope);
}

export function MemoryReviewDrawer({
  onClose,
  projectId,
  sessionId,
}: MemoryReviewDrawerProps): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<ActiveTab>('items');
  const [draft, setDraft] = useState<FormDraft>(defaultDraft);
  const draftRef = useRef(draft);
  const [draftOpen, setDraftOpen] = useState(false);
  const [selectedMemory, setSelectedMemory] = useState<MemoryItem | null>(null);
  const [selectedCandidate, setSelectedCandidate] = useState<MemoryCandidate | null>(null);
  const [memoryPendingDelete, setMemoryPendingDelete] = useState<MemoryItem | null>(null);
  const [memoryQuery, setMemoryQuery] = useState('');
  const [candidateQuery, setCandidateQuery] = useState('');
  const [memoryScopeFilter, setMemoryScopeFilter] = useState<MemoryScopeFilter>('all');
  const [candidateSourceFilter, setCandidateSourceFilter] = useState<CandidateSourceFilter>('all');
  const [candidateTypeFilter, setCandidateTypeFilter] = useState<CandidateTypeFilter>('all');
  const [candidateConfidenceFilter, setCandidateConfidenceFilter] =
    useState<CandidateConfidenceFilter>('all');
  const debouncedMemoryQuery = useDebouncedValue(memoryQuery, 220);
  const debouncedCandidateQuery = useDebouncedValue(candidateQuery, 220);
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
  const projectConfigurationQuery = useQuery({
    queryKey: memoryQueryKeys.projectConfiguration(projectId),
    queryFn: () => window.infinity.projects.getConfiguration({ projectId }),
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
  const contextDebugQuery = useQuery({
    enabled: activeTab === 'context' && sessionId !== null,
    queryKey: memoryQueryKeys.contextDebug(projectId, sessionId),
    queryFn: () =>
      window.infinity.journal.list({
        projectId,
        ...(sessionId === null ? {} : { sessionId }),
        areas: ['chat'],
        limit: 30,
      }),
    refetchInterval: activeTab === 'context' && sessionId !== null ? 3000 : false,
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
    () =>
      filterMemoryItemsForReview(
        sortMemoryItemsForReview(projectMemoryQuery.data ?? []),
        debouncedMemoryQuery,
      ),
    [debouncedMemoryQuery, projectMemoryQuery.data],
  );
  const candidates = useMemo(
    () =>
      filterMemoryCandidatesForReview(candidatesQuery.data ?? [], {
        confidence: candidateConfidenceFilter,
        query: debouncedCandidateQuery,
        sourceType: candidateSourceFilter,
        type: candidateTypeFilter,
      }),
    [
      candidateConfidenceFilter,
      candidateSourceFilter,
      candidateTypeFilter,
      candidatesQuery.data,
      debouncedCandidateQuery,
    ],
  );
  const contextDebugState = useMemo(
    () =>
      buildMemoryContextDebugState({
        entries: contextDebugQuery.data?.entries ?? [],
        memoryItems: projectMemoryQuery.data ?? [],
      }),
    [contextDebugQuery.data?.entries, projectMemoryQuery.data],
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
      setDraftOpen(false);
      void invalidateMemoryQueries();
    },
  });
  const formUpdateMutation = useMutation({
    mutationFn: (input: IpcRequest<'memory:update'>) => window.infinity.memory.update(input),
    onSuccess: () => {
      setDraft(defaultDraft);
      setDraftOpen(false);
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
      setMemoryPendingDelete((current) => (current?.id === input.id ? null : current));
      setPendingMemoryActionIds((current) => new Set(current).add(input.id));
    },
    onSuccess: (_deleted, input) => {
      setMemoryPendingDelete((current) => (current?.id === input.id ? null : current));

      if (draftRef.current.editingMemoryId !== input.id) {
        return;
      }

      setDraft(defaultDraft);
      setDraftOpen(false);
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
    onSuccess: (_data, input) => {
      setSelectedCandidate((current) =>
        current !== null && current.id === input.candidateId ? null : current,
      );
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
    onSuccess: (_data, input) => {
      setSelectedCandidate((current) =>
        current !== null && current.id === input.candidateId ? null : current,
      );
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
  const updateProjectConfigurationMutation = useMutation({
    mutationFn: (input: IpcRequest<'projects:updateConfiguration'>) =>
      window.infinity.projects.updateConfiguration(input),
    onSuccess: (configuration) => {
      queryClient.setQueryData(memoryQueryKeys.projectConfiguration(projectId), configuration);
    },
  });

  const isEditedMemoryActionPending =
    draft.editingMemoryId !== null && pendingMemoryActionIds.has(draft.editingMemoryId);
  const hasLoadError =
    projectMemoryQuery.isError ||
    candidatesQuery.isError ||
    eventsQuery.isError ||
    (activeTab === 'context' && contextDebugQuery.isError);
  const hasMutationError =
    createManualMutation.isError ||
    formUpdateMutation.isError ||
    rowPinMutation.isError ||
    deleteMutation.isError ||
    approveMutation.isError ||
    rejectMutation.isError ||
    extractMutation.isError ||
    updateProjectConfigurationMutation.isError;
  const isExtractingMemory = extractMutation.isPending || activeExtractionJob !== undefined;
  const memoryStatusText =
    activeExtractionJob?.userStatus ??
    (extractMutation.isPending ? t('memory.extracting') : t('memory.title'));

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();

        if (memoryPendingDelete !== null) {
          setMemoryPendingDelete(null);
          return;
        }

        if (draftOpen || selectedMemory !== null || selectedCandidate !== null) {
          setDraftOpen(false);
          setSelectedMemory(null);
          setSelectedCandidate(null);
          return;
        }

        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);

    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [draftOpen, memoryPendingDelete, onClose, selectedCandidate, selectedMemory]);

  function patchDraft(patch: Partial<FormDraft>): void {
    setDraft((current) => {
      const nextDraft = { ...current, ...patch };
      const normalizedDraft =
        sessionId === null && nextDraft.scopeType === 'session'
          ? { ...nextDraft, scopeType: 'project' as const }
          : nextDraft;
      const availableTypes = getMemoryTypesForScope(normalizedDraft.scopeType);

      if (!availableTypes.includes(normalizedDraft.type)) {
        return { ...normalizedDraft, type: availableTypes[0] ?? 'fact' };
      }

      return normalizedDraft;
    });
  }

  function openCreateModal(): void {
    setDraft(defaultDraft);
    setDraftOpen(true);
  }

  function startEditing(item: MemoryItem): void {
    setSelectedMemory(null);
    setDraft({
      content: item.content,
      editingMemoryId: item.id,
      pinned: item.pinned,
      priority: String(item.priority),
      scopeType: item.scopeType === 'file' ? 'project' : item.scopeType,
      type: item.type,
    });
    setDraftOpen(true);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();

    const content = draft.content.trim();
    const priority = toPriority(draft.priority);

    if (content.length === 0) {
      return;
    }

    if (draft.editingMemoryId === null && draft.scopeType === 'session' && sessionId === null) {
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

  function handleMemorySelectionToggle(memoryId: string, checked: boolean): void {
    const configuration = projectConfigurationQuery.data;

    if (!configuration || updateProjectConfigurationMutation.isPending) {
      return;
    }

    const availableMemoryIds = (projectMemoryQuery.data ?? []).map((item) => item.id);
    const selectedIds =
      configuration.memory.selectedMemoryIds.length === 0
        ? new Set(availableMemoryIds)
        : new Set(configuration.memory.selectedMemoryIds);

    if (checked) {
      selectedIds.add(memoryId);
    } else {
      selectedIds.delete(memoryId);
    }

    updateProjectConfigurationMutation.mutate({
      ...configuration,
      memory: {
        ...configuration.memory,
        selectedMemoryIds: [...selectedIds],
      },
    });
  }

  return (
    <aside aria-labelledby="memory-title" className={styles.drawer} role="complementary">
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
            { id: 'context', label: t('memory.tabs.context') },
          ]}
        />
        <div className={styles.toolbarActions}>
          <IconButton label="Добавить запись памяти" onClick={openCreateModal}>
            <Plus size={16} aria-hidden="true" />
          </IconButton>
          <IconButton
            disabled={extractMutation.isPending || sessionId === null}
            label={sessionId === null ? t('memory.extractRequiresSession') : t('memory.extract')}
            onClick={() => extractMutation.mutate()}
          >
            <RefreshCw size={16} aria-hidden="true" />
          </IconButton>
        </div>
      </div>

      <div className={styles.statusRow}>
        <span aria-live="polite" className={styles.memoryStatus}>
          {isExtractingMemory ? (
            <RefreshCw className={styles.spinner} size={14} aria-hidden="true" />
          ) : (
            <Brain size={14} aria-hidden="true" />
          )}
          {memoryStatusText}
        </span>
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
          onDelete={setMemoryPendingDelete}
          onEdit={startEditing}
          onOpenDetails={setSelectedMemory}
          onQueryChange={setMemoryQuery}
          onScopeFilterChange={setMemoryScopeFilter}
          onToggleSelection={handleMemorySelectionToggle}
          onTogglePin={(item) => rowPinMutation.mutate({ id: item.id, pinned: !item.pinned })}
          pendingMemoryActionIds={pendingMemoryActionIds}
          query={memoryQuery}
          scopeFilter={memoryScopeFilter}
          selectedMemoryIds={projectConfigurationQuery.data?.memory.selectedMemoryIds ?? []}
          selectionDisabled={
            projectConfigurationQuery.isLoading || updateProjectConfigurationMutation.isPending
          }
        />
      ) : null}
      {activeTab === 'candidates' ? (
        <CandidateList
          confidenceFilter={candidateConfidenceFilter}
          candidates={candidates}
          isLoading={candidatesQuery.isLoading}
          onApprove={(candidate) =>
            approveMutation.mutate({ candidateId: candidate.id, pinned: false, priority: 0 })
          }
          onConfidenceFilterChange={setCandidateConfidenceFilter}
          onOpenDetails={setSelectedCandidate}
          onQueryChange={setCandidateQuery}
          onReject={(candidate) => rejectMutation.mutate({ candidateId: candidate.id })}
          onSourceFilterChange={setCandidateSourceFilter}
          onTypeFilterChange={setCandidateTypeFilter}
          pendingCandidateIds={pendingCandidateIds}
          query={candidateQuery}
          showFilters={selectedCandidate === null}
          sourceFilter={candidateSourceFilter}
          typeFilter={candidateTypeFilter}
        />
      ) : null}
      {activeTab === 'events' ? (
        <EventList events={eventsQuery.data ?? []} isLoading={eventsQuery.isLoading} />
      ) : null}
      {activeTab === 'context' ? (
        <MemoryContextDebugPanel
          isLoading={contextDebugQuery.isLoading}
          state={contextDebugState}
        />
      ) : null}

      {selectedMemory === null ? null : (
        <MemoryDetailsDialog
          item={selectedMemory}
          onClose={() => setSelectedMemory(null)}
          onEdit={startEditing}
        />
      )}
      {selectedCandidate === null ? null : (
        <CandidateReviewDialog
          candidate={selectedCandidate}
          isPending={pendingCandidateIds.has(selectedCandidate.id)}
          key={selectedCandidate.id}
          onApprove={(input) => approveMutation.mutate(input)}
          onClose={() => setSelectedCandidate(null)}
          onReject={(input) => rejectMutation.mutate(input)}
        />
      )}
      {draftOpen ? (
        <MemoryDraftDialog
          draft={draft}
          isPending={
            createManualMutation.isPending ||
            formUpdateMutation.isPending ||
            isEditedMemoryActionPending
          }
          onCancel={() => {
            setDraftOpen(false);
            setDraft(defaultDraft);
          }}
          onChange={patchDraft}
          sessionScopeDisabled={sessionId === null}
          onSubmit={handleSubmit}
        />
      ) : null}
      {memoryPendingDelete === null ? null : (
        <DeleteMemoryDialog
          isPending={pendingMemoryActionIds.has(memoryPendingDelete.id)}
          item={memoryPendingDelete}
          onCancel={() => setMemoryPendingDelete(null)}
          onConfirm={() => deleteMutation.mutate({ id: memoryPendingDelete.id })}
        />
      )}
    </aside>
  );
}

function MemoryItemList({
  isLoading,
  items,
  onDelete,
  onEdit,
  onOpenDetails,
  onQueryChange,
  onScopeFilterChange,
  onToggleSelection,
  onTogglePin,
  pendingMemoryActionIds,
  query,
  scopeFilter,
  selectedMemoryIds,
  selectionDisabled,
}: {
  readonly isLoading: boolean;
  readonly items: readonly MemoryItem[];
  readonly onDelete: (item: MemoryItem) => void;
  readonly onEdit: (item: MemoryItem) => void;
  readonly onOpenDetails: (item: MemoryItem) => void;
  readonly onQueryChange: (query: string) => void;
  readonly onScopeFilterChange: (scope: MemoryScopeFilter) => void;
  readonly onToggleSelection: (memoryId: string, checked: boolean) => void;
  readonly onTogglePin: (item: MemoryItem) => void;
  readonly pendingMemoryActionIds: ReadonlySet<string>;
  readonly query: string;
  readonly scopeFilter: MemoryScopeFilter;
  readonly selectedMemoryIds: readonly string[];
  readonly selectionDisabled: boolean;
}): JSX.Element {
  const { t } = useTranslation();
  const isExplicitSelection = selectedMemoryIds.length > 0;
  const filteredItems =
    scopeFilter === 'all' ? items : items.filter((item) => item.scopeType === scopeFilter);

  return (
    <div className={styles.tabPanel}>
      <div className={styles.itemControls}>
        <SegmentedControl
          ariaLabel={t('memory.scopeFilter')}
          className={styles.scopeFilterTabs ?? ''}
          onSelect={(scope) => onScopeFilterChange(scope as MemoryScopeFilter)}
          selectedId={scopeFilter}
          segments={memoryScopeFilters.map((scope) => {
            const fullLabel = scope === 'all' ? t('memory.scopeAll') : describeMemoryScope(scope);

            return {
              id: scope,
              label: describeMemoryScopeFilter(scope, fullLabel),
              title: fullLabel,
            };
          })}
        />
        <SearchField label="Поиск записей" onChange={onQueryChange} value={query} />
      </div>
      {isLoading ? <p className={styles.quietState}>{t('memory.loading')}</p> : null}
      {!isLoading && items.length === 0 ? (
        <div className={styles.emptyState}>
          <Brain size={18} aria-hidden="true" />
          <p>{t('memory.empty')}</p>
        </div>
      ) : null}
      {!isLoading && items.length > 0 && filteredItems.length === 0 ? (
        <p className={styles.quietState}>{t('memory.scopeEmpty')}</p>
      ) : null}
      {!isLoading && filteredItems.length > 0 ? (
        <ol className={styles.list}>
          {filteredItems.map((item) => {
            const isMemoryActionPending = pendingMemoryActionIds.has(item.id);
            const isMemorySelected = !isExplicitSelection || selectedMemoryIds.includes(item.id);

            return (
              <li className={`${styles.row} ${styles.memoryRow}`} key={item.id}>
                <input
                  aria-label={t('memory.itemSelectionLabel', { content: item.content })}
                  checked={isMemorySelected}
                  className={styles.rowCheckbox}
                  disabled={selectionDisabled}
                  onChange={(event) => onToggleSelection(item.id, event.currentTarget.checked)}
                  type="checkbox"
                />
                <button
                  aria-label={`Открыть запись: ${item.content}`}
                  className={styles.rowButton}
                  onClick={() => onOpenDetails(item)}
                  type="button"
                >
                  <span className={`${styles.content} ${styles.oneLine}`}>{item.content}</span>
                  <span className={styles.meta}>
                    <span>{describeMemoryScope(item.scopeType)}</span>
                    <span>{describeMemoryType(item.type)}</span>
                    <span>{buildMemorySourceLabel(item)}</span>
                    <span>{t('memory.priority', { value: item.priority })}</span>
                  </span>
                  <span className={styles.badges}>
                    {item.pinned ? <Badge tone="info">{t('memory.pinned')}</Badge> : null}
                    {formatConfidence(item.confidence) === null ? null : (
                      <Badge>
                        {t('memory.confidence', { value: formatConfidence(item.confidence) })}
                      </Badge>
                    )}
                  </span>
                </button>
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
      ) : null}
    </div>
  );
}

function CandidateList({
  confidenceFilter,
  candidates,
  isLoading,
  onApprove,
  onConfidenceFilterChange,
  onOpenDetails,
  onQueryChange,
  onReject,
  onSourceFilterChange,
  onTypeFilterChange,
  pendingCandidateIds,
  query,
  showFilters,
  sourceFilter,
  typeFilter,
}: {
  readonly confidenceFilter: CandidateConfidenceFilter;
  readonly candidates: readonly MemoryCandidate[];
  readonly isLoading: boolean;
  readonly onApprove: (candidate: MemoryCandidate) => void;
  readonly onConfidenceFilterChange: (filter: CandidateConfidenceFilter) => void;
  readonly onOpenDetails: (candidate: MemoryCandidate) => void;
  readonly onQueryChange: (query: string) => void;
  readonly onReject: (candidate: MemoryCandidate) => void;
  readonly onSourceFilterChange: (filter: CandidateSourceFilter) => void;
  readonly onTypeFilterChange: (filter: CandidateTypeFilter) => void;
  readonly pendingCandidateIds: ReadonlySet<string>;
  readonly query: string;
  readonly showFilters: boolean;
  readonly sourceFilter: CandidateSourceFilter;
  readonly typeFilter: CandidateTypeFilter;
}): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className={styles.tabPanel}>
      {showFilters ? (
        <div className={styles.itemControls}>
          <SearchField label="Поиск кандидатов" onChange={onQueryChange} value={query} />
          <div className={styles.candidateFilters}>
            <label className={styles.field}>
              <span>{t('memory.candidates.filters.source')}</span>
              <select
                aria-label={t('memory.candidates.filters.source')}
                onChange={(event) =>
                  onSourceFilterChange(event.currentTarget.value as CandidateSourceFilter)
                }
                value={sourceFilter}
              >
                <option value="all">{t('memory.candidates.filters.allSources')}</option>
                {candidateSourceFilters.map((sourceType) => (
                  <option key={sourceType} value={sourceType}>
                    {buildMemorySourceLabel({ sourceType })}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.field}>
              <span>{t('memory.candidates.filters.type')}</span>
              <select
                aria-label={t('memory.candidates.filters.type')}
                onChange={(event) =>
                  onTypeFilterChange(event.currentTarget.value as CandidateTypeFilter)
                }
                value={typeFilter}
              >
                <option value="all">{t('memory.candidates.filters.allTypes')}</option>
                {candidateTypeFilters.map((type) => (
                  <option key={type} value={type}>
                    {describeMemoryType(type)}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.field}>
              <span>{t('memory.candidates.filters.confidence')}</span>
              <select
                aria-label={t('memory.candidates.filters.confidence')}
                onChange={(event) =>
                  onConfidenceFilterChange(event.currentTarget.value as CandidateConfidenceFilter)
                }
                value={confidenceFilter}
              >
                {candidateConfidenceFilters.map((filter) => (
                  <option key={filter} value={filter}>
                    {describeCandidateConfidenceFilter(filter)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      ) : null}
      {isLoading ? <p className={styles.quietState}>{t('memory.loading')}</p> : null}
      {!isLoading && candidates.length === 0 ? (
        <p className={styles.quietState}>{t('memory.noCandidates')}</p>
      ) : null}
      {!isLoading && candidates.length > 0 ? (
        <ol className={styles.list}>
          {candidates.map((candidate) => {
            const isCandidatePending = pendingCandidateIds.has(candidate.id);
            const provenance = buildCandidateProvenance(candidate);
            const extractor = getCandidateExtractorName(candidate);

            return (
              <li className={styles.row} key={candidate.id}>
                <button
                  aria-label={`Открыть кандидата: ${candidate.content}`}
                  className={styles.rowButton}
                  disabled={isCandidatePending}
                  onClick={() => onOpenDetails(candidate)}
                  type="button"
                >
                  <span className={`${styles.content} ${styles.oneLine}`}>{candidate.content}</span>
                  <span className={styles.meta}>
                    <span>{describeMemoryScope(candidate.scopeType)}</span>
                    <span>{describeMemoryType(candidate.type)}</span>
                    <span>{provenance.source}</span>
                    <span>{provenance.sourceRef}</span>
                    {provenance.confidence === null ? null : (
                      <span>{t('memory.confidence', { value: provenance.confidence })}</span>
                    )}
                    {extractor === null ? null : <span>{extractor}</span>}
                  </span>
                  <span className={styles.badges}>
                    <StatusChip dotLabel={describeCandidateStatus(candidate.status)} tone="info">
                      {describeCandidateStatus(candidate.status)}
                    </StatusChip>
                    {formatConfidence(candidate.confidence) === null ? null : (
                      <Badge>
                        {t('memory.confidence', {
                          value: formatConfidence(candidate.confidence),
                        })}
                      </Badge>
                    )}
                  </span>
                </button>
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
      ) : null}
    </div>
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
    return (
      <div className={styles.eventPanel}>
        <p className={styles.quietState}>{t('memory.loading')}</p>
      </div>
    );
  }

  if (events.length === 0) {
    return (
      <div className={styles.eventPanel}>
        <p className={styles.quietState}>{t('memory.noEvents')}</p>
      </div>
    );
  }

  return (
    <div className={styles.eventPanel}>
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
    </div>
  );
}

function MemoryContextDebugPanel({
  isLoading,
  state,
}: {
  readonly isLoading: boolean;
  readonly state: MemoryContextDebugState;
}): JSX.Element {
  const { t } = useTranslation();
  const latest = state.latest;

  if (isLoading) {
    return (
      <div className={styles.debugPanel}>
        <p className={styles.quietState}>{t('memory.debug.loading')}</p>
      </div>
    );
  }

  if (latest === null) {
    return (
      <div className={styles.debugPanel}>
        <div className={styles.emptyState}>
          <Brain size={18} aria-hidden="true" />
          <p>{t('memory.debug.empty')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.debugPanel}>
      <section className={styles.debugSection}>
        <div className={styles.debugHeader}>
          <h3>{t('memory.debug.lastRun')}</h3>
          <span className={styles.debugCode}>{latest.runId}</span>
        </div>
        <div className={styles.debugMetric}>
          <time dateTime={latest.createdAt}>{formatDateTime(latest.createdAt)}</time>
          <span>{describeMemoryDebugRunStatus(latest.memoryEnabled)}</span>
        </div>
      </section>

      <section className={styles.debugSection}>
        <div className={styles.debugHeader}>
          <h3>{t('memory.debug.summary')}</h3>
          <span className={styles.debugCode}>
            {latest.activeSummaryId ?? t('memory.debug.none')}
          </span>
        </div>
        <div className={styles.debugMetric}>
          <span>{t('memory.debug.files')}</span>
          <span>
            {latest.fileContextCount === null
              ? t('memory.debug.unknown')
              : t('memory.debug.fileChunks', { count: latest.fileContextCount })}
          </span>
        </div>
      </section>

      <MemoryDebugRefList items={latest.pinnedMemory} title={t('memory.debug.pinned')} />
      <MemoryDebugRefList items={latest.relevantMemory} title={t('memory.debug.relevant')} />

      <section className={styles.debugSection}>
        <div className={styles.debugHeader}>
          <h3>{t('memory.debug.failures')}</h3>
        </div>
        {latest.retrievalFailures.length === 0 ? (
          <p className={styles.quietState}>{t('memory.debug.noFailures')}</p>
        ) : (
          <ol className={styles.debugList}>
            {latest.retrievalFailures.map((failure, index) => (
              <li className={styles.debugFailure} key={`${failure.area}-${index}`}>
                <span>
                  {describeMemoryDebugFailureArea(failure.area)}: {failure.message}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

function MemoryDebugRefList({
  items,
  title,
}: {
  readonly items: readonly MemoryDebugMemoryRef[];
  readonly title: string;
}): JSX.Element {
  const { t } = useTranslation();

  return (
    <section className={styles.debugSection}>
      <div className={styles.debugHeader}>
        <h3>{title}</h3>
      </div>
      {items.length === 0 ? (
        <p className={styles.quietState}>{t('memory.debug.noItems')}</p>
      ) : (
        <ol className={styles.debugList}>
          {items.map((item) => (
            <li className={styles.debugMemoryRef} key={item.id}>
              <span className={styles.debugCode}>{item.id}</span>
              <p className={styles.debugPreview}>
                {item.preview ?? t('memory.debug.previewUnavailable')}
              </p>
              <span className={styles.meta}>
                {item.scopeType === null ? null : (
                  <span>{describeMemoryScope(item.scopeType)}</span>
                )}
                {item.type === null ? null : <span>{describeMemoryType(item.type)}</span>}
                {item.sourceType === null ? null : (
                  <span>{buildMemorySourceLabel({ sourceType: item.sourceType })}</span>
                )}
                {item.priority === null ? null : (
                  <span>{t('memory.priority', { value: item.priority })}</span>
                )}
                {formatConfidence(item.confidence) === null ? null : (
                  <span>
                    {t('memory.confidence', { value: formatConfidence(item.confidence) })}
                  </span>
                )}
              </span>
              {item.pinned === true ? <Badge tone="info">{t('memory.pinned')}</Badge> : null}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function SearchField({
  label,
  onChange,
  value,
}: {
  readonly label: string;
  readonly onChange: (query: string) => void;
  readonly value: string;
}): JSX.Element {
  return (
    <label className={styles.searchField}>
      <Search size={16} aria-hidden="true" />
      <TextInput
        aria-label={label}
        onChange={(event) => onChange(event.currentTarget.value)}
        placeholder={label}
        value={value}
      />
    </label>
  );
}

function MemoryDetailsDialog({
  item,
  onClose,
  onEdit,
}: {
  readonly item: MemoryItem;
  readonly onClose: () => void;
  readonly onEdit: (item: MemoryItem) => void;
}): JSX.Element {
  const { t } = useTranslation();

  return (
    <ModalLayer
      labelledBy="memory-details-title"
      title="Детали записи памяти"
      onClose={onClose}
      footer={
        <>
          <Button onClick={() => onEdit(item)} variant="primary">
            <Pencil size={16} aria-hidden="true" />
            {t('memory.edit')}
          </Button>
          <Button onClick={onClose}>{t('common.done')}</Button>
        </>
      }
    >
      <div className={styles.detailBody}>
        <p>{item.content}</p>
        <div className={styles.meta}>
          <span>{describeMemoryScope(item.scopeType)}</span>
          <span>{describeMemoryType(item.type)}</span>
          <span>{buildMemorySourceLabel(item)}</span>
        </div>
      </div>
    </ModalLayer>
  );
}

function CandidateReviewDialog({
  candidate,
  isPending,
  onApprove,
  onClose,
  onReject,
}: {
  readonly candidate: MemoryCandidate;
  readonly isPending: boolean;
  readonly onApprove: (input: {
    readonly candidateId: string;
    readonly content: string;
    readonly pinned: boolean;
    readonly priority: number;
    readonly type: MemoryType;
  }) => void;
  readonly onClose: () => void;
  readonly onReject: (input: { readonly candidateId: string; readonly reason?: string }) => void;
}): JSX.Element {
  const { t } = useTranslation();
  const [content, setContent] = useState(candidate.content);
  const [type, setType] = useState<MemoryType>(candidate.type);
  const [priority, setPriority] = useState('0');
  const [pinned, setPinned] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const provenance = buildCandidateProvenance(candidate);
  const provenanceItems = [
    { label: t('memory.candidates.provenance.source'), value: provenance.source },
    { label: t('memory.candidates.provenance.sourceRef'), value: provenance.sourceRef },
    {
      label: t('memory.candidates.provenance.confidence'),
      value: provenance.confidence ?? t('memory.candidates.provenance.unknown'),
    },
    {
      label: t('memory.candidates.provenance.extractor'),
      value: provenance.extractor ?? t('memory.candidates.provenance.unknown'),
    },
    {
      label: t('memory.candidates.provenance.createdAt'),
      value: formatDateTime(provenance.createdAt),
    },
  ];

  function handleApprove(): void {
    const trimmedContent = content.trim();

    if (trimmedContent.length === 0 || isPending) {
      return;
    }

    onApprove({
      candidateId: candidate.id,
      content: trimmedContent,
      pinned,
      priority: toPriority(priority),
      type,
    });
  }

  function handleReject(): void {
    if (isPending) {
      return;
    }

    const reason = rejectReason.trim();

    onReject({
      candidateId: candidate.id,
      ...(reason.length > 0 ? { reason } : {}),
    });
  }

  return (
    <ModalLayer
      labelledBy="candidate-review-title"
      title={t('memory.candidates.reviewTitle')}
      onClose={onClose}
      footer={
        <>
          <Button disabled={isPending} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button disabled={isPending} onClick={handleReject}>
            <X size={16} aria-hidden="true" />
            {t('memory.candidates.rejectWithReason')}
          </Button>
          <Button
            disabled={isPending || content.trim().length === 0}
            onClick={handleApprove}
            variant="primary"
          >
            <Check size={16} aria-hidden="true" />
            {t('memory.candidates.approveEdited')}
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        <section
          className={styles.provenanceGrid}
          aria-label={t('memory.candidates.provenance.title')}
        >
          {provenanceItems.map((item) => (
            <div className={styles.provenanceItem} key={item.label}>
              <span>{item.label}</span>
              <span>{item.value}</span>
            </div>
          ))}
        </section>
        <label className={styles.field}>
          <span>{t('memory.candidates.content')}</span>
          <textarea
            aria-label={t('memory.candidates.content')}
            className={styles.markdownTextarea}
            disabled={isPending}
            onChange={(event) => setContent(event.currentTarget.value)}
            value={content}
          />
        </label>
        <div className={styles.fieldPair}>
          <label className={styles.field}>
            <span>{t('memory.candidates.filters.type')}</span>
            <select
              aria-label={t('memory.candidates.filters.type')}
              disabled={isPending}
              onChange={(event) => setType(event.currentTarget.value as MemoryType)}
              value={type}
            >
              {candidateTypeFilters.map((memoryType) => (
                <option key={memoryType} value={memoryType}>
                  {describeMemoryType(memoryType)}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            <span>{t('memory.candidates.priority')}</span>
            <input
              aria-label={t('memory.candidates.priority')}
              disabled={isPending}
              onChange={(event) => setPriority(event.currentTarget.value)}
              type="number"
              value={priority}
            />
          </label>
        </div>
        <label className={styles.checkField}>
          <input
            aria-label={t('memory.candidates.pinOnApprove')}
            checked={pinned}
            disabled={isPending}
            onChange={(event) => setPinned(event.currentTarget.checked)}
            type="checkbox"
          />
          <span>{t('memory.candidates.pinOnApprove')}</span>
        </label>
        <label className={styles.field}>
          <span>{t('memory.candidates.rejectReason')}</span>
          <textarea
            aria-label={t('memory.candidates.rejectReason')}
            disabled={isPending}
            onChange={(event) => setRejectReason(event.currentTarget.value)}
            value={rejectReason}
          />
        </label>
      </div>
    </ModalLayer>
  );
}

function MemoryDraftDialog({
  draft,
  isPending,
  onCancel,
  onChange,
  sessionScopeDisabled,
  onSubmit,
}: {
  readonly draft: FormDraft;
  readonly isPending: boolean;
  readonly onCancel: () => void;
  readonly onChange: (patch: Partial<FormDraft>) => void;
  readonly sessionScopeDisabled: boolean;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}): JSX.Element {
  const { t } = useTranslation();
  const contentLabel =
    draft.editingMemoryId === null ? t('memory.form.content') : t('memory.form.editContent');
  const priority = toPriority(draft.priority);
  const formId = 'memory-draft-form';

  return (
    <ModalLayer
      labelledBy="memory-draft-title"
      title={draft.editingMemoryId === null ? 'Новая запись памяти' : 'Редактирование памяти'}
      onClose={onCancel}
      footer={
        <>
          <Button onClick={onCancel}>{t('common.cancel')}</Button>
          <Button
            disabled={isPending || draft.content.trim().length === 0}
            form={formId}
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
        </>
      }
    >
      <form className={styles.form} id={formId} onSubmit={onSubmit}>
        {draft.editingMemoryId === null ? (
          <>
            <SegmentedControl
              ariaLabel={t('memory.form.scope')}
              className={styles.scopeTabs ?? ''}
              onSelect={(scope) => onChange({ scopeType: scope as WritableMemoryScope })}
              selectedId={draft.scopeType}
              segments={manualScopes.map((scope) => ({
                disabled: sessionScopeDisabled && scope === 'session',
                id: scope,
                label: describeMemoryScope(scope),
                title:
                  sessionScopeDisabled && scope === 'session'
                    ? t('memory.extractRequiresSession')
                    : describeMemoryScope(scope),
              }))}
            />
            <p className={styles.scopeDescription}>{describeMemoryScopeDetails(draft.scopeType)}</p>
          </>
        ) : null}
        <div className={styles.fieldPair}>
          <label className={styles.field}>
            <span>{t('memory.form.type')}</span>
            <select
              aria-label={t('memory.form.type')}
              onChange={(event) => onChange({ type: event.currentTarget.value as MemoryType })}
              value={draft.type}
            >
              {getMemoryTypesForScope(draft.scopeType).map((type) => (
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
        </div>
        <label className={styles.checkField}>
          <input
            aria-label={t('memory.form.pinned')}
            checked={draft.pinned}
            onChange={(event) => onChange({ pinned: event.currentTarget.checked })}
            type="checkbox"
          />
          <span>{t('memory.form.pinned')}</span>
        </label>
        <p className={styles.scopeDescription}>
          {describeMemoryCombination({
            priority,
            scopeType: draft.scopeType,
            type: draft.type,
          })}
        </p>
        <label className={styles.field}>
          <span>{contentLabel}</span>
          <textarea
            aria-label={contentLabel}
            className={styles.markdownTextarea}
            onChange={(event) => onChange({ content: event.currentTarget.value })}
            value={draft.content}
          />
        </label>
      </form>
    </ModalLayer>
  );
}

function DeleteMemoryDialog({
  isPending,
  item,
  onCancel,
  onConfirm,
}: {
  readonly isPending: boolean;
  readonly item: MemoryItem;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}): JSX.Element {
  const { t } = useTranslation();

  return (
    <ModalLayer
      labelledBy="memory-delete-title"
      title="Удалить запись памяти?"
      onClose={onCancel}
      footer={
        <>
          <Button disabled={isPending} onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <Button disabled={isPending} onClick={onConfirm} variant="primary">
            <Trash2 size={16} aria-hidden="true" />
            {t('memory.delete')}
          </Button>
        </>
      }
    >
      <div className={styles.detailBody}>
        <p>{item.content}</p>
      </div>
    </ModalLayer>
  );
}

function ModalLayer({
  children,
  footer,
  labelledBy,
  onClose,
  title,
}: {
  readonly children: ReactNode;
  readonly footer?: ReactNode;
  readonly labelledBy: string;
  readonly onClose: () => void;
  readonly title: string;
}): JSX.Element {
  return (
    <ModalBackdrop className={styles.modalBackdrop}>
      <ModalDialog className={styles.modalDialog} labelledBy={labelledBy}>
        <ModalHeader closeLabel="Закрыть" onClose={onClose} title={title} titleId={labelledBy} />
        <ModalBody>{children}</ModalBody>
        {footer === undefined ? null : <ModalFooter>{footer}</ModalFooter>}
      </ModalDialog>
    </ModalBackdrop>
  );
}

function useDebouncedValue(value: string, delayMs: number): string {
  const [debouncedValue, setDebouncedValue] = useState(value);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => setDebouncedValue(value), delayMs);

    return () => window.clearTimeout(timeoutId);
  }, [delayMs, value]);

  return debouncedValue;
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
