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
  TestTubeDiagonal,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { appThemeQueryKey } from '@app/theme';
import type { SettingsMode } from '@app/state';
import type { IpcResponse } from '@shared/ipc';
import { applyTheme, isThemeId, themeIds, themeLabels, type ThemeId } from '@shared/theme/theme';
import { Button, SegmentedControl, StatusChip, TextInput } from '@shared/ui';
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

export type SettingsPanelProps = {
  readonly activeTab: SettingsTabId;
  readonly currentMode: SettingsMode;
  readonly onModeSelect: (mode: string) => void;
};

type ModelSelectionDraft = {
  readonly providerId: string | null;
  readonly chatModelId: string | null;
  readonly embeddingModelId: string | null;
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
    return <MemoryPanel />;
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
    mutationFn: (themeId: ThemeId) => window.infinity.appSettings.set({ key: 'theme', value: themeId }),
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
  const providers = providersQuery.data ?? [];
  const providerIds = providers.map((provider) => provider.id);
  const modelCountsQuery = useQuery({
    enabled: providerIds.length > 0,
    queryKey: ['settings', 'providers', 'model-counts', providerIds],
    queryFn: async () => {
      const entries = await Promise.all(
        providerIds.map(async (providerId) => [
          providerId,
          (await window.infinity.providers.listModels({ providerId })).length,
        ] as const),
      );

      return Object.fromEntries(entries) as Record<string, number>;
    },
  });
  const invalidateProviderQueries = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['settings', 'providers'] }),
      queryClient.invalidateQueries({ queryKey: ['settings', 'models'] }),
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
      setMutationError(toProviderMutationErrorMessage(error, t('routes.settings.providerSaveError')));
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
      setMutationError(toProviderMutationErrorMessage(error, t('routes.settings.providerProbeError')));
    },
  });
  const syncMutation = useMutation({
    mutationFn: (providerId: string) => window.infinity.providers.syncModels({ providerId }),
    onSuccess: async () => {
      setMutationError(null);
      await invalidateProviderQueries();
    },
    onError: (error) => {
      setMutationError(toProviderMutationErrorMessage(error, t('routes.settings.providerSyncError')));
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
      setMutationError(toProviderMutationErrorMessage(error, t('routes.settings.providerToggleError')));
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
      <div className={styles.providerToolbar}>
        <Button onClick={openCreateForm} variant="primary">
          <Plus size={15} aria-hidden="true" />
          {t('routes.settings.providerAdd')}
        </Button>
      </div>
      {providers.length === 0 ? (
        <div className={styles.quietState}>
          <StatusChip dotLabel={t('routes.settings.providersEmpty')} tone="info">
            {t('routes.settings.providersEmpty')}
          </StatusChip>
        </div>
      ) : (
        <div className={styles.providerList}>
          {providers.map((provider) => {
            const modelCount = modelCountsQuery.data?.[provider.id] ?? 0;

            return (
              <ProviderRow
                key={provider.id}
                modelCount={modelCount}
                onEdit={() => openEditForm(provider)}
                onProbe={() => probeProvider(provider)}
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
  modelCount,
  onEdit,
  onProbe,
  onSetEnabled,
  onSync,
  provider,
  setEnabledPending,
  syncPending,
}: {
  readonly modelCount: number;
  readonly onEdit: () => void;
  readonly onProbe: () => void;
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
    <div className={styles.providerItem}>
      <div className={styles.providerMain}>
        <strong>{provider.name}</strong>
        <span>{formatProviderDetail(provider)}</span>
        <span>{modelCountLabel(modelCount)}</span>
      </div>
      <div className={styles.providerActions}>
        <StatusChip
          dotLabel={provider.enabled ? t('routes.settings.active') : t('common.disabled')}
          tone={provider.enabled ? 'success' : 'warning'}
        >
          {provider.enabled ? t('routes.settings.active') : t('common.disabled')}
        </StatusChip>
        {isOpenAiCompatible ? (
          <Button aria-label={`${t('routes.settings.providerProbe')} ${provider.name}`} onClick={onProbe}>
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
          <Button aria-label={`${t('routes.settings.providerEdit')} ${provider.name}`} onClick={onEdit}>
            <Pencil size={15} aria-hidden="true" />
            {t('routes.settings.providerEdit')}
          </Button>
        ) : null}
        <Button
          aria-label={`${
            provider.enabled ? t('routes.settings.providerDisable') : t('routes.settings.providerEnable')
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
      </div>
    </div>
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
      <div className={styles.providerFormActions}>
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
      </div>
    </form>
  );
}

function Field({
  children,
  error,
  label,
}: {
  readonly children: ReactNode;
  readonly error: string | undefined;
  readonly label: string;
}): JSX.Element {
  return (
    <label className={styles.field}>
      <span className={styles.fieldLabel}>{label}</span>
      {children}
      {error ? <strong className={styles.fieldError}>{error}</strong> : null}
    </label>
  );
}

function ModelsPanel(): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [selectionDraft, setSelectionDraft] = useState<ModelSelectionDraft | null>(null);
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
  const enabledProviderIds = enabledProviders.map((provider) => provider.id);
  const modelsByProviderQuery = useQuery({
    enabled: enabledProviderIds.length > 0,
    queryKey: ['settings', 'models', 'enabled-provider-models', enabledProviderIds],
    queryFn: async () =>
      Object.fromEntries(
        await Promise.all(
          enabledProviders.map(async (provider) => [
            provider.id,
            await window.infinity.providers.listModels({ providerId: provider.id }),
          ] as const),
        ),
      ) as Record<string, ProviderModel[]>,
  });
  const saveMutation = useMutation({
    mutationFn: (input: {
      readonly providerId: string | null;
      readonly chatModelId: string | null;
      readonly embeddingModelId: string | null;
    }) => window.infinity.models.setDefaultSelection(input),
    onSuccess: async () => {
      setMutationError(null);
      await queryClient.invalidateQueries({ queryKey: ['settings', 'models', 'default-selection'] });
    },
    onError: (error) => {
      setMutationError(toProviderMutationErrorMessage(error, t('routes.settings.modelsSaveError')));
    },
  });
  const modelsByProvider = modelsByProviderQuery.data ?? {};
  const resolvedSelection = resolveModelSelection({
    defaultSelection: defaultSelectionQuery.data ?? null,
    draft: selectionDraft,
    enabledProviders,
    modelsByProvider,
  });
  const selectedProviderId = resolvedSelection.providerId;
  const selectedChatModelId = resolvedSelection.chatModelId;
  const selectedEmbeddingModelId = resolvedSelection.embeddingModelId;
  const selectedProvider = enabledProviders.find((provider) => provider.id === selectedProviderId) ?? null;
  const selectedModels = selectedProviderId ? (modelsByProvider[selectedProviderId] ?? []) : [];
  const chatModels = selectedModels.filter((model) => model.modelType === 'chat');
  const embeddingModels = selectedModels.filter(isEmbeddingCapableModel);
  const reconciledChatModelId =
    reconcileChatModelId(selectedChatModelId, chatModels) ?? chatModels[0]?.id ?? null;
  const reconciledEmbeddingModelId = reconcileEmbeddingModelId(
    selectedEmbeddingModelId,
    embeddingModels,
  );
  const hasAnyChatModel = enabledProviders.some((provider) =>
    (modelsByProvider[provider.id] ?? []).some((model) => model.modelType === 'chat'),
  );

  if (providersQuery.isLoading || defaultSelectionQuery.isLoading || modelsByProviderQuery.isLoading) {
    return <QuietPanel text={t('routes.settings.modelsLoading')} />;
  }

  if (providersQuery.isError || defaultSelectionQuery.isError || modelsByProviderQuery.isError) {
    return <QuietPanel text={t('routes.settings.modelsLoadError')} tone="warning" />;
  }

  if (enabledProviders.length === 0) {
    return <QuietPanel text={t('routes.settings.modelsNoEnabledProviders')} />;
  }

  if (!hasAnyChatModel) {
    return <QuietPanel text={t('routes.settings.modelsNoChatModels')} />;
  }

  return (
    <div className={styles.panel}>
      <div className={styles.providerForm}>
        <div className={styles.formGrid}>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>{t('routes.settings.modelsDefaultProvider')}</span>
            <select
              aria-label={t('routes.settings.modelsDefaultProvider')}
              className={styles.select}
              onChange={(event) => {
                const providerId = event.target.value || null;
                const providerModels = providerId ? (modelsByProvider[providerId] ?? []) : [];
                const nextChatModel =
                  providerModels.find((model) => model.modelType === 'chat') ?? null;

                setMutationError(null);
                setSelectionDraft({
                  chatModelId: nextChatModel?.id ?? null,
                  embeddingModelId: null,
                  providerId,
                });
              }}
              value={selectedProviderId ?? ''}
            >
              {enabledProviders.map((provider) => (
                <option key={provider.id} value={provider.id}>
                  {provider.name}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>{t('routes.settings.modelsDefaultChat')}</span>
            <select
              aria-label={t('routes.settings.modelsDefaultChat')}
              className={styles.select}
              onChange={(event) => {
                setMutationError(null);
                setSelectionDraft({
                  chatModelId: event.target.value || null,
                  embeddingModelId: selectedEmbeddingModelId,
                  providerId: selectedProviderId,
                });
              }}
              value={selectedChatModelId ?? ''}
            >
              {chatModels.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>{t('routes.settings.modelsDefaultEmbedding')}</span>
            <select
              aria-label={t('routes.settings.modelsDefaultEmbedding')}
              className={styles.select}
              onChange={(event) => {
                setMutationError(null);
                setSelectionDraft({
                  chatModelId: selectedChatModelId,
                  embeddingModelId: event.target.value || null,
                  providerId: selectedProviderId,
                });
              }}
              value={selectedEmbeddingModelId ?? ''}
            >
              <option value="">{t('routes.settings.modelsEmbeddingNone')}</option>
              {embeddingModels.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name}
                </option>
              ))}
            </select>
          </label>
          <div className={styles.field}>
            <span className={styles.fieldLabel}>{t('routes.settings.modelsSelectedProvider')}</span>
            <StatusChip dotLabel={selectedProvider?.name ?? t('routes.settings.modelsEmpty')}>
              {selectedProvider?.name ?? t('routes.settings.modelsEmpty')}
            </StatusChip>
          </div>
        </div>
        <div className={styles.providerFormActions}>
          {mutationError ? (
            <StatusChip dotLabel={mutationError} tone="warning">
              {mutationError}
            </StatusChip>
          ) : null}
          {saveMutation.isSuccess ? (
            <StatusChip dotLabel={t('routes.settings.modelsSaved')} tone="success">
              {t('routes.settings.modelsSaved')}
            </StatusChip>
          ) : null}
          <Button
            disabled={!selectedProviderId || !reconciledChatModelId || saveMutation.isPending}
            onClick={() => {
              setSelectionDraft({
                chatModelId: reconciledChatModelId,
                embeddingModelId: reconciledEmbeddingModelId,
                providerId: selectedProviderId,
              });
              saveMutation.mutate({
                providerId: selectedProviderId,
                chatModelId: reconciledChatModelId,
                embeddingModelId: reconciledEmbeddingModelId,
              });
            }}
            variant="primary"
          >
            <Save size={15} aria-hidden="true" />
            {t('routes.settings.modelsSave')}
          </Button>
        </div>
      </div>
    </div>
  );
}

function MemoryPanel(): JSX.Element {
  const { t } = useTranslation();

  return <QuietPanel text={t('routes.settings.memoryPlaceholder')} />;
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

  if (!provider.baseUrl || provider.baseUrl.includes('127.0.0.1') || provider.baseUrl.includes('localhost')) {
    return 'local';
  }

  return 'external';
}

function reconcileChatModelId(
  selectedModelId: string | null,
  models: readonly ProviderModel[],
): string | null {
  if (selectedModelId && models.some((model) => model.id === selectedModelId)) {
    return selectedModelId;
  }

  return null;
}

function resolveModelSelection({
  defaultSelection,
  draft,
  enabledProviders,
  modelsByProvider,
}: {
  readonly defaultSelection: IpcResponse<'models:getDefaultSelection'> | null;
  readonly draft: ModelSelectionDraft | null;
  readonly enabledProviders: readonly Provider[];
  readonly modelsByProvider: Record<string, ProviderModel[]>;
}): ModelSelectionDraft {
  const requestedSelection = draft ??
    defaultSelection ?? {
      chatModelId: null,
      embeddingModelId: null,
      providerId: null,
    };
  const requestedProvider =
    requestedSelection.providerId === null
      ? null
      : (enabledProviders.find((provider) => provider.id === requestedSelection.providerId) ?? null);
  const fallbackProvider =
    enabledProviders.find((provider) =>
      (modelsByProvider[provider.id] ?? []).some((model) => model.modelType === 'chat'),
    ) ?? null;
  const selectedProvider = requestedProvider ?? fallbackProvider;
  const providerModels = selectedProvider ? (modelsByProvider[selectedProvider.id] ?? []) : [];
  const chatModels = providerModels.filter((model) => model.modelType === 'chat');
  const embeddingModels = providerModels.filter(isEmbeddingCapableModel);

  return {
    chatModelId:
      reconcileChatModelId(requestedSelection.chatModelId, chatModels) ?? chatModels[0]?.id ?? null,
    embeddingModelId: reconcileEmbeddingModelId(
      requestedSelection.embeddingModelId,
      embeddingModels,
    ),
    providerId: selectedProvider?.id ?? null,
  };
}

function isEmbeddingCapableModel(model: ProviderModel): boolean {
  const compatibilityModel = model as ProviderModel & { readonly supports_embeddings?: boolean };

  return (
    model.modelType === 'embedding' ||
    model.supportsEmbeddings === true ||
    compatibilityModel.supports_embeddings === true
  );
}

function reconcileEmbeddingModelId(
  selectedModelId: string | null,
  models: readonly ProviderModel[],
): string | null {
  if (selectedModelId && models.some((model) => model.id === selectedModelId)) {
    return selectedModelId;
  }

  return null;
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
