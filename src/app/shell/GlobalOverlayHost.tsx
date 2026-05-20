import type { JSX } from 'react';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { selectActiveOverlay, useUiStore } from '@app/state';
import { CommandPalette } from '@features/command-palette';
import { HealthOverlay } from '@features/health/HealthOverlay';
import { JournalOverlay } from '@features/journal';
import { BackgroundJobsOverlay } from '@features/jobs';
import { SettingsOverlay } from '@features/settings/SettingsOverlay';

export function GlobalOverlayHost(): JSX.Element | null {
  const activeOverlay = useUiStore(selectActiveOverlay);
  const closeOverlay = useUiStore((state) => state.closeOverlay);
  const openOverlay = useUiStore((state) => state.openOverlay);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const hasChatScope = isChatSessionPath(pathname);

  if (activeOverlay === 'commandPalette') {
    return (
      <CommandPalette
        hasChatScope={hasChatScope}
        navigate={(to) => {
          void navigate({ to: to as never });
        }}
        onClose={closeOverlay}
        openOverlay={openOverlay}
      />
    );
  }

  if (activeOverlay === 'settings') {
    return <SettingsOverlay onClose={closeOverlay} />;
  }

  if (activeOverlay === 'health') {
    return <HealthOverlay onClose={closeOverlay} />;
  }

  if (activeOverlay === 'backgroundJobs') {
    return <BackgroundJobsOverlay onClose={closeOverlay} />;
  }

  if (activeOverlay === 'journal') {
    return <JournalOverlay onClose={closeOverlay} />;
  }

  return null;
}

function isChatSessionPath(pathname: string): boolean {
  return /^\/projects\/[^/]+\/sessions\/[^/]+$/.test(pathname);
}
