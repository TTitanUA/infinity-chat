import type { JSX } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, RotateCcw, Save, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import {
  Button,
  Field,
  FormActions,
  ListRow,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  StatusChip,
  TextInput,
} from '@shared/ui';
import {
  isModelCandidateVisibleForType,
  type ModelSettingsTab,
} from '@features/settings/model-settings-model';
import { describeMemoryType } from '@features/memory/memory-review-model';
import styles from './ProjectSettingsOverlay.module.css';

type ProjectSettingsTab = 'general' | 'provider' | 'model' | 'memory' | 'prompts';
type ProjectActionConfirmation = 'archive' | 'delete' | 'restore';
type Provider = IpcResponse<'providers:list'>[number];
type ProviderModel = IpcResponse<'providers:listModels'>[number];

type ProjectDetails = NonNullable<IpcResponse<'projects:get'>>;
type ProjectDetailsDraft = Pick<ProjectDetails, 'nsfw' | 'title'>;
type ProjectConfiguration = IpcResponse<'projects:getConfiguration'>;
type ProjectMemoryScope = ProjectConfiguration['memory']['scopes'][number];
type ProjectMemoryType = ProjectConfiguration['memory']['types'][number];

type ProjectSettingsOverlayProps = {
  readonly allowPromptTab?: boolean;
  readonly onClose: () => void;
  readonly onDeleted?: () => void;
  readonly onProjectChanged?: () => void;
  readonly projectId: string;
};

const projectSettingsTabs: readonly ProjectSettingsTab[] = [
  'general',
  'provider',
  'model',
  'memory',
  'prompts',
];

const modelTabs: readonly ModelSettingsTab[] = ['chat', 'embedding', 'reranker'];
const allProjectMemoryScopes: readonly ProjectMemoryScope[] = [
  'user',
  'project',
  'session',
  'file',
];
const projectMemoryTypes: readonly ProjectMemoryType[] = [
  'fact',
  'note',
  'preference',
  'project-state',
  'rule',
  'session-state',
];

function toProjectDetailsDraft(project: ProjectDetails): ProjectDetailsDraft {
  return {
    nsfw: project.nsfw,
    title: project.title,
  };
}

function normalizeConfigurationForSave(
  configuration: ProjectConfiguration,
): IpcRequest<'projects:updateConfiguration'> {
  return {
    ...configuration,
    memory: {
      ...configuration.memory,
      scopes: [...allProjectMemoryScopes],
    },
  };
}

function isSameConfiguration(left: ProjectConfiguration, right: ProjectConfiguration): boolean {
  return (
    JSON.stringify(normalizeConfigurationForSave(left)) ===
    JSON.stringify(normalizeConfigurationForSave(right))
  );
}

function getProjectDetailsUpdateInput({
  draft,
  project,
  projectId,
}: {
  readonly draft: ProjectDetailsDraft;
  readonly project: ProjectDetails;
  readonly projectId: string;
}): IpcRequest<'projects:updateDetails'> | null {
  const update: IpcRequest<'projects:updateDetails'> = { id: projectId };
  const title = draft.title.trim();

  if (title !== project.title) {
    update.title = title;
  }

  if (draft.nsfw !== project.nsfw) {
    update.nsfw = draft.nsfw;
  }

  return update.title !== undefined || update.nsfw !== undefined ? update : null;
}

export function ProjectSettingsOverlay({
  allowPromptTab = true,
  onClose,
  onDeleted,
  onProjectChanged,
  projectId,
}: ProjectSettingsOverlayProps): JSX.Element {
  return (
    <ProjectSettingsOverlayBody
      allowPromptTab={allowPromptTab}
      key={projectId}
      onClose={onClose}
      projectId={projectId}
      {...(onDeleted === undefined ? {} : { onDeleted })}
      {...(onProjectChanged === undefined ? {} : { onProjectChanged })}
    />
  );
}

function ProjectSettingsOverlayBody({
  allowPromptTab = true,
  onClose,
  onDeleted,
  onProjectChanged,
  projectId,
}: ProjectSettingsOverlayProps): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<ProjectSettingsTab>('general');
  const [draft, setDraft] = useState<ProjectConfiguration | null>(null);
  const [editorDraft, setEditorDraft] = useState<string | null>(null);
  const [projectDraft, setProjectDraft] = useState<ProjectDetailsDraft | null>(null);
  const [confirmation, setConfirmation] = useState<ProjectActionConfirmation | null>(null);
  const detailsQuery = useQuery({
    queryKey: ['project-settings', projectId, 'details'],
    queryFn: () => window.infinity.projects.get({ id: projectId }),
  });
  const configurationQuery = useQuery({
    queryKey: ['project-settings', projectId, 'configuration'],
    queryFn: () => window.infinity.projects.getConfiguration({ projectId }),
  });
  const providersQuery = useQuery({
    queryKey: ['project-settings', 'providers'],
    queryFn: () => window.infinity.providers.list(),
  });
  const currentDraft = draft ?? configurationQuery.data ?? null;
  const selectedProviderId = currentDraft?.providerId ?? null;
  const providerSelectionsQuery = useQuery({
    enabled: selectedProviderId !== null,
    queryKey: ['project-settings', 'provider-selections', selectedProviderId],
    queryFn: () =>
      window.infinity.models.getProviderSelections({ providerId: selectedProviderId ?? '' }),
  });
  const updateDetailsMutation = useMutation({
    mutationFn: (input: IpcRequest<'projects:updateDetails'>) =>
      window.infinity.projects.updateDetails(input),
    onSuccess: (project) => {
      queryClient.setQueryData(['project-settings', projectId, 'details'], project);
      onProjectChanged?.();
    },
  });
  const updateConfigurationMutation = useMutation({
    mutationFn: (input: IpcRequest<'projects:updateConfiguration'>) =>
      window.infinity.projects.updateConfiguration(input),
    onSuccess: (configuration) => {
      setDraft(configuration);
      onProjectChanged?.();
    },
  });
  const deleteMutation = useMutation({
    mutationFn: (input: IpcRequest<'projects:delete'>) => window.infinity.projects.delete(input),
    onSuccess: () => {
      onDeleted?.();
      onClose();
    },
  });
  const closeConfirmation = useCallback((): void => {
    deleteMutation.reset();
    updateDetailsMutation.reset();
    setConfirmation(null);
  }, [deleteMutation, updateDetailsMutation]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();

        if (confirmation !== null) {
          closeConfirmation();
          return;
        }

        if (editorDraft !== null) {
          setEditorDraft(null);
          return;
        }

        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);

    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closeConfirmation, confirmation, editorDraft, onClose]);

  const enabledProviders = useMemo(
    () => (providersQuery.data ?? []).filter((provider) => provider.enabled),
    [providersQuery.data],
  );
  const availableProjectSettingsTabs = useMemo(
    () =>
      allowPromptTab
        ? projectSettingsTabs
        : projectSettingsTabs.filter((tab) => tab !== 'prompts'),
    [allowPromptTab],
  );
  const selectedModels = providerSelectionsQuery.data?.selectedModels ?? [];
  const currentProject = detailsQuery.data ?? null;
  const currentProjectDraft =
    projectDraft ?? (currentProject ? toProjectDetailsDraft(currentProject) : null);
  const isSaving = updateDetailsMutation.isPending || updateConfigurationMutation.isPending;
  const isMutatingDestructive = updateDetailsMutation.isPending || deleteMutation.isPending;

  function updateDraft(next: ProjectConfiguration): void {
    setDraft(next);
  }

  function updateProjectDraft(next: Partial<ProjectDetailsDraft>): void {
    if (!currentProjectDraft) {
      return;
    }

    setProjectDraft({
      ...currentProjectDraft,
      ...next,
    });
  }

  function openConfirmation(nextConfirmation: ProjectActionConfirmation): void {
    deleteMutation.reset();
    updateDetailsMutation.reset();
    setConfirmation(nextConfirmation);
  }

  function handleProviderChange(providerId: string): void {
    if (!currentDraft) {
      return;
    }

    updateDraft({
      ...currentDraft,
      chatModelId: null,
      embeddingModelId: null,
      providerId: providerId || null,
      rerankerModelId: null,
    });
  }

  function handleModelChange(modelType: ModelSettingsTab, modelId: string): void {
    if (!currentDraft) {
      return;
    }

    const resolvedModelId = modelId || null;

    updateDraft({
      ...currentDraft,
      ...(modelType === 'chat' ? { chatModelId: resolvedModelId } : {}),
      ...(modelType === 'embedding' ? { embeddingModelId: resolvedModelId } : {}),
      ...(modelType === 'reranker' ? { rerankerModelId: resolvedModelId } : {}),
    });
  }

  function handleMemoryTypeToggle(value: ProjectMemoryType, checked: boolean): void {
    if (!currentDraft) {
      return;
    }

    const current = new Set(currentDraft.memory.types);
    if (checked) {
      current.add(value);
    } else {
      current.delete(value);
    }

    updateDraft({
      ...currentDraft,
      memory: {
        ...currentDraft.memory,
        types: [...current],
      },
    });
  }

  async function handleSave(): Promise<void> {
    if (!currentDraft || !currentProject || !currentProjectDraft) {
      return;
    }

    const detailsInput = getProjectDetailsUpdateInput({
      draft: currentProjectDraft,
      project: currentProject,
      projectId,
    });
    const configurationInput = configurationQuery.data
      ? isSameConfiguration(currentDraft, configurationQuery.data)
        ? null
        : normalizeConfigurationForSave(currentDraft)
      : null;

    try {
      if (detailsInput) {
        const updatedProject = await updateDetailsMutation.mutateAsync(detailsInput);
        setProjectDraft(toProjectDetailsDraft(updatedProject));
      }

      if (configurationInput) {
        await updateConfigurationMutation.mutateAsync(configurationInput);
      }

      onClose();
    } catch {
      // Mutation state renders the shared warning chip below.
    }
  }

  async function handleProjectStatusChange(status: ProjectDetails['status']): Promise<void> {
    try {
      await updateDetailsMutation.mutateAsync({ id: projectId, status });
      setConfirmation(null);
    } catch {
      // Mutation state renders the shared warning chip below.
    }
  }

  async function handleDeleteProject(): Promise<void> {
    try {
      await deleteMutation.mutateAsync({ id: projectId });
    } catch {
      // Mutation state renders the shared warning chip below.
    }
  }

  const isProjectMissing = !detailsQuery.isLoading && detailsQuery.data === null;
  const isLoading =
    detailsQuery.isLoading ||
    configurationQuery.isLoading ||
    providersQuery.isLoading ||
    currentDraft === null ||
    (!isProjectMissing && currentProjectDraft === null);
  const isError =
    detailsQuery.isError ||
    isProjectMissing ||
    configurationQuery.isError ||
    providersQuery.isError;
  const isPromptEditorOpen = editorDraft !== null && currentDraft !== null;

  return (
    <ModalBackdrop className={styles.backdrop}>
      {confirmation ? (
        <ProjectActionConfirmationDialog
          action={confirmation}
          isError={
            confirmation === 'delete' ? deleteMutation.isError : updateDetailsMutation.isError
          }
          isPending={isMutatingDestructive}
          onClose={closeConfirmation}
          onConfirm={() => {
            if (confirmation === 'delete') {
              void handleDeleteProject();
              return;
            }

            void handleProjectStatusChange(confirmation === 'archive' ? 'archived' : 'active');
          }}
        />
      ) : (
        <ModalDialog
          className={isPromptEditorOpen ? styles.wideSurface : styles.surface}
          labelledBy={
            isPromptEditorOpen ? 'project-system-prompt-title' : 'project-settings-title'
          }
        >
          {isPromptEditorOpen ? (
            <PromptEditorContent
              onApply={() => {
                updateDraft({
                  ...currentDraft,
                  prompts: {
                    ...currentDraft.prompts,
                    systemPrompt: editorDraft,
                  },
                });
                setEditorDraft(null);
              }}
              onChange={setEditorDraft}
              onClose={() => setEditorDraft(null)}
              value={editorDraft}
            />
          ) : (
            <>
              <ModalHeader
                closeLabel={t('projectSettings.close')}
                onClose={onClose}
                title={t('projectSettings.title')}
                titleId="project-settings-title"
              />
              <ModalBody className={styles.body}>
                <nav
                  className={styles.tabs}
                  aria-label={t('projectSettings.title')}
                  role="tablist"
                >
                  {availableProjectSettingsTabs.map((tab) => (
                    <button
                      aria-selected={activeTab === tab}
                      className={styles.tab}
                      key={tab}
                      onClick={() => setActiveTab(tab)}
                      role="tab"
                      tabIndex={activeTab === tab ? 0 : -1}
                      type="button"
                    >
                      {t(`projectSettings.tabs.${tab}`)}
                    </button>
                  ))}
                </nav>
                {isLoading ? <QuietPanel text={t('projectSettings.loading')} /> : null}
                {isError ? (
                  <QuietPanel text={t('projectSettings.loadError')} tone="warning" />
                ) : null}
                {!isLoading && !isError && currentDraft && currentProject && currentProjectDraft ? (
                  <ProjectSettingsPanel
                    activeTab={activeTab}
                    draft={currentDraft}
                    enabledProviders={enabledProviders}
                    modelLoading={providerSelectionsQuery.isLoading}
                    onEditPrompt={() => setEditorDraft(currentDraft.prompts.systemPrompt)}
                    onProjectArchive={() => openConfirmation('archive')}
                    onProjectDelete={() => openConfirmation('delete')}
                    onProjectDraftChange={updateProjectDraft}
                    onProjectRestore={() => openConfirmation('restore')}
                    onMemoryEnabledChange={(enabled) =>
                      updateDraft({
                        ...currentDraft,
                        memory: {
                          ...currentDraft.memory,
                          enabled,
                        },
                      })
                    }
                    onMemoryTypeToggle={handleMemoryTypeToggle}
                    onModelChange={handleModelChange}
                    onProviderChange={handleProviderChange}
                    project={currentProject}
                    projectDraft={currentProjectDraft}
                    selectedModels={selectedModels}
                  />
                ) : null}
              </ModalBody>
              <ModalFooter>
                {updateDetailsMutation.isError ||
                updateConfigurationMutation.isError ||
                deleteMutation.isError ? (
                  <StatusChip dotLabel={t('projectSettings.saveError')} tone="warning">
                    {t('projectSettings.saveError')}
                  </StatusChip>
                ) : null}
                <Button onClick={onClose}>{t('common.cancel')}</Button>
                <Button
                  disabled={
                    !currentDraft ||
                    !currentProjectDraft ||
                    currentProjectDraft.title.trim().length === 0 ||
                    isSaving
                  }
                  onClick={() => void handleSave()}
                  variant="primary"
                >
                  <Save size={15} aria-hidden="true" />
                  {t('projectSettings.save')}
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalDialog>
      )}
    </ModalBackdrop>
  );
}

function ProjectSettingsPanel({
  activeTab,
  draft,
  enabledProviders,
  modelLoading,
  onEditPrompt,
  onProjectArchive,
  onProjectDelete,
  onProjectDraftChange,
  onProjectRestore,
  onMemoryEnabledChange,
  onMemoryTypeToggle,
  onModelChange,
  onProviderChange,
  project,
  projectDraft,
  selectedModels,
}: {
  readonly activeTab: ProjectSettingsTab;
  readonly draft: ProjectConfiguration;
  readonly enabledProviders: readonly Provider[];
  readonly modelLoading: boolean;
  readonly onEditPrompt: () => void;
  readonly onProjectArchive: () => void;
  readonly onProjectDelete: () => void;
  readonly onProjectDraftChange: (next: Partial<ProjectDetailsDraft>) => void;
  readonly onProjectRestore: () => void;
  readonly onMemoryEnabledChange: (enabled: boolean) => void;
  readonly onMemoryTypeToggle: (value: ProjectMemoryType, checked: boolean) => void;
  readonly onModelChange: (modelType: ModelSettingsTab, modelId: string) => void;
  readonly onProviderChange: (providerId: string) => void;
  readonly project: ProjectDetails;
  readonly projectDraft: ProjectDetailsDraft;
  readonly selectedModels: readonly ProviderModel[];
}): JSX.Element {
  const { t } = useTranslation();

  if (activeTab === 'general') {
    return (
      <GeneralPanel
        onArchive={onProjectArchive}
        onDelete={onProjectDelete}
        onDraftChange={onProjectDraftChange}
        onRestore={onProjectRestore}
        project={project}
        projectDraft={projectDraft}
      />
    );
  }

  if (activeTab === 'provider') {
    return (
      <div className={styles.panel}>
        <Field help={t('projectSettings.providerHelp')} label={t('projectSettings.providerLabel')}>
          <select
            aria-label={t('projectSettings.providerLabel')}
            className={styles.select}
            onChange={(event) => onProviderChange(event.target.value)}
            value={draft.providerId ?? ''}
          >
            <option value="">{t('projectSettings.providerNone')}</option>
            {enabledProviders.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {provider.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
    );
  }

  if (activeTab === 'model') {
    return (
      <ModelPanel
        draft={draft}
        isLoading={modelLoading}
        onModelChange={onModelChange}
        selectedModels={selectedModels}
      />
    );
  }

  if (activeTab === 'memory') {
    return (
      <MemoryPanel
        draft={draft}
        onEnabledChange={onMemoryEnabledChange}
        onTypeToggle={onMemoryTypeToggle}
      />
    );
  }

  return (
    <div className={styles.panel}>
      <ListRow
        actions={
          <Button aria-label={t('projectSettings.prompts.systemEditLabel')} onClick={onEditPrompt}>
            {t('projectSettings.edit')}
          </Button>
        }
        meta={t('projectSettings.prompts.systemDescription')}
        title={t('projectSettings.prompts.systemTitle')}
      />
    </div>
  );
}

function GeneralPanel({
  onArchive,
  onDelete,
  onDraftChange,
  onRestore,
  project,
  projectDraft,
}: {
  readonly onArchive: () => void;
  readonly onDelete: () => void;
  readonly onDraftChange: (next: Partial<ProjectDetailsDraft>) => void;
  readonly onRestore: () => void;
  readonly project: ProjectDetails;
  readonly projectDraft: ProjectDetailsDraft;
}): JSX.Element {
  const { t } = useTranslation();
  const archiveRestoreLabel =
    project.status === 'archived'
      ? t('projectSettings.general.restore')
      : t('projectSettings.general.archive');

  return (
    <div className={styles.generalStack}>
      <Field label={t('projectSettings.general.titleLabel')}>
        <TextInput
          aria-label={t('projectSettings.general.titleLabel')}
          onChange={(event) => onDraftChange({ title: event.target.value })}
          value={projectDraft.title}
        />
      </Field>
      <label className={styles.checkboxLabel}>
        <input
          checked={projectDraft.nsfw}
          onChange={(event) => onDraftChange({ nsfw: event.target.checked })}
          type="checkbox"
        />
        <span>{t('projectSettings.general.nsfw')}</span>
      </label>
      <div className={styles.dangerActions}>
        <Button onClick={project.status === 'archived' ? onRestore : onArchive}>
          {project.status === 'archived' ? (
            <RotateCcw size={15} aria-hidden="true" />
          ) : (
            <Archive size={15} aria-hidden="true" />
          )}
          {archiveRestoreLabel}
        </Button>
        <Button className={styles.dangerButton} onClick={onDelete}>
          <Trash2 size={15} aria-hidden="true" />
          {t('projectSettings.general.delete')}
        </Button>
      </div>
    </div>
  );
}

function ModelPanel({
  draft,
  isLoading,
  onModelChange,
  selectedModels,
}: {
  readonly draft: ProjectConfiguration;
  readonly isLoading: boolean;
  readonly onModelChange: (modelType: ModelSettingsTab, modelId: string) => void;
  readonly selectedModels: readonly ProviderModel[];
}): JSX.Element {
  const { t } = useTranslation();

  if (draft.providerId === null) {
    return <QuietPanel text={t('projectSettings.modelsNoProvider')} />;
  }

  if (isLoading) {
    return <QuietPanel text={t('projectSettings.modelsLoading')} />;
  }

  return (
    <div className={styles.modelStack}>
      {modelTabs.map((modelType) => {
        const models = selectedModels.filter((model) =>
          isModelCandidateVisibleForType(model, modelType),
        );
        const value =
          modelType === 'chat'
            ? draft.chatModelId
            : modelType === 'embedding'
              ? draft.embeddingModelId
              : draft.rerankerModelId;

        return (
          <Field key={modelType} label={t(`projectSettings.models.${modelType}`)}>
            <select
              aria-label={t(`projectSettings.models.${modelType}`)}
              className={styles.select}
              onChange={(event) => onModelChange(modelType, event.target.value)}
              value={value ?? ''}
            >
              <option value="">{t('projectSettings.modelsNone')}</option>
              {models.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.displayName}
                </option>
              ))}
            </select>
          </Field>
        );
      })}
    </div>
  );
}

function MemoryPanel({
  draft,
  onEnabledChange,
  onTypeToggle,
}: {
  readonly draft: ProjectConfiguration;
  readonly onEnabledChange: (enabled: boolean) => void;
  readonly onTypeToggle: (value: ProjectMemoryType, checked: boolean) => void;
}): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className={styles.checkboxStack}>
      <p className={styles.description}>{t('projectSettings.memoryDescription')}</p>
      <label className={styles.checkboxLabel}>
        <input
          checked={draft.memory.enabled}
          onChange={(event) => onEnabledChange(event.target.checked)}
          type="checkbox"
        />
        <span>{t('projectSettings.memoryEnabled')}</span>
      </label>
      <CheckboxGroup
        checkedValues={draft.memory.types}
        label={t('projectSettings.memoryTypes')}
        onToggle={onTypeToggle}
        options={projectMemoryTypes.map((type) => ({
          id: type,
          label: describeMemoryType(type),
        }))}
      />
      <p className={styles.description}>{t('projectSettings.memoryTypesHelp')}</p>
    </div>
  );
}

function CheckboxGroup({
  checkedValues,
  label,
  onToggle,
  options,
}: {
  readonly checkedValues: readonly string[];
  readonly label: string;
  readonly onToggle: (value: ProjectMemoryType, checked: boolean) => void;
  readonly options: readonly { readonly id: ProjectMemoryType; readonly label: string }[];
}): JSX.Element {
  return (
    <div className={styles.panel} role="group" aria-label={label}>
      <p className={styles.description}>{label}</p>
      <div className={styles.checkboxGroup}>
        {options.map((option) => (
          <label className={styles.checkboxLabel} key={option.id}>
            <input
              checked={checkedValues.includes(option.id)}
              onChange={(event) => onToggle(option.id, event.target.checked)}
              type="checkbox"
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

function PromptEditorContent({
  onApply,
  onChange,
  onClose,
  value,
}: {
  readonly onApply: () => void;
  readonly onChange: (value: string) => void;
  readonly onClose: () => void;
  readonly value: string;
}): JSX.Element {
  const { t } = useTranslation();

  return (
    <>
      <ModalHeader
        closeLabel={t('projectSettings.promptEditorClose')}
        onClose={onClose}
        title={t('projectSettings.promptEditorTitle')}
        titleId="project-system-prompt-title"
      />
      <ModalBody className={styles.editorBody}>
        <textarea
          aria-label={t('projectSettings.promptEditorLabel')}
          className={styles.markdownEditor}
          onChange={(event) => onChange(event.target.value)}
          spellCheck={false}
          value={value}
        />
      </ModalBody>
      <ModalFooter>
        <FormActions>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button onClick={onApply} variant="primary">
            {t('projectSettings.applyPrompt')}
          </Button>
        </FormActions>
      </ModalFooter>
    </>
  );
}

function ProjectActionConfirmationDialog({
  action,
  isError,
  isPending,
  onClose,
  onConfirm,
}: {
  readonly action: ProjectActionConfirmation;
  readonly isError: boolean;
  readonly isPending: boolean;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}): JSX.Element {
  const { t } = useTranslation();
  const titleId = `project-${action}-confirmation-title`;
  const descriptionKey =
    action === 'delete'
      ? 'projectSettings.general.deleteDescription'
      : action === 'archive'
        ? 'projectSettings.general.archiveDescription'
        : 'projectSettings.general.restoreDescription';
  const titleKey =
    action === 'delete'
      ? 'projectSettings.general.deleteTitle'
      : action === 'archive'
        ? 'projectSettings.general.archiveTitle'
        : 'projectSettings.general.restoreTitle';
  const confirmKey =
    action === 'delete'
      ? 'projectSettings.general.deleteConfirm'
      : action === 'archive'
        ? 'projectSettings.general.archiveConfirm'
        : 'projectSettings.general.restoreConfirm';

  return (
    <ModalDialog className={styles.confirmationDialog} labelledBy={titleId}>
      <ModalHeader
        closeLabel={t('common.cancel')}
        onClose={onClose}
        title={t(titleKey)}
        titleId={titleId}
      />
      <ModalBody>
        <p className={styles.description}>{t(descriptionKey)}</p>
        {isError ? (
          <StatusChip
            className={styles.confirmationError}
            dotLabel={t('projectSettings.saveError')}
            tone="warning"
          >
            {t('projectSettings.saveError')}
          </StatusChip>
        ) : null}
      </ModalBody>
      <ModalFooter>
        <FormActions>
          <Button disabled={isPending} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            className={action === 'delete' ? styles.dangerButton : undefined}
            disabled={isPending}
            onClick={onConfirm}
            variant="primary"
          >
            {t(confirmKey)}
          </Button>
        </FormActions>
      </ModalFooter>
    </ModalDialog>
  );
}

function QuietPanel({
  text,
  tone = 'info',
}: {
  readonly text: string;
  readonly tone?: 'info' | 'warning';
}): JSX.Element {
  return (
    <div className={styles.quietState}>
      <StatusChip dotLabel={text} tone={tone}>
        {text}
      </StatusChip>
    </div>
  );
}
