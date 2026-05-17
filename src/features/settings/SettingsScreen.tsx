import type { JSX } from 'react';
import { Brain, Database, Globe2, Palette, Plug, SlidersHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { isSettingsMode, selectSetSettingsMode, selectSettingsMode, useUiStore } from '@app/state';
import { Button, ModalSurface, SegmentedControl, StatusChip } from '@shared/ui';
import styles from './SettingsScreen.module.css';

const settingsTabs = [
  { icon: SlidersHorizontal, id: 'general', translationKey: 'routes.settings.tabs.general' },
  { icon: Plug, id: 'providers', translationKey: 'routes.settings.tabs.providers' },
  { icon: Brain, id: 'models', translationKey: 'routes.settings.tabs.models' },
  { icon: Database, id: 'memory', translationKey: 'routes.settings.tabs.memory' },
  { icon: Palette, id: 'interface', translationKey: 'routes.settings.tabs.interface' },
  { icon: SlidersHorizontal, id: 'expert', translationKey: 'routes.settings.tabs.expert' },
] as const;

const selectedSettingsTab = 'general';

export function SettingsScreen(): JSX.Element {
  const { t } = useTranslation();
  const mode = useUiStore(selectSettingsMode);
  const setMode = useUiStore(selectSetSettingsMode);

  function handleModeSelect(value: string): void {
    if (isSettingsMode(value)) {
      setMode(value);
    }
  }

  return (
    <div className={styles.screen}>
      <ModalSurface className={styles.surface} labelledBy="settings-title">
        <header className={styles.header}>
          <h1 id="settings-title">{t('routes.settings.title')}</h1>
        </header>
        <nav className={styles.tabs} aria-label={t('routes.settings.title')} role="tablist">
          {settingsTabs.map((tab) => {
            const Icon = tab.icon;
            const isSelected = tab.id === selectedSettingsTab;

            return (
              <button
                aria-selected={isSelected}
                className={styles.tab}
                key={tab.id}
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
        <div className={styles.formRows}>
          <div className={styles.row}>
            <div>
              <strong>{t('routes.settings.language')}</strong>
              <span>{t('routes.settings.languageValue')}</span>
            </div>
            <Globe2 size={18} aria-hidden="true" />
          </div>
          <div className={styles.row}>
            <div>
              <strong>{t('routes.settings.theme')}</strong>
              <span>{t('routes.settings.themeValue')}</span>
            </div>
            <Palette size={18} aria-hidden="true" />
          </div>
          <div className={styles.row}>
            <div>
              <strong>{t('routes.settings.mode')}</strong>
            </div>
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
          <div className={styles.row}>
            <div>
              <strong>{t('routes.settings.localData')}</strong>
              <span>{t('routes.settings.localDataDescription')}</span>
            </div>
            <StatusChip dotLabel={t('routes.settings.active')} tone="success">
              {t('routes.settings.active')}
            </StatusChip>
          </div>
        </div>
        <footer className={styles.footer}>
          <Button>{t('common.cancel')}</Button>
          <Button variant="primary">{t('common.done')}</Button>
        </footer>
      </ModalSurface>
    </div>
  );
}
