import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Circle, Maximize2, Minimize2, PanelTop, Settings, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { routePaths } from '@app/routing/routePaths';
import { IconButton, StatusDot } from '@shared/ui';
import styles from './TitleBar.module.css';

export function TitleBar(): JSX.Element {
  const { t } = useTranslation();
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    let isMounted = true;

    window.infinity?.windowControls
      .getState()
      .then((state) => {
        if (isMounted) {
          setIsMaximized(state.isMaximized);
        }
      })
      .catch(() => {
        if (isMounted) {
          setIsMaximized(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const maximizeLabel = isMaximized ? t('titleBar.restore') : t('titleBar.maximize');

  async function handleToggleMaximize(): Promise<void> {
    const state = await window.infinity?.windowControls.toggleMaximize();

    if (state) {
      setIsMaximized(state.isMaximized);
    }
  }

  return (
    <header className={styles.titleBar}>
      <div className={styles.dragRegion} />
      <div className={styles.leftCluster}>
        <Link className={styles.brand} to={routePaths.projects}>
          <PanelTop size={17} aria-hidden="true" />
          <span>{t('app.name')}</span>
        </Link>
        <Link className={styles.projectAffordance} to={routePaths.projects}>
          <Circle size={8} aria-hidden="true" />
          <span>{t('titleBar.projectLabel')}</span>
        </Link>
        <StatusDot label={t('titleBar.healthy')} tone="success" />
      </div>
      <div className={styles.centerCluster}>
        <kbd>{t('titleBar.commandPalette')}</kbd>
      </div>
      <div className={styles.rightCluster}>
        <Link className={styles.settingsLink} to={routePaths.settings} aria-label={t('titleBar.openSettings')}>
          <Settings size={17} aria-hidden="true" />
        </Link>
        <IconButton
          className={styles.windowButton}
          label={t('titleBar.minimize')}
          onClick={() => {
            void window.infinity?.windowControls.minimize();
          }}
        >
          <Minimize2 size={15} aria-hidden="true" />
        </IconButton>
        <IconButton className={styles.windowButton} label={maximizeLabel} onClick={() => void handleToggleMaximize()}>
          <Maximize2 size={14} aria-hidden="true" />
        </IconButton>
        <IconButton
          className={styles.windowButton}
          label={t('titleBar.close')}
          onClick={() => {
            void window.infinity?.windowControls.close();
          }}
          tone="danger"
        >
          <X size={16} aria-hidden="true" />
        </IconButton>
      </div>
    </header>
  );
}
