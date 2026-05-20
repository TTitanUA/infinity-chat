import type { JSX } from 'react';
import { useState } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  isSettingsMode,
  selectSetSettingsMode,
  selectSettingsMode,
  useUiStore,
  type UiOverlay,
} from '@app/state';
import { Button, IconButton, ModalSurface, SegmentedControl } from '@shared/ui';
import { SettingsPanel, settingsTabs, type SettingsTabId } from './settings-panels';
import styles from './SettingsScreen.module.css';

type SettingsSurfaceProps = {
  readonly onClose?: () => void;
  readonly onOpenOverlay?: (overlay: UiOverlay) => void;
};

export function SettingsSurface({
  onClose,
  onOpenOverlay = () => undefined,
}: SettingsSurfaceProps): JSX.Element {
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
    <ModalSurface
      aria-modal={onClose ? 'true' : undefined}
      className={styles.surface}
      labelledBy="settings-title"
      role={onClose ? 'dialog' : undefined}
    >
      <header className={styles.header}>
        <h1 id="settings-title">{t('routes.settings.title')}</h1>
        {onClose ? (
          <IconButton label={t('routes.settings.close')} onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        ) : null}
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
      <div className={styles.modeRow}>
        <span>{t('routes.settings.mode')}</span>
        <SegmentedControl
          ariaLabel={t('routes.settings.mode')}
          onSelect={handleModeSelect}
          selectedId={mode}
          segments={[
            { id: 'basic', label: t('common.basic') },
            { id: 'advanced', label: t('common.advanced') },
            { id: 'expert', label: t('common.expert') },
          ]}
        />
      </div>
      <SettingsPanel activeTab={activeTab} currentMode={mode} onOpenOverlay={onOpenOverlay} />
      <footer className={styles.footer}>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button onClick={onClose} variant="primary">
          {t('common.done')}
        </Button>
      </footer>
    </ModalSurface>
  );
}
