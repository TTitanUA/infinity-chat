import type { JSX } from 'react';
import { useEffect } from 'react';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { selectActiveOverlay, useUiStore } from '@app/state';
import { CommandPalette } from '@features/command-palette';
import { HealthOverlay } from '@features/health/HealthOverlay';
import { JournalOverlay } from '@features/journal';
import { BackgroundJobsOverlay } from '@features/jobs';
import { MemoryReviewDrawer } from '@features/memory';
import { StoryCodexDrawer } from '@features/story/StoryCodexDrawer';

export function GlobalOverlayHost(): JSX.Element | null {
  const activeOverlay = useUiStore(selectActiveOverlay);
  const closeOverlay = useUiStore((state) => state.closeOverlay);
  const openOverlay = useUiStore((state) => state.openOverlay);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const chatScope = parseChatSessionPath(pathname);
  const hasChatScope = chatScope !== null;
  // Ф0-снос классики: кнопка «+ Создать» в TOC вики открывает тот же StoryCodexDrawer, но с любого
  // /projects/:projectId/... пути, не только из чат-сессии — драуер сам не требует sessionId
  // (характеры/связи табы им не пользуются вовсе, см. StoryCodexDrawer.tsx), поэтому storyCodex
  // overlay резолвит projectId из чат-скоупа, если он есть, иначе из более широкого /projects/:id.
  const storyCodexProjectId = chatScope?.projectId ?? parseProjectPath(pathname)?.projectId ?? null;

  useEffect(() => {
    if (activeOverlay === 'memory' && chatScope === null) {
      closeOverlay();
    }

    if (activeOverlay === 'storyCodex' && storyCodexProjectId === null) {
      closeOverlay();
    }
  }, [activeOverlay, chatScope, closeOverlay, storyCodexProjectId]);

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

  if (activeOverlay === 'health') {
    return <HealthOverlay onClose={closeOverlay} />;
  }

  if (activeOverlay === 'backgroundJobs') {
    return <BackgroundJobsOverlay onClose={closeOverlay} />;
  }

  if (activeOverlay === 'journal') {
    return <JournalOverlay onClose={closeOverlay} />;
  }

  if (activeOverlay === 'memory' && chatScope !== null) {
    return (
      <MemoryReviewDrawer
        onClose={closeOverlay}
        projectId={chatScope.projectId}
        sessionId={chatScope.sessionId}
      />
    );
  }

  if (activeOverlay === 'storyCodex' && storyCodexProjectId !== null) {
    return (
      <StoryCodexDrawer
        onClose={closeOverlay}
        projectId={storyCodexProjectId}
        sessionId={chatScope?.sessionId ?? null}
      />
    );
  }

  return null;
}

function parseChatSessionPath(
  pathname: string,
): { readonly projectId: string; readonly sessionId: string } | null {
  const match = /^\/projects\/([^/]+)\/sessions\/([^/]+)$/.exec(pathname);

  if (match === null || match[1] === undefined || match[2] === undefined) {
    return null;
  }

  return {
    projectId: decodeURIComponent(match[1]),
    sessionId: decodeURIComponent(match[2]),
  };
}

function parseProjectPath(pathname: string): { readonly projectId: string } | null {
  const match = /^\/projects\/([^/]+)(?:\/|$)/.exec(pathname);

  if (match === null || match[1] === undefined) {
    return null;
  }

  return { projectId: decodeURIComponent(match[1]) };
}
