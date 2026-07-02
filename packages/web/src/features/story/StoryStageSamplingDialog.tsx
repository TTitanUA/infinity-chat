import { useEffect, useMemo, useState, type ChangeEvent, type JSX } from 'react';
import {
  ASSISTANT_MODEL_SAMPLING_PRESETS,
  parseAssistantModelExtraSettings,
  type AssistantReasoningEffort,
  type AssistantSamplingPresetId,
} from '@shared/assistant-model-settings';
import type { IpcResponse, JsonValue } from '@shared/ipc';
import {
  mergeStoryRetrievalTopKIntoSettings,
  parseStoryNpcSamplingChatKey,
  parseStoryRetrievalTopK,
  STORY_EXTRACTION_SAMPLING_CHAT_KEY,
  STORY_NARRATOR_SAMPLING_CHAT_KEY,
  STORY_PLANNER_SAMPLING_CHAT_KEY,
  STORY_RETRIEVAL_TOP_K_DEFAULT,
  STORY_RETRIEVAL_TOP_K_MAX,
  STORY_RETRIEVAL_TOP_K_MIN,
  storyNpcSamplingChatKey,
} from '@shared/story-stage-sampling';
import {
  Button,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
} from '@shared/ui';
import { NumberSliderControl } from './StoryAssistantModelSettingsDialog';
import {
  createStoryAssistantExtraSettingsPatch,
  createStoryAssistantModelSelectionPatch,
  createStoryAssistantPresetPatch,
  createStoryAssistantProviderSelectionPatch,
  createStoryAssistantTemperaturePatch,
  createStoryAssistantTopPPatch,
} from './story-assistant-model-settings';
import { loadChatModels } from './story-draft-assistant-runtime';
import draftStyles from './StoryDraftAssistantDrawer.module.css';
import styles from './StoryStageSamplingDialog.module.css';

type ProjectAiChatSettings = IpcResponse<'projectAiChats:getSettings'>;
type Provider = IpcResponse<'providers:list'>[number];
type ProviderModel = IpcResponse<'models:getProviderSelections'>['selectedModels'][number];
type SettingsPatch = {
  readonly temperature?: number;
  readonly topP?: number;
  readonly settings?: JsonValue;
  readonly providerId?: string | null;
  readonly chatModelId?: string | null;
};
type LoadStatus = 'loading' | 'loaded' | 'error';

type StoryStageSamplingNpc = {
  readonly entityId: string;
  readonly label: string;
};

type StoryStageSamplingDialogProps = {
  readonly projectId: string;
  readonly npcs: readonly StoryStageSamplingNpc[];
  readonly onClose: () => void;
};

type StageDescriptor = {
  readonly chatKey: string;
  readonly label: string;
  readonly hint: string;
};

const TITLE_ID = 'story-stage-sampling-title';

function syntheticStageSettings(projectId: string, chatKey: string): ProjectAiChatSettings {
  return {
    id: '',
    projectId,
    chatKey,
    providerId: null,
    chatModelId: null,
    temperature: 0.7,
    topP: 1,
    settings: {},
    createdAt: '',
    updatedAt: '',
  };
}

export function StoryStageSamplingDialog({
  projectId,
  npcs,
  onClose,
}: StoryStageSamplingDialogProps): JSX.Element {
  const stages = useMemo<readonly StageDescriptor[]>(
    () => [
      {
        chatKey: STORY_NARRATOR_SAMPLING_CHAT_KEY,
        label: 'Рассказчик',
        hint: 'Писатель прозы сцены',
      },
      {
        chatKey: STORY_PLANNER_SAMPLING_CHAT_KEY,
        label: 'Планировщик',
        hint: 'Выбор реагирующих и битов сцены',
      },
      {
        chatKey: STORY_EXTRACTION_SAMPLING_CHAT_KEY,
        label: 'Экстракция',
        hint: 'Извлечение состояния сцены и психики после хода',
      },
      ...npcs.map((npc) => ({
        chatKey: storyNpcSamplingChatKey(npc.entityId),
        label: npc.label,
        hint: 'НПС сцены',
      })),
    ],
    [npcs],
  );

  const [rowByKey, setRowByKey] = useState<ReadonlyMap<string, ProjectAiChatSettings>>(new Map());
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [selectedKey, setSelectedKey] = useState<string>(STORY_NARRATOR_SAMPLING_CHAT_KEY);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [providers, setProviders] = useState<readonly Provider[]>([]);
  const [models, setModels] = useState<readonly ProviderModel[]>([]);

  useEffect(() => {
    let cancelled = false;

    // Начальный статус — 'loading' (useState); диалог монтируется заново на каждое открытие, поэтому
    // синхронный сброс здесь не нужен (и запрещён react-hooks/set-state-in-effect).
    Promise.all([
      window.infinity.projectAiChats.listSettings({ projectId }),
      window.infinity.providers.list(),
    ])
      .then(([rows, loadedProviders]) => {
        if (cancelled) {
          return;
        }

        setRowByKey(new Map(rows.map((row) => [row.chatKey, row])));
        setProviders(loadedProviders);
        setLoadStatus('loaded');
      })
      .catch(() => {
        if (!cancelled) {
          setLoadStatus('error');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const hasRow = rowByKey.has(selectedKey);
  const effectiveSettings =
    rowByKey.get(selectedKey) ?? syntheticStageSettings(projectId, selectedKey);
  const extraSettings = parseAssistantModelExtraSettings(effectiveSettings.settings);
  const activePresetId = resolveActivePreset(effectiveSettings);
  const disabled = loadStatus !== 'loaded' || isSaving;

  // Модели селектора зависят от провайдера ВЫБРАННОЙ стадии (Ф1 model roles) — перезагружаем при
  // смене стадии/провайдера, а не только один раз при монтировании (как у остальных полей формы).
  // providerId === null резолвится через тот же Promise-путь (не синхронный setState в теле эффекта —
  // react-hooks/set-state-in-effect запрещает его даже на раннем return).
  useEffect(() => {
    let cancelled = false;
    const providerId = effectiveSettings.providerId;

    (providerId === null ? Promise.resolve([]) : loadChatModels(providerId))
      .then((loadedModels) => {
        if (!cancelled) {
          setModels(loadedModels);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError('Не удалось загрузить модели провайдера.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [effectiveSettings.providerId]);

  async function applyPatch(patch: SettingsPatch | null): Promise<void> {
    if (patch === null) {
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      const saved = await window.infinity.projectAiChats.updateSettings({
        projectId,
        chatKey: selectedKey,
        providerId: patch.providerId !== undefined ? patch.providerId : effectiveSettings.providerId,
        chatModelId:
          patch.chatModelId !== undefined ? patch.chatModelId : effectiveSettings.chatModelId,
        temperature: patch.temperature ?? effectiveSettings.temperature,
        topP: patch.topP ?? effectiveSettings.topP,
        settings: patch.settings ?? effectiveSettings.settings,
      });

      setRowByKey((prev) => new Map(prev).set(selectedKey, saved));
    } catch {
      setError('Не удалось сохранить настройки генерации.');
    } finally {
      setIsSaving(false);
    }
  }

  async function handleProviderChange(event: ChangeEvent<HTMLSelectElement>): Promise<void> {
    const providerId = event.currentTarget.value.length === 0 ? null : event.currentTarget.value;

    if (providerId === null) {
      const selection = createStoryAssistantProviderSelectionPatch(null, [], effectiveSettings);

      setModels(selection.models);
      await applyPatch(selection.patch);
      return;
    }

    try {
      const providerModels = await loadChatModels(providerId);
      const selection = createStoryAssistantProviderSelectionPatch(
        providerId,
        providerModels,
        effectiveSettings,
      );

      setModels(selection.models);
      await applyPatch(selection.patch);
    } catch {
      setError('Не удалось загрузить модели провайдера.');
    }
  }

  function handleModelChange(event: ChangeEvent<HTMLSelectElement>): void {
    void applyPatch(createStoryAssistantModelSelectionPatch(event.currentTarget.value));
  }

  async function resetStage(): Promise<void> {
    setIsSaving(true);
    setError(null);

    try {
      await window.infinity.projectAiChats.deleteSettings({ projectId, chatKey: selectedKey });
      setRowByKey((prev) => {
        const next = new Map(prev);
        next.delete(selectedKey);
        return next;
      });
    } catch {
      setError('Не удалось сбросить настройки генерации.');
    } finally {
      setIsSaving(false);
    }
  }

  const selectedStage = stages.find((stage) => stage.chatKey === selectedKey) ?? stages[0];
  // Глубина контекста (retrieval Top-K, № 9 п.2) — только у НПС: рассказчик не делает per-NPC ретрив.
  const isNpcStage = parseStoryNpcSamplingChatKey(selectedKey) !== null;

  return (
    <ModalBackdrop className={draftStyles.settingsBackdrop}>
      <ModalDialog className={styles.dialog} labelledBy={TITLE_ID}>
        <ModalHeader
          closeLabel="Закрыть настройки генерации НПС и рассказчика"
          onClose={onClose}
          title="Настройки генерации НПС и рассказчика"
          titleId={TITLE_ID}
        />
        <ModalBody className={styles.body}>
          {loadStatus === 'error' ? (
            <p className={styles.stateNote}>Не удалось загрузить настройки.</p>
          ) : (
            <div className={styles.layout}>
              <nav aria-label="Стадии генерации" className={styles.stageList}>
                {stages.map((stage) => {
                  const overridden = rowByKey.has(stage.chatKey);

                  return (
                    <button
                      aria-pressed={stage.chatKey === selectedKey}
                      className={styles.stageButton}
                      data-active={stage.chatKey === selectedKey ? 'true' : 'false'}
                      key={stage.chatKey}
                      onClick={() => setSelectedKey(stage.chatKey)}
                      type="button"
                    >
                      <span className={styles.stageLabel}>{stage.label}</span>
                      <span className={styles.stageMeta} data-overridden={overridden ? 'true' : 'false'}>
                        {overridden ? 'свои настройки' : 'модель проекта'}
                      </span>
                    </button>
                  );
                })}
              </nav>

              <section className={styles.detail} aria-label={`Настройки: ${selectedStage?.label ?? ''}`}>
                <div className={styles.detailHeader}>
                  <div>
                    <h3 className={styles.detailTitle}>{selectedStage?.label}</h3>
                    <span className={styles.detailHint}>
                      {hasRow
                        ? 'Свой сэмплинг поверх модели проекта'
                        : 'Наследует модель и сэмплинг проекта'}
                    </span>
                  </div>
                  {hasRow ? (
                    <Button disabled={disabled} onClick={() => void resetStage()} type="button" variant="ghost">
                      Сбросить
                    </Button>
                  ) : null}
                </div>

                {error !== null ? <p className={styles.errorNote}>{error}</p> : null}

                <section className={draftStyles.settingsSection} aria-label="Модель стадии">
                  <div className={draftStyles.sectionHeader}>
                    <h3>Модель</h3>
                  </div>
                  <div className={draftStyles.settingsGrid}>
                    <label className={draftStyles.field}>
                      <span>Провайдер</span>
                      <select
                        aria-label="Провайдер"
                        disabled={disabled}
                        onChange={(event) => void handleProviderChange(event)}
                        value={effectiveSettings.providerId ?? ''}
                      >
                        <option value="">Наследует модель проекта</option>
                        {providers.map((provider) => (
                          <option disabled={!provider.enabled} key={provider.id} value={provider.id}>
                            {provider.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className={draftStyles.field}>
                      <span>Модель</span>
                      <select
                        aria-label="Модель"
                        disabled={disabled || effectiveSettings.providerId === null}
                        onChange={handleModelChange}
                        value={effectiveSettings.chatModelId ?? ''}
                      >
                        <option value="">Не выбрана</option>
                        {models.map((chatModel) => (
                          <option key={chatModel.id} value={chatModel.id}>
                            {chatModel.displayName}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </section>

                <section className={draftStyles.settingsSection} aria-label="Быстрые пресеты генерации">
                  <div className={draftStyles.sectionHeader}>
                    <h3>Пресет</h3>
                    {activePresetId === null ? <span>Ручная настройка</span> : null}
                  </div>
                  <div className={draftStyles.presetGrid}>
                    {ASSISTANT_MODEL_SAMPLING_PRESETS.map((preset) => (
                      <button
                        aria-label={preset.label}
                        aria-pressed={activePresetId === preset.id}
                        className={draftStyles.presetCard}
                        data-active={activePresetId === preset.id ? 'true' : 'false'}
                        disabled={disabled}
                        key={preset.id}
                        onClick={() =>
                          void applyPatch(
                            createStoryAssistantPresetPatch(effectiveSettings.settings, preset.id),
                          )
                        }
                        type="button"
                      >
                        <strong>{preset.label}</strong>
                        <span>{preset.description}</span>
                      </button>
                    ))}
                  </div>
                </section>

                <section className={draftStyles.settingsSection} aria-label="Основные параметры генерации">
                  <div className={draftStyles.settingsGrid}>
                    <NumberSliderControl
                      disabled={disabled}
                      label="Температура"
                      max={2}
                      min={0}
                      onChange={(value) =>
                        void applyPatch(createStoryAssistantTemperaturePatch(effectiveSettings, value))
                      }
                      step={0.05}
                      value={effectiveSettings.temperature}
                    />
                    <NumberSliderControl
                      disabled={disabled}
                      label="Top P"
                      max={1}
                      min={0.01}
                      onChange={(value) =>
                        void applyPatch(createStoryAssistantTopPPatch(effectiveSettings, value))
                      }
                      step={0.01}
                      value={effectiveSettings.topP}
                    />
                    <NumberSliderControl
                      disabled={disabled}
                      label="Max tokens"
                      max={32768}
                      min={256}
                      onChange={(value) =>
                        void applyPatch(
                          createStoryAssistantExtraSettingsPatch(effectiveSettings, {
                            maxTokens: Math.round(clamp(value, 1, 32768)),
                          }),
                        )
                      }
                      step={256}
                      value={extraSettings.maxTokens ?? 4096}
                    />
                    <NumberSliderControl
                      disabled={disabled}
                      label="Repeat penalty"
                      max={2}
                      min={0.8}
                      onChange={(value) =>
                        void applyPatch(
                          createStoryAssistantExtraSettingsPatch(effectiveSettings, {
                            repeatPenalty: value,
                          }),
                        )
                      }
                      step={0.01}
                      value={extraSettings.repeatPenalty ?? 1.1}
                    />
                  </div>
                </section>

                {isNpcStage ? (
                  <section className={draftStyles.settingsSection} aria-label="Контекст НПС">
                    <div className={draftStyles.sectionHeader}>
                      <h3>Контекст</h3>
                    </div>
                    <div className={draftStyles.settingsGrid}>
                      <NumberSliderControl
                        disabled={disabled}
                        label="Глубина контекста (Top-K)"
                        max={STORY_RETRIEVAL_TOP_K_MAX}
                        min={STORY_RETRIEVAL_TOP_K_MIN}
                        onChange={(value) =>
                          void applyPatch({
                            settings: mergeStoryRetrievalTopKIntoSettings(
                              effectiveSettings.settings,
                              value,
                            ),
                          })
                        }
                        step={1}
                        value={
                          parseStoryRetrievalTopK(effectiveSettings.settings) ??
                          STORY_RETRIEVAL_TOP_K_DEFAULT
                        }
                      />
                    </div>
                  </section>
                ) : null}

                <section className={draftStyles.settingsSection} aria-label="Дополнительные параметры">
                  <div className={draftStyles.settingsGrid}>
                    <NumberSliderControl
                      disabled={disabled}
                      label="Top K"
                      max={500}
                      min={1}
                      onChange={(value) =>
                        void applyPatch(
                          createStoryAssistantExtraSettingsPatch(effectiveSettings, {
                            topK: Math.round(value),
                          }),
                        )
                      }
                      step={1}
                      value={extraSettings.topK ?? 60}
                    />
                    <NumberSliderControl
                      disabled={disabled}
                      label="Presence penalty"
                      max={2}
                      min={-2}
                      onChange={(value) =>
                        void applyPatch(
                          createStoryAssistantExtraSettingsPatch(effectiveSettings, {
                            presencePenalty: value,
                          }),
                        )
                      }
                      step={0.05}
                      value={extraSettings.presencePenalty ?? 0.1}
                    />
                    <NumberSliderControl
                      disabled={disabled}
                      label="Frequency penalty"
                      max={2}
                      min={-2}
                      onChange={(value) =>
                        void applyPatch(
                          createStoryAssistantExtraSettingsPatch(effectiveSettings, {
                            frequencyPenalty: value,
                          }),
                        )
                      }
                      step={0.05}
                      value={extraSettings.frequencyPenalty ?? 0.1}
                    />
                    <label className={draftStyles.field}>
                      <span>Reasoning effort</span>
                      <select
                        aria-label="Reasoning effort"
                        disabled={disabled}
                        onChange={(event) =>
                          void applyPatch(
                            createStoryAssistantExtraSettingsPatch(effectiveSettings, {
                              reasoningEffort: toReasoningEffort(event.currentTarget.value),
                            }),
                          )
                        }
                        value={extraSettings.reasoningEffort}
                      >
                        <option value="auto">Auto</option>
                        <option value="minimal">Minimal</option>
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                      </select>
                    </label>
                  </div>
                </section>
              </section>
            </div>
          )}
        </ModalBody>
        <ModalFooter>
          <Button onClick={onClose} type="button" variant="primary">
            Готово
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

function resolveActivePreset(
  settings: ProjectAiChatSettings,
): Exclude<AssistantSamplingPresetId, 'custom'> | null {
  const extra = parseAssistantModelExtraSettings(settings.settings);

  if (extra.samplingPreset === 'custom') {
    return null;
  }

  const preset = ASSISTANT_MODEL_SAMPLING_PRESETS.find((entry) => entry.id === extra.samplingPreset);

  if (preset === undefined) {
    return null;
  }

  return numbersEqual(settings.temperature, preset.values.temperature) &&
    numbersEqual(settings.topP, preset.values.topP)
    ? preset.id
    : null;
}

function toReasoningEffort(value: string): AssistantReasoningEffort {
  return value === 'minimal' ||
    value === 'low' ||
    value === 'medium' ||
    value === 'high' ||
    value === 'auto'
    ? value
    : 'auto';
}

function numbersEqual(left: number, right: number): boolean {
  return Math.abs(left - right) < 0.0001;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
