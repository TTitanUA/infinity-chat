import type { JSX } from 'react';
import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { isSettingsMode, selectSetSettingsMode, selectSettingsMode, useUiStore } from '@app/state';
import { Button } from '@shared/ui';
import { SettingsPanel, settingsTabs, type SettingsTabId } from './settings-panels';
import styles from './SettingsScreen.module.css';

export type SettingsSurfaceProps = {
  readonly onBack?: (() => void) | undefined;
};

export function SettingsSurface({ onBack }: SettingsSurfaceProps): JSX.Element {
  const { t } = useTranslation();
  const mode = useUiStore(selectSettingsMode);
  const setMode = useUiStore(selectSetSettingsMode);
  const [activeTab, setActiveTab] = useState<SettingsTabId>('general');

  function handleModeSelect(value: string): void {
    if (isSettingsMode(value)) {
      setMode(value);
    }
  }

  return (
    <section aria-labelledby="settings-title" className={styles.surface}>
      <header className={styles.header}>
        <div className={styles.headingGroup}>
          {onBack ? (
            <Button className={styles.backButton} onClick={onBack}>
              <ArrowLeft size={16} aria-hidden="true" />
              {t('common.back')}
            </Button>
          ) : null}
          <h1 id="settings-title">{t('routes.settings.title')}</h1>
        </div>
      </header>
      <nav className={styles.tabs} aria-label={t('routes.settings.title')} role="tablist">
        {settingsTabs.map((tab) => {
          const Icon = tab.icon;
          const isSelected = tab.id === activeTab;

          return (
            <button
              aria-selected={isSelected}
              className={styles.tab}
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              role="tab"
              tabIndex={isSelected ? 0 : -1}
              type="button"
            >
              <Icon size={18} aria-hidden="true" />
              {t(tab.translationKey)}
            </button>
          );
        })}
      </nav>
      <SettingsPanel
        activeTab={activeTab}
        currentMode={mode}
        onModeSelect={handleModeSelect}
      />
    </section>
  );
}
