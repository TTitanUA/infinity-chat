/* eslint-disable react-refresh/only-export-components -- Settings tab metadata is colocated with panel rendering. */
import type { JSX, ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Brain,
  BriefcaseBusiness,
  Database,
  Globe2,
  Palette,
  Plug,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { appThemeQueryKey } from '@app/theme';
import type { SettingsMode, UiOverlay } from '@app/state';
import type { IpcResponse } from '@shared/ipc';
import { applyTheme, isThemeId, themeIds, themeLabels, type ThemeId } from '@shared/theme/theme';
import { Button, StatusChip } from '@shared/ui';
import { isVisibleInSettingsMode } from './settings-visibility';
import styles from './SettingsScreen.module.css';

type Provider = IpcResponse<'providers:list'>[number];
type ProviderModel = IpcResponse<'providers:listModels'>[number];

export type SettingsTabId = 'general' | 'providers' | 'models' | 'memory' | 'interface' | 'expert';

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
  { icon: Palette, id: 'interface', translationKey: 'routes.settings.tabs.interface' },
  { icon: Activity, id: 'expert', translationKey: 'routes.settings.tabs.expert' },
];

export type SettingsPanelProps = {
  readonly activeTab: SettingsTabId;
  readonly currentMode: SettingsMode;
  readonly onOpenOverlay: (overlay: UiOverlay) => void;
};

export function SettingsPanel({
  activeTab,
  currentMode,
  onOpenOverlay,
}: SettingsPanelProps): JSX.Element {
  if (activeTab === 'providers') {
    return <ProvidersPanel currentMode={currentMode} />;
  }

  if (activeTab === 'models') {
    return <ModelsPanel currentMode={currentMode} />;
  }

  if (activeTab === 'memory') {
    return <MemoryPanel currentMode={currentMode} onOpenOverlay={onOpenOverlay} />;
  }

  if (activeTab === 'interface') {
    return <InterfacePanel currentMode={currentMode} />;
  }

  if (activeTab === 'expert') {
    return <ExpertPanel currentMode={currentMode} onOpenOverlay={onOpenOverlay} />;
  }

  return <GeneralPanel currentMode={currentMode} />;
}

function GeneralPanel({ currentMode }: { readonly currentMode: SettingsMode }): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className={styles.panel}>
      <SettingsRow
        detail={t('routes.settings.languageValue')}
        title={t('routes.settings.language')}
        value={<Globe2 size={18} aria-hidden="true" />}
      />
      <SettingsRow
        detail={t('routes.settings.themeValue')}
        title={t('routes.settings.theme')}
        value={<Palette size={18} aria-hidden="true" />}
      />
      <SettingsRow
        detail={t('routes.settings.startupHealthDescription')}
        minimumMode="advanced"
        mode={currentMode}
        title={t('routes.settings.startupHealth')}
        value={<StatusChip dotLabel={t('routes.settings.active')}>{t('routes.settings.active')}</StatusChip>}
      />
      <SettingsRow
        detail={t('routes.settings.localDataDescription')}
        title={t('routes.settings.localData')}
        value={<StatusChip dotLabel={t('routes.settings.active')}>{t('routes.settings.active')}</StatusChip>}
      />
    </div>
  );
}

function ProvidersPanel({ currentMode }: { readonly currentMode: SettingsMode }): JSX.Element {
  const { t } = useTranslation();
  const providersQuery = useQuery({
    queryKey: ['settings', 'providers'],
    queryFn: () => window.infinity.providers.list(),
  });

  if (providersQuery.isLoading) {
    return <QuietPanel text={t('routes.settings.providersLoading')} />;
  }

  if (providersQuery.isError) {
    return <QuietPanel text={t('routes.settings.providersLoadError')} tone="warning" />;
  }

  const providers = providersQuery.data ?? [];

  if (providers.length === 0) {
    return <QuietPanel text={t('routes.settings.providersEmpty')} />;
  }

  return (
    <div className={styles.panel}>
      {providers.map((provider) => (
        <SettingsRow
          detail={formatProviderDetail(provider)}
          key={provider.id}
          title={provider.name}
          value={
            <StatusChip
              dotLabel={provider.enabled ? t('routes.settings.active') : t('common.disabled')}
              tone={provider.enabled ? 'success' : 'warning'}
            >
              {provider.enabled ? t('routes.settings.active') : t('common.disabled')}
            </StatusChip>
          }
        />
      ))}
      <SettingsRow
        detail={t('routes.settings.providerFormDescription')}
        minimumMode="advanced"
        mode={currentMode}
        title={t('routes.settings.providerOpenAiCompatible')}
        value={<StatusChip dotLabel={t('common.advanced')} tone="info">{t('common.advanced')}</StatusChip>}
      />
    </div>
  );
}

function ModelsPanel({ currentMode }: { readonly currentMode: SettingsMode }): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const providersQuery = useQuery({
    queryKey: ['settings', 'providers', 'models-panel'],
    queryFn: () => window.infinity.providers.list(),
  });
  const providers = providersQuery.data ?? [];
  const providerIds = providers.map((provider) => provider.id);
  const modelsQuery = useQuery({
    enabled: providerIds.length > 0,
    queryKey: ['settings', 'models', providerIds],
    queryFn: async () =>
      Promise.all(
        providers.map(async (provider) => ({
          models: await window.infinity.providers.listModels({ providerId: provider.id }),
          provider,
        })),
      ),
  });
  const syncMutation = useMutation({
    mutationFn: (providerId: string) => window.infinity.providers.syncModels({ providerId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['settings', 'models'] });
    },
  });

  if (providersQuery.isLoading || modelsQuery.isLoading) {
    return <QuietPanel text={t('routes.settings.modelsLoading')} />;
  }

  if (providersQuery.isError || modelsQuery.isError) {
    return <QuietPanel text={t('routes.settings.modelsLoadError')} tone="warning" />;
  }

  const groups = modelsQuery.data ?? [];
  const totalModels = groups.reduce((count, group) => count + group.models.length, 0);

  if (providers.length === 0 || totalModels === 0) {
    return <QuietPanel text={t('routes.settings.modelsEmpty')} />;
  }

  return (
    <div className={styles.panel}>
      {groups.map((group) => (
        <SettingsRow
          detail={formatModelSummary(group.models)}
          key={group.provider.id}
          title={group.provider.name}
          value={
            <Button
              disabled={!isVisibleInSettingsMode('advanced', currentMode) || syncMutation.isPending}
              onClick={() => syncMutation.mutate(group.provider.id)}
            >
              <RefreshCw size={15} aria-hidden="true" />
              {t('routes.settings.providerSyncModels')}
            </Button>
          }
        />
      ))}
    </div>
  );
}

function MemoryPanel({
  currentMode,
  onOpenOverlay,
}: {
  readonly currentMode: SettingsMode;
  readonly onOpenOverlay: (overlay: UiOverlay) => void;
}): JSX.Element {
  const { t } = useTranslation();
  const healthQuery = useQuery({
    queryKey: ['settings', 'health', 'memory'],
    queryFn: () => window.infinity.health.get(),
  });
  const embeddings = healthQuery.data?.embeddings;

  return (
    <div className={styles.panel}>
      <SettingsRow
        detail={t('routes.settings.memoryReviewDescription')}
        title={t('routes.settings.memoryReviewPolicy')}
        value={<StatusChip dotLabel={t('routes.settings.active')}>{t('routes.settings.active')}</StatusChip>}
      />
      <SettingsRow
        detail={
          embeddings
            ? t('routes.settings.embeddingsCount', { count: embeddings.count })
            : t('routes.settings.modelsLoading')
        }
        minimumMode="advanced"
        mode={currentMode}
        title={t('routes.settings.embeddingsStatus')}
        value={
          <StatusChip
            dotLabel={
              embeddings?.configured
                ? t('routes.settings.active')
                : t('routes.settings.embeddingsMissing')
            }
            tone={embeddings?.configured ? 'success' : 'warning'}
          >
            {embeddings?.configured ? t('routes.settings.active') : t('routes.settings.embeddingsMissing')}
          </StatusChip>
        }
      />
      <SettingsRow
        detail={t('routes.settings.openMemoryDescription')}
        title={t('routes.settings.openMemory')}
        value={
          <Button disabled onClick={() => onOpenOverlay('memory')}>
            {t('routes.settings.openMemory')}
          </Button>
        }
      />
    </div>
  );
}

function InterfacePanel({ currentMode }: { readonly currentMode: SettingsMode }): JSX.Element {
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
    <div className={styles.panel}>
      <SettingsRow
        detail={t('routes.settings.languageValue')}
        title={t('routes.settings.language')}
        value={<Globe2 size={18} aria-hidden="true" />}
      />
      <SettingsRow
        detail={themeLabels[selectedTheme]}
        title={t('routes.settings.theme')}
        value={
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
        }
      />
    </div>
  );
}

function ExpertPanel({
  currentMode,
  onOpenOverlay,
}: {
  readonly currentMode: SettingsMode;
  readonly onOpenOverlay: (overlay: UiOverlay) => void;
}): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className={styles.panel}>
      <SettingsRow
        detail={t('routes.settings.openJournalDescription')}
        minimumMode="expert"
        mode={currentMode}
        title={t('routes.settings.openJournal')}
        value={<Button onClick={() => onOpenOverlay('journal')}>{t('common.open')}</Button>}
      />
      <SettingsRow
        detail={t('routes.settings.openJobsDescription')}
        minimumMode="expert"
        mode={currentMode}
        title={t('routes.settings.openJobs')}
        value={
          <Button onClick={() => onOpenOverlay('backgroundJobs')}>
            <BriefcaseBusiness size={15} aria-hidden="true" />
            {t('common.open')}
          </Button>
        }
      />
    </div>
  );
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

function formatModelSummary(models: readonly ProviderModel[]): string {
  const byType = models.reduce<Record<ProviderModel['modelType'], number>>(
    (counts, model) => ({
      ...counts,
      [model.modelType]: counts[model.modelType] + 1,
    }),
    { chat: 0, embedding: 0, vision: 0 },
  );

  return `chat ${byType.chat} · embedding ${byType.embedding} · vision ${byType.vision}`;
}
