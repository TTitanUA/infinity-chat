import type { JSX, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { routePaths } from '@app/routing/routePaths';
import { StatusChip } from '@shared/ui';
import styles from './StartupGate.module.css';

type StartupGateProps = {
  readonly children: ReactNode;
};

type StartupGateState = 'checking' | 'ready' | 'error';

export function StartupGate({ children }: StartupGateProps): JSX.Element {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { t } = useTranslation();
  const [state, setState] = useState<StartupGateState>('checking');

  useEffect(() => {
    let isMounted = true;

    async function checkStartup(): Promise<void> {
      setState('checking');

      try {
        const setupStatus = await window.infinity.setup.getStatus();

        if (!isMounted) {
          return;
        }

        if (!setupStatus.configured && pathname !== routePaths.setup) {
          await navigate({ to: routePaths.setup });
          return;
        }

        if (
          setupStatus.configured &&
          (pathname === routePaths.home || pathname === routePaths.setup)
        ) {
          await navigate({ to: routePaths.health });
          return;
        }

        setState('ready');
      } catch {
        if (isMounted) {
          setState('error');
        }
      }
    }

    void checkStartup();

    return () => {
      isMounted = false;
    };
  }, [navigate, pathname]);

  if (state === 'checking') {
    return (
      <div className={styles.state}>
        <StatusChip dotLabel={t('startup.checking')} tone="info">
          {t('startup.checking')}
        </StatusChip>
      </div>
    );
  }

  if (state === 'error') {
    return (
      <div className={styles.state}>
        <StatusChip dotLabel={t('startup.error')} tone="warning">
          {t('startup.error')}
        </StatusChip>
      </div>
    );
  }

  return <>{children}</>;
}
