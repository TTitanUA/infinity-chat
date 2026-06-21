import type { ChangeEvent, JSX } from 'react';
import * as Slider from '@radix-ui/react-slider';
import type { IpcResponse } from '@shared/ipc';
import {
  ASSISTANT_MODEL_SAMPLING_PRESETS,
  getAssistantModelSamplingPreset,
  parseAssistantModelExtraSettings,
  type AssistantModelExtraSettings,
  type AssistantReasoningEffort,
  type AssistantSamplingPresetId,
} from '@shared/assistant-model-settings';
import {
  Button,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
} from '@shared/ui';
import styles from './StoryDraftAssistantDrawer.module.css';

type ProjectAiChatSettings = IpcResponse<'projectAiChats:getSettings'>;
type Provider = IpcResponse<'providers:list'>[number];
type ProviderModel = IpcResponse<'models:getProviderSelections'>['selectedModels'][number];
type LoadStatus = 'loading' | 'loaded' | 'error';

type StoryAssistantModelSettingsDialogProps = {
  readonly loadStatus: LoadStatus;
  readonly models: readonly ProviderModel[];
  readonly onClose: () => void;
  readonly onExtraSettingsChange: (patch: Partial<AssistantModelExtraSettings>) => void;
  readonly onModelChange: (event: ChangeEvent<HTMLSelectElement>) => void;
  readonly onPresetSelect: (presetId: Exclude<AssistantSamplingPresetId, 'custom'>) => void;
  readonly onProviderChange: (event: ChangeEvent<HTMLSelectElement>) => Promise<void> | void;
  readonly onReasoningEffortChange: (reasoningEffort: AssistantReasoningEffort) => void;
  readonly onTemperatureChange: (value: number) => void;
  readonly onTopPChange: (value: number) => void;
  readonly providers: readonly Provider[];
  readonly settings: ProjectAiChatSettings | null;
};

export function StoryAssistantModelSettingsDialog({
  loadStatus,
  models,
  onClose,
  onExtraSettingsChange,
  onModelChange,
  onPresetSelect,
  onProviderChange,
  onReasoningEffortChange,
  onTemperatureChange,
  onTopPChange,
  providers,
  settings,
}: StoryAssistantModelSettingsDialogProps): JSX.Element {
  const extraSettings = parseAssistantModelExtraSettings(settings?.settings ?? {});
  const balancedPreset = getAssistantModelSamplingPreset('balanced');
  const fallbackValues = balancedPreset?.values ?? {
    frequencyPenalty: 0.1,
    maxTokens: 4096,
    presencePenalty: 0.1,
    reasoningEffort: 'auto' as const,
    repeatPenalty: 1.1,
    temperature: 0.65,
    topK: 60,
    topP: 0.92,
  };
  const activePresetId = resolveActivePresetId(settings, extraSettings);
  const disabled = loadStatus !== 'loaded';

  return (
    <ModalBackdrop className={styles.settingsBackdrop}>
      <ModalDialog className={styles.settingsDialog} labelledBy="story-assistant-model-settings">
        <ModalHeader
          closeLabel="Закрыть настройки AI ассистента"
          onClose={onClose}
          title="Настройки AI ассистента"
          titleId="story-assistant-model-settings"
        />
        <ModalBody className={styles.settingsBody}>
          <section className={styles.settingsSection} aria-label="Быстрые пресеты генерации">
            <div className={styles.sectionHeader}>
              <h3>Пресет</h3>
              {activePresetId === null ? <span>Ручная настройка</span> : null}
            </div>
            <div className={styles.presetGrid}>
              {ASSISTANT_MODEL_SAMPLING_PRESETS.map((preset) => (
                <button
                  aria-label={preset.label}
                  aria-pressed={activePresetId === preset.id}
                  className={styles.presetCard}
                  data-active={activePresetId === preset.id ? 'true' : 'false'}
                  disabled={disabled}
                  key={preset.id}
                  onClick={() => onPresetSelect(preset.id)}
                  type="button"
                >
                  <strong>{preset.label}</strong>
                  <span>{preset.description}</span>
                </button>
              ))}
            </div>
          </section>

          <section className={styles.settingsSection} aria-label="Модель ассистента">
            <div className={styles.settingsGrid}>
              <label className={styles.field}>
                <span>Провайдер</span>
                <select
                  aria-label="Провайдер"
                  disabled={disabled}
                  onChange={(event) => void onProviderChange(event)}
                  value={settings?.providerId ?? ''}
                >
                  <option value="">Не выбран</option>
                  {providers.map((provider) => (
                    <option disabled={!provider.enabled} key={provider.id} value={provider.id}>
                      {provider.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.field}>
                <span>Модель</span>
                <select
                  aria-label="Модель"
                  disabled={disabled || settings?.providerId === null}
                  onChange={onModelChange}
                  value={settings?.chatModelId ?? ''}
                >
                  <option value="">Не выбрана</option>
                  {models.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.displayName}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>

          <section className={styles.settingsSection} aria-label="Основные параметры генерации">
            <div className={styles.settingsGrid}>
              <NumberSliderControl
                disabled={disabled}
                label="Температура"
                max={2}
                min={0}
                onChange={onTemperatureChange}
                step={0.05}
                value={settings?.temperature ?? 0.7}
              />
              <NumberSliderControl
                disabled={disabled}
                label="Top P"
                max={1}
                min={0.01}
                onChange={onTopPChange}
                step={0.01}
                value={settings?.topP ?? 1}
              />
              <NumberSliderControl
                disabled={disabled}
                label="Max tokens"
                max={32768}
                min={256}
                onChange={(value) =>
                  onExtraSettingsChange({ maxTokens: Math.round(clamp(value, 1, 32768)) })
                }
                step={256}
                value={extraSettings.maxTokens ?? fallbackValues.maxTokens ?? 4096}
              />
              <NumberSliderControl
                disabled={disabled}
                label="Repeat penalty"
                max={2}
                min={0.8}
                onChange={(value) => onExtraSettingsChange({ repeatPenalty: value })}
                step={0.01}
                value={extraSettings.repeatPenalty ?? fallbackValues.repeatPenalty ?? 1.1}
              />
            </div>
          </section>

          <section className={styles.settingsSection} aria-label="Дополнительные параметры">
            <div className={styles.settingsGrid}>
              <NumberSliderControl
                disabled={disabled}
                label="Top K"
                max={500}
                min={1}
                onChange={(value) => onExtraSettingsChange({ topK: Math.round(value) })}
                step={1}
                value={extraSettings.topK ?? fallbackValues.topK ?? 60}
              />
              <NumberSliderControl
                disabled={disabled}
                label="Presence penalty"
                max={2}
                min={-2}
                onChange={(value) => onExtraSettingsChange({ presencePenalty: value })}
                step={0.05}
                value={extraSettings.presencePenalty ?? fallbackValues.presencePenalty ?? 0.1}
              />
              <NumberSliderControl
                disabled={disabled}
                label="Frequency penalty"
                max={2}
                min={-2}
                onChange={(value) => onExtraSettingsChange({ frequencyPenalty: value })}
                step={0.05}
                value={extraSettings.frequencyPenalty ?? fallbackValues.frequencyPenalty ?? 0.1}
              />
              <label className={styles.field}>
                <span>Reasoning effort</span>
                <select
                  aria-label="Reasoning effort"
                  disabled={disabled}
                  onChange={(event) =>
                    onReasoningEffortChange(toAssistantReasoningEffort(event.currentTarget.value))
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

export type NumberSliderControlProps = {
  readonly disabled: boolean;
  readonly label: string;
  readonly max: number;
  readonly min: number;
  readonly onChange: (value: number) => void;
  readonly step: number;
  readonly value: number;
};

export function NumberSliderControl({
  disabled,
  label,
  max,
  min,
  onChange,
  step,
  value,
}: NumberSliderControlProps): JSX.Element {
  function handleInputChange(event: ChangeEvent<HTMLInputElement>): void {
    const nextValue = Number.parseFloat(event.currentTarget.value);

    if (Number.isFinite(nextValue)) {
      onChange(clamp(nextValue, min, max));
    }
  }

  return (
    <div className={styles.sliderField}>
      <div className={styles.sliderHeader}>
        <span>{label}</span>
        <input
          aria-label={label}
          disabled={disabled}
          max={max}
          min={min}
          onChange={handleInputChange}
          step={step}
          type="number"
          value={formatNumber(value)}
        />
      </div>
      <Slider.Root
        aria-label={label}
        className={styles.sliderRoot}
        disabled={disabled}
        max={max}
        min={min}
        onValueChange={(values) => {
          const nextValue = values[0];

          if (nextValue !== undefined) {
            onChange(nextValue);
          }
        }}
        step={step}
        value={[value]}
      >
        <Slider.Track className={styles.sliderTrack}>
          <Slider.Range className={styles.sliderRange} />
        </Slider.Track>
        <Slider.Thumb className={styles.sliderThumb} />
      </Slider.Root>
    </div>
  );
}

function resolveActivePresetId(
  settings: ProjectAiChatSettings | null,
  extraSettings: AssistantModelExtraSettings,
): Exclude<AssistantSamplingPresetId, 'custom'> | null {
  if (settings === null || extraSettings.samplingPreset === 'custom') {
    return null;
  }

  const preset = getAssistantModelSamplingPreset(extraSettings.samplingPreset);

  if (preset === null) {
    return null;
  }

  return numbersEqual(settings.temperature, preset.values.temperature) &&
    numbersEqual(settings.topP, preset.values.topP) &&
    nullableNumbersEqual(extraSettings.frequencyPenalty, preset.values.frequencyPenalty) &&
    nullableNumbersEqual(extraSettings.maxTokens, preset.values.maxTokens) &&
    nullableNumbersEqual(extraSettings.presencePenalty, preset.values.presencePenalty) &&
    extraSettings.reasoningEffort === preset.values.reasoningEffort &&
    nullableNumbersEqual(extraSettings.repeatPenalty, preset.values.repeatPenalty) &&
    nullableNumbersEqual(extraSettings.topK, preset.values.topK)
    ? preset.id
    : null;
}

function toAssistantReasoningEffort(value: string): AssistantReasoningEffort {
  if (
    value === 'minimal' ||
    value === 'low' ||
    value === 'medium' ||
    value === 'high' ||
    value === 'auto'
  ) {
    return value;
  }

  return 'auto';
}

function numbersEqual(left: number, right: number): boolean {
  return Math.abs(left - right) < 0.0001;
}

function nullableNumbersEqual(left: number | null, right: number | null): boolean {
  return left === null || right === null ? left === right : numbersEqual(left, right);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
}
