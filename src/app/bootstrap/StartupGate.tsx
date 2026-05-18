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

type StartupGateState =
  | { readonly status: 'checking' }
  | { readonly status: 'ready'; readonly configured: boolean }
  | { readonly status: 'error' };

export function StartupGate({ children }: StartupGateProps): JSX.Element {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { t } = useTranslation();
  const [state, setState] = useState<StartupGateState>({ status: 'checking' });

  useEffect(() => {
    let isMounted = true;

    async function checkStartup(): Promise<void> {
      if (state.status === 'error') {
        return;
      }

      if (
        state.status === 'ready' &&
        state.configured &&
        pathname !== routePaths.home &&
        pathname !== routePaths.setup
      ) {
        return;
      }

      if (state.status === 'ready' && !state.configured && pathname === routePaths.setup) {
        return;
      }

      if (state.status === 'ready' && !state.configured && pathname !== routePaths.setup) {
        setState({ status: 'checking' });
        return;
      }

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
          await navigate({ to: routePaths.healthStartup });
          return;
        }

        setState({ status: 'ready', configured: setupStatus.configured });
      } catch {
        if (isMounted) {
          setState({ status: 'error' });
        }
      }
    }

    void checkStartup();

    return () => {
      isMounted = false;
    };
  }, [navigate, pathname, state]);

  if (
    state.status === 'ready' &&
    ((!state.configured && pathname !== routePaths.setup) ||
      (state.configured && (pathname === routePaths.home || pathname === routePaths.setup)))
  ) {
    return renderChecking(t('startup.checking'));
  }

  if (state.status === 'checking') {
    return renderChecking(t('startup.checking'));
  }

  if (state.status === 'error') {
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

function renderChecking(label: string): JSX.Element {
  return (
    <div className={styles.state}>
      <StatusChip dotLabel={label} tone="info">
        {label}
      </StatusChip>
    </div>
  );
}
