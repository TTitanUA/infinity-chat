/* eslint-disable react-refresh/only-export-components -- Settings tab metadata is colocated with panel rendering. */
import type { FormEvent, JSX, ReactNode } from 'react';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Brain,
  Database,
  Globe2,
  Palette,
  Pencil,
  Plug,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Star,
  TestTubeDiagonal,
  Trash2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { appThemeQueryKey } from '@app/theme';
import type { SettingsMode } from '@app/state';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { applyTheme, isThemeId, themeIds, themeLabels, type ThemeId } from '@shared/theme/theme';
import {
  parseMemorySettings,
  type MemoryCandidateReviewStrictness,
  type MemoryRetrievalBudgetLevel,
  type MemorySettings,
} from '@shared/memory-settings';
import {
  Button,
  EmptyState,
  Field,
  FormActions,
  ListRow,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  SegmentedControl,
  StatusChip,
  TextInput,
  Toolbar,
} from '@shared/ui';
import {
  createProviderFormDefaults,
  createProviderFormFromProvider,
  modelCountLabel,
  OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL,
  probeResultLabel,
  providerFormHasErrors,
  providerFormToProbeInput,
  providerFormToSaveInput,
  providerFormToUpdateInput,
  validateProviderForm,
  type Provider,
  type ProviderFormErrors,
  type ProviderFormState,
  type ProviderModel,
} from './provider-settings-model';
import { ModelAddWizard } from './ModelAddWizard';
import {
  getModelTypeDescription,
  getTokenLimitHelp,
  getTokenLimitLabel,
  isModelCandidateVisibleForType,
  modelTypeFromSettingsTab,
  type ModelSettingsTab,
} from './model-settings-model';
import { isVisibleInSettingsMode } from './settings-visibility';
import styles from './SettingsScreen.module.css';

export type SettingsTabId = 'general' | 'providers' | 'models' | 'memory';

export type SettingsTabDefinition = {
  readonly icon: LucideIcon;
  readonly id: SettingsTabId;
  readonly translationKey: string;
};

export const settingsTabs: readonly SettingsTabDefinition[] = [
  { icon: SlidersHorizontal, id: 'general', translationKey: 'routes.settings.tabs.general' },
  { icon: Plug, id: 'providers', translationKey: 'routes.settings.tabs.providers' },
  { icon: Brain, id: 'models', translationKey: 'routes.settings.tabs.models' },
  { icon: Database, id: 'memory', translationKey: 'routes.settings.tabs.memory' },
];

type ProviderSelections = IpcResponse<'models:getProviderSelections'>;
type ProviderSelectionModel = IpcResponse<'models:addProviderModel'>;
type UpdateProviderModelInput = IpcRequest<'models:updateProviderModel'>;

function upsertProviderSelectionModel(
  current: ProviderSelections | undefined,
  model: ProviderSelectionModel,
  modelType: ModelSettingsTab,
  providerId: string,
): ProviderSelections {
  const base = current?.providerId === providerId ? current : undefined;
  const selectedModels = base?.selectedModels ?? [];
  const nextSelectedModels = selectedModels.some((selectedModel) => selectedModel.id === model.id)
    ? selectedModels.map((selectedModel) => (selectedModel.id === model.id ? model : selectedModel))
    : [...selectedModels, model];

  return {
    providerId,
    selectedModels: nextSelectedModels,
    defaultChatModelId: base?.defaultChatModelId ?? (modelType === 'chat' ? model.id : null),
    defaultEmbeddingModelId:
      base?.defaultEmbeddingModelId ?? (modelType === 'embedding' ? model.id : null),
    defaultRerankerModelId:
      base?.defaultRerankerModelId ?? (modelType === 'reranker' ? model.id : null),
  };
}

export type SettingsPanelProps = {
  readonly activeTab: SettingsTabId;
  readonly currentMode: SettingsMode;
  readonly onModeSelect: (mode: string) => void;
};

export function SettingsPanel({
  activeTab,
  currentMode,
  onModeSelect,
}: SettingsPanelProps): JSX.Element {
  if (activeTab === 'providers') {
    return <ProvidersPanel />;
  }

  if (activeTab === 'models') {
    return <ModelsPanel />;
  }

  if (activeTab === 'memory') {
    return <MemoryPanel currentMode={currentMode} />;
  }

  return <GeneralPanel currentMode={currentMode} onModeSelect={onModeSelect} />;
}

function GeneralPanel({
  currentMode,
  onModeSelect,
}: {
  readonly currentMode: SettingsMode;
  readonly onModeSelect: (mode: string) => void;
}): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className={styles.panel}>
      <div className={styles.modeRow}>
        <span>{t('routes.settings.mode')}</span>
        <SegmentedControl
          ariaLabel={t('routes.settings.mode')}
          onSelect={onModeSelect}
          selectedId={currentMode}
          segments={[
            { id: 'basic', label: t('common.basic') },
            { id: 'advanced', label: t('common.advanced') },
            { id: 'expert', label: t('common.expert') },
          ]}
        />
      </div>
      <SettingsRow
        detail={t('routes.settings.languageValue')}
        title={t('routes.settings.language')}
        value={<Globe2 size={18} aria-hidden="true" />}
      />
      {currentMode === 'basic' ? (
        <SettingsRow
          detail={t('routes.settings.themeValue')}
          title={t('routes.settings.theme')}
          value={<Palette size={18} aria-hidden="true" />}
        />
      ) : null}
      <SettingsRow
        detail={<ThemeDetail />}
        minimumMode="advanced"
        mode={currentMode}
        title={t('routes.settings.theme')}
        value={<ThemeSelect currentMode={currentMode} />}
      />
    </div>
  );
}

function ThemeDetail(): JSX.Element {
  const themeQuery = useQuery({
    queryKey: appThemeQueryKey,
    queryFn: () => window.infinity.appSettings.get({ key: 'theme' }),
  });
  const selectedTheme = isThemeId(themeQuery.data?.value) ? themeQuery.data.value : 'infinity-dark';

  return <>{themeLabels[selectedTheme]}</>;
}

function ThemeSelect({ currentMode }: { readonly currentMode: SettingsMode }): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const themeQuery = useQuery({
    queryKey: appThemeQueryKey,
    queryFn: () => window.infinity.appSettings.get({ key: 'theme' }),
  });
  const selectedTheme = isThemeId(themeQuery.data?.value) ? themeQuery.data.value : 'infinity-dark';
  const setThemeMutation = useMutation({
    mutationFn: (themeId: ThemeId) =>
      window.infinity.appSettings.set({ key: 'theme', value: themeId }),
    onSuccess: async (setting) => {
      const themeId = isThemeId(setting.value) ? setting.value : 'infinity-dark';
      applyTheme(themeId);
      await queryClient.invalidateQueries({ queryKey: appThemeQueryKey });
    },
  });

  return (
    <select
      aria-label={t('routes.settings.themeSelect')}
      className={styles.select}
      disabled={!isVisibleInSettingsMode('advanced', currentMode) || setThemeMutation.isPending}
      onChange={(event) => {
        if (isThemeId(event.target.value)) {
          setThemeMutation.mutate(event.target.value);
        }
      }}
      value={selectedTheme}
    >
      {themeIds.map((themeId) => (
        <option key={themeId} value={themeId}>
          {themeLabels[themeId]}
        </option>
      ))}
    </select>
  );
}

function ProvidersPanel(): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<ProviderFormState | null>(null);
  const [formErrors, setFormErrors] = useState<ProviderFormErrors>({});
  const [probeResult, setProbeResult] =
    useState<IpcResponse<'providers:probeOpenAiCompatible'> | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const providersQuery = useQuery({
    queryKey: ['settings', 'providers'],
    queryFn: () => window.infinity.providers.list(),
  });
  const defaultSelectionQuery = useQuery({
    queryKey: ['settings', 'models', 'default-selection'],
    queryFn: () => window.infinity.models.getDefaultSelection(),
  });
  const providers = providersQuery.data ?? [];
  const providerIds = providers.map((provider) => provider.id);
  const modelCountsQuery = useQuery({
    enabled: providerIds.length > 0,
    queryKey: ['settings', 'providers', 'model-counts', providerIds],
    queryFn: async () => {
      const entries = await Promise.all(
        providerIds.map(
          async (providerId) =>
            [
              providerId,
              (await window.infinity.providers.listModels({ providerId })).length,
            ] as const,
        ),
      );

      return Object.fromEntries(entries) as Record<string, number>;
    },
  });
  const invalidateProviderQueries = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['settings', 'providers'] }),
      queryClient.invalidateQueries({ queryKey: ['settings', 'models'] }),
      queryClient.invalidateQueries({ queryKey: ['settings', 'models', 'default-selection'] }),
    ]);
  };
  const saveMutation = useMutation({
    mutationFn: (input: ProviderFormState) =>
      input.providerId
        ? window.infinity.providers.updateOpenAiCompatible(providerFormToUpdateInput(input))
        : window.infinity.providers.saveOpenAiCompatible(providerFormToSaveInput(input)),
    onSuccess: async () => {
      setForm(null);
      setFormErrors({});
      setMutationError(null);
      setProbeResult(null);
      await invalidateProviderQueries();
    },
    onError: (error) => {
      setMutationError(
        toProviderMutationErrorMessage(error, t('routes.settings.providerSaveError')),
      );
    },
  });
  const probeMutation = useMutation({
    mutationFn: (input: ProviderFormState) =>
      window.infinity.providers.probeOpenAiCompatible(providerFormToProbeInput(input)),
    onSuccess: (result) => {
      setMutationError(null);
      setProbeResult(result);
    },
    onError: (error) => {
      setMutationError(
        toProviderMutationErrorMessage(error, t('routes.settings.providerProbeError')),
      );
    },
  });
  const syncMutation = useMutation({
    mutationFn: (providerId: string) => window.infinity.providers.syncModels({ providerId }),
    onSuccess: async () => {
      setMutationError(null);
      await invalidateProviderQueries();
    },
    onError: (error) => {
      setMutationError(
        toProviderMutationErrorMessage(error, t('routes.settings.providerSyncError')),
      );
    },
  });
  const setEnabledMutation = useMutation({
    mutationFn: (input: { readonly providerId: string; readonly enabled: boolean }) =>
      window.infinity.providers.setEnabled(input),
    onSuccess: async () => {
      setMutationError(null);
      await invalidateProviderQueries();
    },
    onError: (error) => {
      setMutationError(
        toProviderMutationErrorMessage(error, t('routes.settings.providerToggleError')),
      );
    },
  });
  const setDefaultProviderMutation = useMutation({
    mutationFn: (providerId: string) => window.infinity.models.setDefaultProvider({ providerId }),
    onSuccess: async () => {
      setMutationError(null);
      await invalidateProviderQueries();
    },
    onError: (error) => {
      setMutationError(
        toProviderMutationErrorMessage(error, t('routes.settings.providerDefaultError')),
      );
    },
  });

  function openCreateForm(): void {
    setForm(createProviderFormDefaults());
    setFormErrors({});
    setMutationError(null);
    setProbeResult(null);
  }

  function openEditForm(provider: Provider): void {
    setForm(createProviderFormFromProvider(provider));
    setFormErrors({});
    setMutationError(null);
    setProbeResult(null);
  }

  function submitForm(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();

    if (!form) {
      return;
    }

    const errors = validateProviderForm(form);
    setFormErrors(errors);

    if (providerFormHasErrors(errors)) {
      return;
    }

    setMutationError(null);
    saveMutation.mutate(form);
  }

  function probeForm(input: ProviderFormState): void {
    const errors = validateProviderForm(input);
    setFormErrors(errors);

    if (providerFormHasErrors(errors)) {
      return;
    }

    setMutationError(null);
    probeMutation.mutate(input);
  }

  function probeProvider(provider: Provider): void {
    const input = createProviderFormFromProvider(provider);

    setMutationError(null);
    probeMutation.mutate(input);
  }

  function syncProvider(provider: Provider): void {
    if (!provider.enabled) {
      setMutationError(t('routes.settings.providerSyncUnavailable'));
      return;
    }

    setMutationError(null);
    syncMutation.mutate(provider.id);
  }

  if (providersQuery.isLoading) {
    return <QuietPanel text={t('routes.settings.providersLoading')} />;
  }

  if (providersQuery.isError) {
    return <QuietPanel text={t('routes.settings.providersLoadError')} tone="warning" />;
  }

  return (
    <div className={styles.panel}>
      <Toolbar>
        <Button onClick={openCreateForm} variant="primary">
          <Plus size={15} aria-hidden="true" />
          {t('routes.settings.providerAdd')}
        </Button>
      </Toolbar>
      {providers.length === 0 ? (
        <EmptyState title={t('routes.settings.providersEmpty')} />
      ) : (
        <div>
          {providers.map((provider) => {
            const modelCount = modelCountsQuery.data?.[provider.id] ?? 0;
            const isDefaultProvider = defaultSelectionQuery.data?.providerId === provider.id;

            return (
              <ProviderRow
                key={provider.id}
                defaultProviderPending={setDefaultProviderMutation.isPending}
                isDefaultProvider={isDefaultProvider}
                modelCount={modelCount}
                onEdit={() => openEditForm(provider)}
                onProbe={() => probeProvider(provider)}
                onSetDefaultProvider={() => {
                  if (!provider.enabled) {
                    return;
                  }

                  setMutationError(null);
                  setDefaultProviderMutation.mutate(provider.id);
                }}
                onSetEnabled={() => {
                  setMutationError(null);
                  setEnabledMutation.mutate({
                    enabled: !provider.enabled,
                    providerId: provider.id,
                  });
                }}
                onSync={() => syncProvider(provider)}
                provider={provider}
                setEnabledPending={setEnabledMutation.isPending}
                syncPending={syncMutation.isPending}
              />
            );
          })}
        </div>
      )}
      {probeResult && !form ? (
        <div className={styles.providerStatus}>
          <StatusChip dotLabel={probeResultLabel(probeResult)} tone="success">
            {probeResultLabel(probeResult)}
          </StatusChip>
        </div>
      ) : null}
      {mutationError ? (
        <div className={styles.providerStatus}>
          <StatusChip dotLabel={mutationError} tone="warning">
            {mutationError}
          </StatusChip>
        </div>
      ) : null}
      {form ? (
        <ProviderForm
          errors={formErrors}
          form={form}
          onCancel={() => {
            setForm(null);
            setFormErrors({});
            setMutationError(null);
            setProbeResult(null);
          }}
          onChange={setForm}
          onProbe={() => probeForm(form)}
          onSubmit={submitForm}
          probePending={probeMutation.isPending}
          probeResult={probeResult}
          savePending={saveMutation.isPending}
        />
      ) : null}
    </div>
  );
}

function ProviderRow({
  defaultProviderPending,
  isDefaultProvider,
  modelCount,
  onEdit,
  onProbe,
  onSetDefaultProvider,
  onSetEnabled,
  onSync,
  provider,
  setEnabledPending,
  syncPending,
}: {
  readonly defaultProviderPending: boolean;
  readonly isDefaultProvider: boolean;
  readonly modelCount: number;
  readonly onEdit: () => void;
  readonly onProbe: () => void;
  readonly onSetDefaultProvider: () => void;
  readonly onSetEnabled: () => void;
  readonly onSync: () => void;
  readonly provider: Provider;
  readonly setEnabledPending: boolean;
  readonly syncPending: boolean;
}): JSX.Element {
  const { t } = useTranslation();
  const isOpenAiCompatible = provider.kind === 'openai-compatible';
  const syncUnavailableReason = provider.enabled
    ? undefined
    : t('routes.settings.providerSyncUnavailable');

  return (
    <ListRow
      actions={
        <>
          <StatusChip
            dotLabel={provider.enabled ? t('routes.settings.active') : t('common.disabled')}
            tone={provider.enabled ? 'success' : 'warning'}
          >
            {provider.enabled ? t('routes.settings.active') : t('common.disabled')}
          </StatusChip>
          {isDefaultProvider ? (
            <StatusChip dotLabel={t('routes.settings.providerDefaultCurrent')} tone="success">
              {t('routes.settings.providerDefaultCurrent')}
            </StatusChip>
          ) : provider.enabled ? (
            <Button
              aria-label={`${t('routes.settings.providerDefaultMake')} ${provider.name}`}
              disabled={defaultProviderPending}
              onClick={onSetDefaultProvider}
            >
              <Plug size={15} aria-hidden="true" />
              {t('routes.settings.providerDefaultMake')}
            </Button>
          ) : null}
          {isOpenAiCompatible ? (
            <Button
              aria-label={`${t('routes.settings.providerProbe')} ${provider.name}`}
              onClick={onProbe}
            >
              <TestTubeDiagonal size={15} aria-hidden="true" />
              {t('routes.settings.providerProbe')}
            </Button>
          ) : null}
          <Button
            aria-label={`${t('routes.settings.providerSyncModels')} ${provider.name}`}
            disabled={syncPending || !provider.enabled}
            onClick={onSync}
            title={syncUnavailableReason}
          >
            <RefreshCw size={15} aria-hidden="true" />
            {t('routes.settings.providerSync')}
          </Button>
          {!provider.enabled ? (
            <StatusChip dotLabel={t('routes.settings.providerSyncUnavailable')} tone="warning">
              {t('routes.settings.providerSyncUnavailable')}
            </StatusChip>
          ) : null}
          {isOpenAiCompatible ? (
            <Button
              aria-label={`${t('routes.settings.providerEdit')} ${provider.name}`}
              onClick={onEdit}
            >
              <Pencil size={15} aria-hidden="true" />
              {t('routes.settings.providerEdit')}
            </Button>
          ) : null}
          <Button
            aria-label={`${
              provider.enabled
                ? t('routes.settings.providerDisable')
                : t('routes.settings.providerEnable')
            } ${provider.name}`}
            disabled={setEnabledPending}
            onClick={onSetEnabled}
          >
            {provider.enabled ? (
              <PowerOff size={15} aria-hidden="true" />
            ) : (
              <Power size={15} aria-hidden="true" />
            )}
            {provider.enabled
              ? t('routes.settings.providerDisable')
              : t('routes.settings.providerEnable')}
          </Button>
        </>
      }
      meta={
        <>
          <span>{formatProviderDetail(provider)}</span>
          <br />
          <span>{modelCountLabel(modelCount)}</span>
        </>
      }
      title={provider.name}
    />
  );
}

function ProviderForm({
  errors,
  form,
  onCancel,
  onChange,
  onProbe,
  onSubmit,
  probePending,
  probeResult,
  savePending,
}: {
  readonly errors: ProviderFormErrors;
  readonly form: ProviderFormState;
  readonly onCancel: () => void;
  readonly onChange: (form: ProviderFormState) => void;
  readonly onProbe: () => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly probePending: boolean;
  readonly probeResult: IpcResponse<'providers:probeOpenAiCompatible'> | null;
  readonly savePending: boolean;
}): JSX.Element {
  const { t } = useTranslation();
  const apiKeyDisplayValue =
    form.apiKey === OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL ? '' : form.apiKey;

  return (
    <form className={styles.providerForm} onSubmit={onSubmit}>
      <div className={styles.formGrid}>
        <Field error={errors.name} label={t('routes.settings.providerFields.name')}>
          <TextInput
            aria-label={t('routes.settings.providerFields.name')}
            onChange={(event) => onChange({ ...form, name: event.target.value })}
            value={form.name}
          />
        </Field>
        <Field error={errors.baseUrl} label={t('routes.settings.providerFields.baseUrl')}>
          <TextInput
            aria-label={t('routes.settings.providerFields.baseUrl')}
            onChange={(event) => onChange({ ...form, baseUrl: event.target.value })}
            value={form.baseUrl}
          />
        </Field>
        <Field error={errors.apiKey} label={t('routes.settings.providerFields.apiKey')}>
          <TextInput
            aria-label={t('routes.settings.providerFields.apiKey')}
            onChange={(event) => onChange({ ...form, apiKey: event.target.value })}
            placeholder={
              form.apiKey === OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL
                ? t('routes.settings.providerApiKeyMasked')
                : undefined
            }
            type="password"
            value={apiKeyDisplayValue}
          />
        </Field>
        <Field error={errors.timeoutMs} label={t('routes.settings.providerFields.timeoutMs')}>
          <TextInput
            aria-label={t('routes.settings.providerFields.timeoutMs')}
            inputMode="numeric"
            onChange={(event) => onChange({ ...form, timeoutMs: event.target.value })}
            type="number"
            value={form.timeoutMs}
          />
        </Field>
        <div className={styles.fieldFull}>
          <span className={styles.fieldLabel}>{t('routes.settings.providerLocationTitle')}</span>
          <SegmentedControl
            ariaLabel={t('routes.settings.providerLocationTitle')}
            onSelect={(id) => {
              onChange({
                ...form,
                externalDataNoticeAccepted:
                  id === 'external' ? form.externalDataNoticeAccepted : false,
                providerLocation: id === 'external' ? 'external' : 'local',
              });
            }}
            selectedId={form.providerLocation}
            segments={[
              { id: 'local', label: t('routes.settings.providerLocationLocal') },
              { id: 'external', label: t('routes.settings.providerLocationExternal') },
            ]}
          />
        </div>
        {form.providerLocation === 'external' ? (
          <label className={styles.checkboxLabel}>
            <input
              checked={form.externalDataNoticeAccepted}
              onChange={(event) =>
                onChange({ ...form, externalDataNoticeAccepted: event.target.checked })
              }
              type="checkbox"
            />
            <span>{t('providers.externalNoticeAccept')}</span>
            {errors.externalDataNoticeAccepted ? (
              <strong className={styles.fieldError}>{errors.externalDataNoticeAccepted}</strong>
            ) : null}
          </label>
        ) : null}
      </div>
      <FormActions>
        {probeResult ? (
          <StatusChip dotLabel={probeResultLabel(probeResult)} tone="success">
            {probeResultLabel(probeResult)}
          </StatusChip>
        ) : null}
        <Button disabled={probePending} onClick={onProbe}>
          <TestTubeDiagonal size={15} aria-hidden="true" />
          {t('routes.settings.providerProbe')}
        </Button>
        <Button disabled={savePending} type="submit" variant="primary">
          <Save size={15} aria-hidden="true" />
          {t('routes.settings.providerSave')}
        </Button>
        <Button onClick={onCancel}>{t('common.cancel')}</Button>
      </FormActions>
    </form>
  );
}

function ModelsPanel(): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);
  const [activeModelTab, setActiveModelTab] = useState<ModelSettingsTab>('chat');
  const [wizardOpen, setWizardOpen] = useState(false);
  const [editingRerankerModel, setEditingRerankerModel] = useState<ProviderModel | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const providersQuery = useQuery({
    queryKey: ['settings', 'providers', 'models-panel'],
    queryFn: () => window.infinity.providers.list(),
  });
  const defaultSelectionQuery = useQuery({
    queryKey: ['settings', 'models', 'default-selection'],
    queryFn: () => window.infinity.models.getDefaultSelection(),
  });
  const enabledProviders = (providersQuery.data ?? []).filter((provider) => provider.enabled);
  const resolvedProviderId =
    selectedProviderId ??
    (defaultSelectionQuery.data?.providerId &&
    enabledProviders.some((provider) => provider.id === defaultSelectionQuery.data?.providerId)
      ? defaultSelectionQuery.data.providerId
      : enabledProviders[0]?.id) ??
    null;
  const catalogQuery = useQuery({
    enabled: resolvedProviderId !== null,
    queryKey: ['settings', 'models', 'catalog', resolvedProviderId],
    queryFn: () => window.infinity.providers.listModels({ providerId: resolvedProviderId ?? '' }),
  });
  const providerSelectionsQuery = useQuery({
    enabled: resolvedProviderId !== null,
    queryKey: ['settings', 'models', 'provider-selections', resolvedProviderId],
    queryFn: () =>
      window.infinity.models.getProviderSelections({ providerId: resolvedProviderId ?? '' }),
  });
  const addModelMutation = useMutation({
    mutationFn: (input: Parameters<typeof window.infinity.models.addProviderModel>[0]) =>
      window.infinity.models.addProviderModel(input),
    onSuccess: async (model, input) => {
      setMutationError(null);
      setWizardOpen(false);
      queryClient.setQueryData<ProviderSelections>(
        ['settings', 'models', 'provider-selections', input.providerId],
        (current) =>
          upsertProviderSelectionModel(current, model, input.modelType, input.providerId),
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['settings', 'models', 'default-selection'] }),
        queryClient.invalidateQueries({
          queryKey: ['settings', 'models', 'provider-selections', input.providerId],
        }),
        queryClient.invalidateQueries({
          queryKey: ['settings', 'models', 'catalog', input.providerId],
        }),
      ]);
    },
    onError: (error) => {
      setMutationError(toProviderMutationErrorMessage(error, t('routes.settings.modelsSaveError')));
    },
  });
  const updateModelMutation = useMutation({
    mutationFn: (input: UpdateProviderModelInput) =>
      window.infinity.models.updateProviderModel(input),
    onSuccess: async (model) => {
      setMutationError(null);
      setEditingRerankerModel(null);

      if (resolvedProviderId !== null) {
        queryClient.setQueryData<ProviderSelections>(
          ['settings', 'models', 'provider-selections', resolvedProviderId],
          (current) =>
            upsertProviderSelectionModel(current, model, activeModelType, resolvedProviderId),
        );
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['settings', 'models', 'provider-selections'] }),
        queryClient.invalidateQueries({ queryKey: ['settings', 'models', 'catalog'] }),
      ]);
    },
    onError: (error) => {
      setMutationError(toProviderMutationErrorMessage(error, t('routes.settings.modelsSaveError')));
    },
  });
  const setDefaultMutation = useMutation({
    mutationFn: (input: {
      readonly modelId: string;
      readonly modelType: ModelSettingsTab;
      readonly providerId: string;
    }) => window.infinity.models.setDefaultProviderModel(input),
    onSuccess: async () => {
      setMutationError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['settings', 'models', 'default-selection'] }),
        queryClient.invalidateQueries({ queryKey: ['settings', 'models', 'provider-selections'] }),
      ]);
    },
    onError: (error) => {
      setMutationError(toProviderMutationErrorMessage(error, t('routes.settings.modelsSaveError')));
    },
  });
  const removeModelMutation = useMutation({
    mutationFn: (
      input: Parameters<typeof window.infinity.models.removeProviderModelSelection>[0],
    ) => window.infinity.models.removeProviderModelSelection(input),
    onSuccess: async () => {
      setMutationError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['settings', 'models', 'default-selection'] }),
        queryClient.invalidateQueries({ queryKey: ['settings', 'models', 'provider-selections'] }),
      ]);
    },
    onError: (error) => {
      setMutationError(toProviderMutationErrorMessage(error, t('routes.settings.modelsSaveError')));
    },
  });
  const activeModelType = modelTypeFromSettingsTab(activeModelTab);
  const selectedModels = providerSelectionsQuery.data?.selectedModels ?? [];
  const visibleModels = selectedModels.filter((model) =>
    isModelCandidateVisibleForType(model, activeModelType),
  );
  const defaultModelId =
    activeModelType === 'chat'
      ? providerSelectionsQuery.data?.defaultChatModelId
      : activeModelType === 'embedding'
        ? providerSelectionsQuery.data?.defaultEmbeddingModelId
        : providerSelectionsQuery.data?.defaultRerankerModelId;
  const canAddModel = resolvedProviderId !== null;

  if (
    providersQuery.isLoading ||
    defaultSelectionQuery.isLoading ||
    catalogQuery.isLoading ||
    providerSelectionsQuery.isLoading
  ) {
    return <QuietPanel text={t('routes.settings.modelsLoading')} />;
  }

  if (
    providersQuery.isError ||
    defaultSelectionQuery.isError ||
    catalogQuery.isError ||
    providerSelectionsQuery.isError
  ) {
    return <QuietPanel text={t('routes.settings.modelsLoadError')} tone="warning" />;
  }

  if (enabledProviders.length === 0) {
    return <QuietPanel text={t('routes.settings.modelsNoEnabledProviders')} />;
  }

  return (
    <div className={styles.panel}>
      <Toolbar className={styles.modelToolbar}>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>{t('routes.settings.modelsSelectedProvider')}</span>
          <select
            aria-label={t('routes.settings.modelsSelectedProvider')}
            className={styles.select}
            onChange={(event) => {
              setMutationError(null);
              setSelectedProviderId(event.target.value || null);
            }}
            value={resolvedProviderId ?? ''}
          >
            {enabledProviders.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {provider.name}
              </option>
            ))}
          </select>
        </label>
        <Button
          disabled={!canAddModel}
          onClick={() => {
            if (canAddModel) {
              setWizardOpen(true);
            }
          }}
          variant="primary"
        >
          <Plus size={15} aria-hidden="true" />
          {t('routes.settings.modelAdd')}
        </Button>
      </Toolbar>
      <div className={styles.modelTypeSection}>
        <SegmentedControl
          ariaLabel={t('routes.settings.modelInnerTabsLabel')}
          onSelect={(id) =>
            setActiveModelTab(
              id === 'embedding' ? 'embedding' : id === 'reranker' ? 'reranker' : 'chat',
            )
          }
          selectedId={activeModelTab}
          segments={[
            { id: 'chat', label: t('routes.settings.modelTabChat') },
            { id: 'embedding', label: t('routes.settings.modelTabEmbedding') },
            { id: 'reranker', label: t('routes.settings.modelTabReranker') },
          ]}
        />
        <p className={styles.modelTypeDescription}>{getModelTypeDescription(activeModelTab)}</p>
      </div>
      {mutationError ? (
        <div className={styles.providerStatus}>
          <StatusChip dotLabel={mutationError} tone="warning">
            {mutationError}
          </StatusChip>
        </div>
      ) : null}
      {visibleModels.length === 0 ? (
        <EmptyState
          title={
            activeModelType === 'chat'
              ? t('routes.settings.modelEmptyChat')
              : activeModelType === 'embedding'
                ? t('routes.settings.modelEmptyEmbedding')
                : t('routes.settings.modelEmptyReranker')
          }
        />
      ) : (
        <div>
          {visibleModels.map((model) => (
            <ListRow
              actions={
                <>
                  {defaultModelId !== model.id ? (
                    <Button
                      aria-label={`${t('routes.settings.modelDefaultMake')} ${model.displayName}`}
                      disabled={!resolvedProviderId || setDefaultMutation.isPending}
                      onClick={() => {
                        if (!resolvedProviderId) {
                          return;
                        }

                        setDefaultMutation.mutate({
                          modelId: model.id,
                          modelType: activeModelType,
                          providerId: resolvedProviderId,
                        });
                      }}
                    >
                      <Star size={15} aria-hidden="true" />
                      {t('routes.settings.modelDefaultMake')}
                    </Button>
                  ) : null}
                  {activeModelType === 'reranker' ? (
                    <Button
                      aria-label={`${t('routes.settings.modelEditReranker')} ${model.displayName}`}
                      disabled={updateModelMutation.isPending}
                      onClick={() => setEditingRerankerModel(model)}
                    >
                      <Pencil size={15} aria-hidden="true" />
                      {t('routes.settings.modelEditReranker')}
                    </Button>
                  ) : null}
                  <Button
                    aria-label={`${t('routes.settings.modelRemove')} ${model.displayName}`}
                    disabled={!resolvedProviderId || removeModelMutation.isPending}
                    onClick={() => {
                      if (!resolvedProviderId) {
                        return;
                      }

                      removeModelMutation.mutate({
                        modelId: model.id,
                        providerId: resolvedProviderId,
                      });
                    }}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                    {t('routes.settings.modelRemove')}
                  </Button>
                </>
              }
              badge={
                defaultModelId === model.id ? (
                  <StatusChip dotLabel={t('routes.settings.modelDefaultCurrent')} tone="success">
                    {t('routes.settings.modelDefaultCurrent')}
                  </StatusChip>
                ) : null
              }
              key={model.id}
              meta={`${model.providerModelId} · ${formatModelTokenLimit(model)} · ${formatModelTokenizerProfile(
                model,
                t,
              )}`}
              title={model.displayName}
            />
          ))}
        </div>
      )}
      {wizardOpen && resolvedProviderId && activeModelType ? (
        <ModelAddWizard
          candidates={catalogQuery.data ?? []}
          modelType={activeModelType}
          onClose={() => setWizardOpen(false)}
          onSubmit={(input) => addModelMutation.mutate(input)}
          pending={addModelMutation.isPending}
          providerId={resolvedProviderId}
        />
      ) : null}
      {editingRerankerModel !== null ? (
        <RerankerSettingsDialog
          model={editingRerankerModel}
          onClose={() => setEditingRerankerModel(null)}
          onSubmit={(input) => updateModelMutation.mutate(input)}
          pending={updateModelMutation.isPending}
        />
      ) : null}
    </div>
  );
}

function RerankerSettingsDialog({
  model,
  onClose,
  onSubmit,
  pending,
}: {
  readonly model: ProviderModel;
  readonly onClose: () => void;
  readonly onSubmit: (input: UpdateProviderModelInput) => void;
  readonly pending: boolean;
}): JSX.Element {
  const { t } = useTranslation();
  const [displayName, setDisplayName] = useState(model.displayName);
  const [tokenLimit, setTokenLimit] = useState(String(model.contextWindow ?? 8096));
  const [endpoint, setEndpoint] = useState(model.rerankerSettings?.endpoint ?? '');
  const [apiKey, setApiKey] = useState('');
  const [rerankerModel, setRerankerModel] = useState(
    model.rerankerSettings?.model ?? model.providerModelId,
  );
  const [error, setError] = useState<string | null>(null);

  function submitForm(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();

    const trimmedDisplayName = displayName.trim();
    const parsedTokenLimit = Number(tokenLimit);
    const trimmedEndpoint = endpoint.trim();
    const trimmedModel = rerankerModel.trim();

    if (
      trimmedDisplayName.length === 0 ||
      !Number.isInteger(parsedTokenLimit) ||
      parsedTokenLimit < 256 ||
      parsedTokenLimit > 1000000 ||
      trimmedEndpoint.length === 0 ||
      trimmedModel.length === 0
    ) {
      setError(t('routes.settings.modelWizardInvalidDetails'));
      return;
    }

    try {
      new URL(trimmedEndpoint);
    } catch {
      setError(t('routes.settings.modelWizardInvalidDetails'));
      return;
    }

    setError(null);
    onSubmit({
      modelId: model.id,
      displayName: trimmedDisplayName,
      tokenLimit: parsedTokenLimit,
      rerankerSettings: {
        endpoint: trimmedEndpoint,
        apiKey:
          apiKey.trim().length === 0 && model.rerankerSettings?.hasApiKey
            ? OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL
            : apiKey.trim(),
        model: trimmedModel,
      },
    });
  }

  return (
    <ModalBackdrop>
      <ModalDialog className={styles.modelWizardDialog} labelledBy="reranker-settings-dialog-title">
        <ModalHeader
          closeLabel={t('common.cancel')}
          onClose={onClose}
          title={t('routes.settings.modelEditRerankerTitle')}
          titleId="reranker-settings-dialog-title"
        />
        <form className={styles.modelWizardForm} onSubmit={submitForm}>
          <ModalBody className={styles.modelWizardBody}>
            <Field
              help={t('routes.settings.modelWizardDisplayNameHelp')}
              label={t('routes.settings.modelWizardDisplayName')}
            >
              <TextInput
                aria-label={t('routes.settings.modelWizardDisplayName')}
                onChange={(event) => {
                  setDisplayName(event.currentTarget.value);
                  setError(null);
                }}
                value={displayName}
              />
            </Field>
            <Field help={getTokenLimitHelp('reranker')} label={getTokenLimitLabel('reranker')}>
              <TextInput
                aria-label={getTokenLimitLabel('reranker')}
                inputMode="numeric"
                onChange={(event) => {
                  setTokenLimit(event.currentTarget.value);
                  setError(null);
                }}
                type="number"
                value={tokenLimit}
              />
            </Field>
            <Field
              help={t('routes.settings.modelWizardRerankerEndpointHelp')}
              label={t('routes.settings.modelWizardRerankerEndpoint')}
            >
              <TextInput
                aria-label={t('routes.settings.modelWizardRerankerEndpoint')}
                onChange={(event) => {
                  setEndpoint(event.currentTarget.value);
                  setError(null);
                }}
                value={endpoint}
              />
            </Field>
            <Field
              help={t('routes.settings.modelWizardRerankerApiKeyHelp')}
              label={t('routes.settings.modelWizardRerankerApiKey')}
            >
              <TextInput
                aria-label={t('routes.settings.modelWizardRerankerApiKey')}
                onChange={(event) => {
                  setApiKey(event.currentTarget.value);
                  setError(null);
                }}
                placeholder={model.rerankerSettings?.hasApiKey ? '••••••••' : undefined}
                type="password"
                value={apiKey}
              />
            </Field>
            <Field
              help={t('routes.settings.modelWizardRerankerModelHelp')}
              label={t('routes.settings.modelWizardRerankerModel')}
            >
              <TextInput
                aria-label={t('routes.settings.modelWizardRerankerModel')}
                onChange={(event) => {
                  setRerankerModel(event.currentTarget.value);
                  setError(null);
                }}
                value={rerankerModel}
              />
            </Field>
            {error ? <strong className={styles.fieldError}>{error}</strong> : null}
          </ModalBody>
          <ModalFooter className={styles.modelWizardFooter}>
            <Button onClick={onClose}>{t('common.cancel')}</Button>
            <Button disabled={pending} type="submit" variant="primary">
              <Save size={15} aria-hidden="true" />
              {t('routes.settings.modelSaveSubmit')}
            </Button>
          </ModalFooter>
        </form>
      </ModalDialog>
    </ModalBackdrop>
  );
}

const memorySettingsQueryKey = ['settings', 'memory'] as const;
const retrievalBudgetLevels: readonly MemoryRetrievalBudgetLevel[] = [
  'compact',
  'balanced',
  'expanded',
];
const candidateReviewStrictnessLevels: readonly MemoryCandidateReviewStrictness[] = [
  'relaxed',
  'balanced',
  'strict',
];

function MemoryPanel({ currentMode }: { readonly currentMode: SettingsMode }): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({
    queryKey: memorySettingsQueryKey,
    queryFn: () => window.infinity.appSettings.get({ key: 'memorySettings' }),
  });
  const memorySettings = parseMemorySettings(settingsQuery.data?.value);
  const saveMutation = useMutation({
    mutationFn: (value: MemorySettings) =>
      window.infinity.appSettings.set({ key: 'memorySettings', value }),
    onSuccess: async (setting) => {
      queryClient.setQueryData(memorySettingsQueryKey, setting);
      await queryClient.invalidateQueries({ queryKey: memorySettingsQueryKey });
    },
  });
  const reindexMutation = useMutation({
    mutationFn: () => window.infinity.memory.reindex(),
  });
  const controlsDisabled = settingsQuery.isLoading || saveMutation.isPending;

  function saveMemorySettings(value: MemorySettings): void {
    saveMutation.mutate(value);
  }

  if (settingsQuery.isError) {
    return <QuietPanel text={t('routes.settings.memory.loadError')} tone="warning" />;
  }

  return (
    <div className={styles.panel}>
      <div className={styles.memorySettingsList}>
        <SettingsRow
          detail={t('routes.settings.memory.automaticExtractionDescription')}
          title={t('routes.settings.memory.automaticExtraction')}
          value={
            <input
              aria-label={t('routes.settings.memory.automaticExtraction')}
              checked={memorySettings.automaticExtractionEnabled}
              className={styles.checkboxControl}
              disabled={controlsDisabled}
              onChange={(event) =>
                saveMemorySettings({
                  ...memorySettings,
                  automaticExtractionEnabled: event.target.checked,
                })
              }
              type="checkbox"
            />
          }
        />
        <SettingsRow
          detail={t('routes.settings.memory.summaryRefreshDescription')}
          title={t('routes.settings.memory.summaryRefresh')}
          value={
            <input
              aria-label={t('routes.settings.memory.summaryRefresh')}
              checked={memorySettings.summaryRefreshEnabled}
              className={styles.checkboxControl}
              disabled={controlsDisabled}
              onChange={(event) =>
                saveMemorySettings({
                  ...memorySettings,
                  summaryRefreshEnabled: event.target.checked,
                })
              }
              type="checkbox"
            />
          }
        />
        <SettingsRow
          detail={t('routes.settings.memory.retrievalBudgetDescription')}
          minimumMode="advanced"
          mode={currentMode}
          title={t('routes.settings.memory.retrievalBudget')}
          value={
            <div className={styles.memoryRowValue}>
              <SegmentedControl
                ariaLabel={t('routes.settings.memory.retrievalBudget')}
                onSelect={(id) => {
                  if (isMemoryRetrievalBudgetLevel(id)) {
                    saveMemorySettings({ ...memorySettings, retrievalBudgetLevel: id });
                  }
                }}
                selectedId={memorySettings.retrievalBudgetLevel}
                segments={retrievalBudgetLevels.map((id) => ({
                  disabled: controlsDisabled,
                  id,
                  label: t(`routes.settings.memory.budget.${id}`),
                }))}
              />
            </div>
          }
        />
        <SettingsRow
          detail={t('routes.settings.memory.reviewStrictnessDescription')}
          minimumMode="advanced"
          mode={currentMode}
          title={t('routes.settings.memory.reviewStrictness')}
          value={
            <div className={styles.memoryRowValue}>
              <SegmentedControl
                ariaLabel={t('routes.settings.memory.reviewStrictness')}
                onSelect={(id) => {
                  if (isCandidateReviewStrictness(id)) {
                    saveMemorySettings({ ...memorySettings, candidateReviewStrictness: id });
                  }
                }}
                selectedId={memorySettings.candidateReviewStrictness}
                segments={candidateReviewStrictnessLevels.map((id) => ({
                  disabled: controlsDisabled,
                  id,
                  label: t(`routes.settings.memory.strictness.${id}`),
                }))}
              />
            </div>
          }
        />
        <SettingsRow
          detail={t('routes.settings.memory.reindexDescription')}
          minimumMode="expert"
          mode={currentMode}
          title={t('routes.settings.memory.reindexTitle')}
          value={
            <Button disabled={reindexMutation.isPending} onClick={() => reindexMutation.mutate()}>
              <RefreshCw size={15} aria-hidden="true" />
              {t('routes.settings.memory.reindex')}
            </Button>
          }
        />
      </div>
      <div className={styles.memoryStatus}>
        {saveMutation.isError ? (
          <StatusChip dotLabel={t('routes.settings.memory.saveError')} tone="warning">
            {t('routes.settings.memory.saveError')}
          </StatusChip>
        ) : saveMutation.isSuccess ? (
          <StatusChip dotLabel={t('routes.settings.memory.saved')} tone="success">
            {t('routes.settings.memory.saved')}
          </StatusChip>
        ) : null}
        {reindexMutation.isError ? (
          <StatusChip dotLabel={t('routes.settings.memory.reindexError')} tone="warning">
            {t('routes.settings.memory.reindexError')}
          </StatusChip>
        ) : reindexMutation.isSuccess ? (
          <StatusChip dotLabel={t('routes.settings.memory.reindexQueued')} tone="success">
            {t('routes.settings.memory.reindexQueued')}
          </StatusChip>
        ) : null}
      </div>
    </div>
  );
}

function isMemoryRetrievalBudgetLevel(value: string): value is MemoryRetrievalBudgetLevel {
  return retrievalBudgetLevels.includes(value as MemoryRetrievalBudgetLevel);
}

function isCandidateReviewStrictness(value: string): value is MemoryCandidateReviewStrictness {
  return candidateReviewStrictnessLevels.includes(value as MemoryCandidateReviewStrictness);
}

function SettingsRow({
  detail,
  minimumMode = 'basic',
  mode = 'basic',
  title,
  value,
}: {
  readonly detail?: ReactNode;
  readonly minimumMode?: SettingsMode;
  readonly mode?: SettingsMode;
  readonly title: ReactNode;
  readonly value: ReactNode;
}): JSX.Element | null {
  if (!isVisibleInSettingsMode(minimumMode, mode)) {
    return null;
  }

  return (
    <div className={styles.row}>
      <div>
        <strong>{title}</strong>
        {detail ? <span>{detail}</span> : null}
      </div>
      <div className={styles.rowValue}>{value}</div>
    </div>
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
    <div className={styles.panel}>
      <div className={styles.quietState}>
        <StatusChip dotLabel={text} tone={tone}>
          {text}
        </StatusChip>
      </div>
    </div>
  );
}

function formatProviderDetail(provider: Provider): string {
  const baseUrl = provider.baseUrl ?? 'mock';
  const location = inferProviderLocation(provider) === 'external' ? 'external' : 'local';

  return `${provider.kind} · ${location} · ${baseUrl}`;
}

function inferProviderLocation(provider: Provider): 'local' | 'external' {
  if (
    typeof provider.settings === 'object' &&
    provider.settings !== null &&
    !Array.isArray(provider.settings) &&
    'providerLocation' in provider.settings &&
    provider.settings.providerLocation === 'external'
  ) {
    return 'external';
  }

  if (
    !provider.baseUrl ||
    provider.baseUrl.includes('127.0.0.1') ||
    provider.baseUrl.includes('localhost')
  ) {
    return 'local';
  }

  return 'external';
}

function formatModelTokenLimit(model: ProviderModel): string {
  if (model.contextWindow === null) {
    return '8096 tokens';
  }

  return `${model.contextWindow} tokens`;
}

function formatModelTokenizerProfile(
  model: ProviderModel,
  t: ReturnType<typeof useTranslation>['t'],
): string {
  if (model.tokenizerProfile?.kind === 'hf') {
    return t('routes.settings.modelTokenizerHf', { id: model.tokenizerProfile.tokenizerId });
  }

  return t('routes.settings.modelTokenizerEstimated');
}

function toProviderMutationErrorMessage(error: unknown, fallback: string): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'userFacing' in error &&
    typeof error.userFacing === 'object' &&
    error.userFacing !== null &&
    'message' in error.userFacing &&
    typeof error.userFacing.message === 'string' &&
    error.userFacing.message.trim().length > 0
  ) {
    return error.userFacing.message;
  }

  return fallback;
}
