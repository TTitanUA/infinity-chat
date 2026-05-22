import type { JSX } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Save } from 'lucide-react';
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
} from '@shared/ui';
import {
  isModelCandidateVisibleForType,
  type ModelSettingsTab,
} from '@features/settings/model-settings-model';
import { describeMemoryScope, describeMemoryType } from '@features/memory/memory-review-model';
import styles from './ProjectSettingsOverlay.module.css';

type ProjectSettingsTab = 'prompts' | 'provider' | 'model' | 'memory';
type Provider = IpcResponse<'providers:list'>[number];
type ProviderModel = IpcResponse<'providers:listModels'>[number];
type MemoryItem = IpcResponse<'memory:listProjectMemory'>[number];

type ProjectConfiguration = IpcResponse<'projects:getConfiguration'>;

type ProjectSettingsOverlayProps = {
  readonly onClose: () => void;
  readonly projectId: string;
  readonly sessionId: string;
};

const projectSettingsTabs: readonly ProjectSettingsTab[] = [
  'prompts',
  'provider',
  'model',
  'memory',
];

const modelTabs: readonly ModelSettingsTab[] = ['chat', 'embedding', 'reranker'];

export function ProjectSettingsOverlay({
  onClose,
  projectId,
  sessionId,
}: ProjectSettingsOverlayProps): JSX.Element {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<ProjectSettingsTab>('prompts');
  const [draft, setDraft] = useState<ProjectConfiguration | null>(null);
  const [editorDraft, setEditorDraft] = useState<string | null>(null);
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
  const memoryQuery = useQuery({
    queryKey: ['project-settings', projectId, sessionId, 'memory'],
    queryFn: () => window.infinity.memory.listProjectMemory({ projectId, sessionId }),
  });
  const updateMutation = useMutation({
    mutationFn: (input: IpcRequest<'projects:updateConfiguration'>) =>
      window.infinity.projects.updateConfiguration(input),
    onSuccess: (configuration) => {
      setDraft(configuration);
      onClose();
    },
  });

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();

        if (editorDraft !== null) {
          setEditorDraft(null);
          return;
        }

        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);

    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editorDraft, onClose]);

  const enabledProviders = useMemo(
    () => (providersQuery.data ?? []).filter((provider) => provider.enabled),
    [providersQuery.data],
  );
  const selectedModels = providerSelectionsQuery.data?.selectedModels ?? [];

  function updateDraft(next: ProjectConfiguration): void {
    setDraft(next);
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

  function handleMemoryToggle<K extends 'scopes' | 'types' | 'selectedMemoryIds'>(
    key: K,
    value: string,
    checked: boolean,
  ): void {
    if (!currentDraft) {
      return;
    }

    const current = new Set(currentDraft.memory[key]);
    if (checked) {
      current.add(value);
    } else {
      current.delete(value);
    }

    updateDraft({
      ...currentDraft,
      memory: {
        ...currentDraft.memory,
        [key]: [...current],
      },
    });
  }

  function handleSave(): void {
    if (currentDraft) {
      updateMutation.mutate(currentDraft);
    }
  }

  const isLoading =
    configurationQuery.isLoading || providersQuery.isLoading || currentDraft === null;
  const isError = configurationQuery.isError || providersQuery.isError;

  return (
    <ModalBackdrop className={styles.backdrop}>
      <ModalDialog className={styles.surface} labelledBy="project-settings-title">
        <ModalHeader
          closeLabel={t('projectSettings.close')}
          onClose={onClose}
          title={t('projectSettings.title')}
          titleId="project-settings-title"
        />
        <ModalBody className={styles.body}>
          <nav className={styles.tabs} aria-label={t('projectSettings.title')} role="tablist">
            {projectSettingsTabs.map((tab) => (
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
          {isError ? <QuietPanel text={t('projectSettings.loadError')} tone="warning" /> : null}
          {!isLoading && !isError && currentDraft ? (
            <ProjectSettingsPanel
              activeTab={activeTab}
              draft={currentDraft}
              enabledProviders={enabledProviders}
              memoryItems={memoryQuery.data ?? []}
              modelLoading={providerSelectionsQuery.isLoading}
              onEditPrompt={() => setEditorDraft(currentDraft.prompts.systemPrompt)}
              onMemoryEnabledChange={(enabled) =>
                updateDraft({
                  ...currentDraft,
                  memory: {
                    ...currentDraft.memory,
                    enabled,
                  },
                })
              }
              onMemoryToggle={handleMemoryToggle}
              onModelChange={handleModelChange}
              onProviderChange={handleProviderChange}
              selectedModels={selectedModels}
            />
          ) : null}
        </ModalBody>
        <ModalFooter>
          {updateMutation.isError ? (
            <StatusChip dotLabel={t('projectSettings.saveError')} tone="warning">
              {t('projectSettings.saveError')}
            </StatusChip>
          ) : null}
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button
            disabled={!currentDraft || updateMutation.isPending}
            onClick={handleSave}
            variant="primary"
          >
            <Save size={15} aria-hidden="true" />
            {t('projectSettings.save')}
          </Button>
        </ModalFooter>
      </ModalDialog>
      {editorDraft !== null && currentDraft ? (
        <PromptEditorDialog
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
      ) : null}
    </ModalBackdrop>
  );
}

function ProjectSettingsPanel({
  activeTab,
  draft,
  enabledProviders,
  memoryItems,
  modelLoading,
  onEditPrompt,
  onMemoryEnabledChange,
  onMemoryToggle,
  onModelChange,
  onProviderChange,
  selectedModels,
}: {
  readonly activeTab: ProjectSettingsTab;
  readonly draft: ProjectConfiguration;
  readonly enabledProviders: readonly Provider[];
  readonly memoryItems: readonly MemoryItem[];
  readonly modelLoading: boolean;
  readonly onEditPrompt: () => void;
  readonly onMemoryEnabledChange: (enabled: boolean) => void;
  readonly onMemoryToggle: (
    key: 'scopes' | 'types' | 'selectedMemoryIds',
    value: string,
    checked: boolean,
  ) => void;
  readonly onModelChange: (modelType: ModelSettingsTab, modelId: string) => void;
  readonly onProviderChange: (providerId: string) => void;
  readonly selectedModels: readonly ProviderModel[];
}): JSX.Element {
  const { t } = useTranslation();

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
        items={memoryItems}
        onEnabledChange={onMemoryEnabledChange}
        onToggle={onMemoryToggle}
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
  items,
  onEnabledChange,
  onToggle,
}: {
  readonly draft: ProjectConfiguration;
  readonly items: readonly MemoryItem[];
  readonly onEnabledChange: (enabled: boolean) => void;
  readonly onToggle: (
    key: 'scopes' | 'types' | 'selectedMemoryIds',
    value: string,
    checked: boolean,
  ) => void;
}): JSX.Element {
  const { t } = useTranslation();
  const scopeOptions = getUniqueOptions([
    ...items.map((item) => item.scopeType),
    ...draft.memory.scopes,
  ]);
  const typeOptions = getUniqueOptions([...items.map((item) => item.type), ...draft.memory.types]);

  return (
    <div className={styles.checkboxStack}>
      <label className={styles.checkboxLabel}>
        <input
          checked={draft.memory.enabled}
          onChange={(event) => onEnabledChange(event.target.checked)}
          type="checkbox"
        />
        <span>{t('projectSettings.memoryEnabled')}</span>
      </label>
      <CheckboxGroup
        checkedValues={draft.memory.scopes}
        label={t('projectSettings.memoryScopes')}
        onToggle={(value, checked) => onToggle('scopes', value, checked)}
        options={scopeOptions.map((scope) => ({
          id: scope,
          label: describeMemoryScope(scope as MemoryItem['scopeType']),
        }))}
      />
      <CheckboxGroup
        checkedValues={draft.memory.types}
        label={t('projectSettings.memoryTypes')}
        onToggle={(value, checked) => onToggle('types', value, checked)}
        options={typeOptions.map((type) => ({
          id: type,
          label: describeMemoryType(type as MemoryItem['type']),
        }))}
      />
      <div>
        <p className={styles.description}>{t('projectSettings.memoryRecords')}</p>
        <div className={styles.memoryRecordList}>
          {items.length === 0 ? (
            <p className={styles.description}>{t('projectSettings.memoryEmpty')}</p>
          ) : (
            items.map((item) => (
              <label className={styles.memoryRecordLabel} key={item.id}>
                <input
                  checked={draft.memory.selectedMemoryIds.includes(item.id)}
                  onChange={(event) =>
                    onToggle('selectedMemoryIds', item.id, event.target.checked)
                  }
                  type="checkbox"
                />
                <span className={styles.memoryRecordBody}>
                  <span>{item.content}</span>
                  <span className={styles.memoryRecordMeta}>
                    {describeMemoryScope(item.scopeType)} · {describeMemoryType(item.type)}
                  </span>
                </span>
              </label>
            ))
          )}
        </div>
      </div>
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
  readonly onToggle: (value: string, checked: boolean) => void;
  readonly options: readonly { readonly id: string; readonly label: string }[];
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

function PromptEditorDialog({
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
    <ModalDialog className={styles.wideSurface} labelledBy="project-system-prompt-title">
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

function getUniqueOptions(values: readonly string[]): readonly string[] {
  return [...new Set(values)].filter((value) => value.length > 0).sort();
}
