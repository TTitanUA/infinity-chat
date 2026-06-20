import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import {
  BookOpenText,
  Library,
  ListChecks,
  Maximize2,
  Minimize2,
  PanelTop,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { routePaths } from '@app/routing/routePaths';
import { useUiStore } from '@app/state';
import { IconButton, StatusDot } from '@shared/ui';
import type { StatusDotTone } from '@shared/ui';
import styles from './TitleBar.module.css';

type HealthDotState = {
  readonly labelKey:
    | 'titleBar.healthChecking'
    | 'titleBar.healthy'
    | 'titleBar.needsProvider'
    | 'titleBar.healthWarning'
    | 'titleBar.healthError';
  readonly tone: StatusDotTone;
};

export function TitleBar(): JSX.Element {
  const { t } = useTranslation();
  const openOverlay = useUiStore((state) => state.openOverlay);
  const navigate = useNavigate();
  const [isMaximized, setIsMaximized] = useState(false);
  const [healthDot, setHealthDot] = useState<HealthDotState>({
    labelKey: 'titleBar.healthChecking',
    tone: 'info',
  });

  useEffect(() => {
    let isMounted = true;

    window.shellNative?.windowControls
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

  useEffect(() => {
    let isMounted = true;

    async function loadHealthStatus(): Promise<void> {
      try {
        const health = await window.infinity?.health.get();

        if (!isMounted) {
          return;
        }

        if (!health || health.database.status === 'error') {
          setHealthDot({ labelKey: 'titleBar.healthError', tone: 'danger' });
          return;
        }

        if (!health.providers.configured) {
          setHealthDot({ labelKey: 'titleBar.needsProvider', tone: 'warning' });
          return;
        }

        if (health.overall === 'warning') {
          setHealthDot({ labelKey: 'titleBar.healthWarning', tone: 'warning' });
          return;
        }

        setHealthDot({ labelKey: 'titleBar.healthy', tone: 'success' });
      } catch {
        if (isMounted) {
          setHealthDot({ labelKey: 'titleBar.healthError', tone: 'danger' });
        }
      }
    }

    void loadHealthStatus();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if ((event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase('ru-RU') === 'k') {
        event.preventDefault();
        openOverlay('commandPalette');
      }
    }

    window.addEventListener('keydown', handleKeyDown);

    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [openOverlay]);

  const maximizeLabel = isMaximized ? t('titleBar.restore') : t('titleBar.maximize');

  async function handleToggleMaximize(): Promise<void> {
    const controls = window.shellNative?.windowControls;

    if (!controls) {
      return;
    }

    try {
      const state = await controls.toggleMaximize();

      setIsMaximized(state.isMaximized);
    } catch (error) {
      reportWindowControlFailure('toggleMaximize', error);
    }
  }

  function handleMinimize(): void {
    const controls = window.shellNative?.windowControls;

    if (!controls) {
      return;
    }

    void controls.minimize().catch((error: unknown) => {
      reportWindowControlFailure('minimize', error);
    });
  }

  function handleClose(): void {
    const controls = window.shellNative?.windowControls;

    if (!controls) {
      return;
    }

    void controls.close().catch((error: unknown) => {
      reportWindowControlFailure('close', error);
    });
  }

  return (
    <header className={styles.titleBar}>
      <div className={styles.dragRegion} />
      <div className={styles.leftCluster}>
        <Link className={styles.brand} to={routePaths.projects}>
          <PanelTop size={17} aria-hidden="true" />
          <span>{t('app.name')}</span>
        </Link>
        <IconButton
          aria-label={t(healthDot.labelKey)}
          className={styles.healthButton}
          label={t(healthDot.labelKey)}
          onClick={() => openOverlay('health')}
        >
          <StatusDot aria-hidden="true" label="" title="" tone={healthDot.tone} />
        </IconButton>
        <IconButton
          className={styles.journalButton}
          label={t('titleBar.openJournal')}
          onClick={() => openOverlay('journal')}
        >
          <BookOpenText size={16} aria-hidden="true" />
        </IconButton>
        <IconButton
          className={styles.jobsButton}
          label={t('titleBar.backgroundJobs')}
          onClick={() => openOverlay('backgroundJobs')}
        >
          <ListChecks size={16} aria-hidden="true" />
        </IconButton>
        <IconButton
          className={styles.settingsButton}
          label={t('titleBar.openSettings')}
          onClick={() => {
            void navigate({ to: routePaths.settings });
          }}
        >
          <Settings size={17} aria-hidden="true" />
        </IconButton>
        <IconButton
          className={styles.settingsButton}
          label={t('titleBar.openLibrary')}
          onClick={() => {
            void navigate({ to: routePaths.library });
          }}
        >
          <Library size={17} aria-hidden="true" />
        </IconButton>
      </div>
      <div className={styles.centerCluster}>
        <button
          aria-label={t('titleBar.openCommandPalette')}
          className={styles.commandButton}
          onClick={() => openOverlay('commandPalette')}
          type="button"
        >
          <Search size={15} aria-hidden="true" />
          <kbd>{t('titleBar.commandPalette')}</kbd>
        </button>
      </div>
      <div className={styles.rightCluster}>
        <IconButton
          className={styles.windowButton}
          label={t('titleBar.minimize')}
          onClick={handleMinimize}
        >
          <Minimize2 size={15} aria-hidden="true" />
        </IconButton>
        <IconButton
          className={styles.windowButton}
          label={maximizeLabel}
          onClick={() => void handleToggleMaximize()}
        >
          <Maximize2 size={14} aria-hidden="true" />
        </IconButton>
        <IconButton
          className={styles.windowButton}
          label={t('titleBar.close')}
          onClick={handleClose}
          tone="danger"
        >
          <X size={16} aria-hidden="true" />
        </IconButton>
      </div>
    </header>
  );
}

function reportWindowControlFailure(action: string, error: unknown): void {
  console.warn('Infinity window control failed', { action, error });
}
