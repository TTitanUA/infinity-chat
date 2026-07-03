import type { ChangeEvent, JSX } from 'react';
import * as Slider from '@radix-ui/react-slider';
import styles from './story-assistant-chat.module.css';

// Ф7c: перенесено из снесённого StoryAssistantModelSettingsDialog.tsx (тот диалог использовался
// только клиентскими drawer-ассистентами, все сношены) — сам контрол-слайдер живой, его переиспользует
// StoryStageSamplingDialog.tsx (диалог настройки моделей по стадиям соавтора).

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

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
}
