import type { JSX, ReactNode } from 'react';
import { selectActiveOverlay, useUiStore } from '@app/state';
import { CopilotPanelHost } from '@features/story/copilot/CopilotPanelHost';
import { GlobalOverlayHost } from './GlobalOverlayHost';
import { TitleBar } from './TitleBar';
import styles from './AppShell.module.css';

type AppShellProps = {
  readonly children: ReactNode;
};

export function AppShell({ children }: AppShellProps): JSX.Element {
  const activeOverlay = useUiStore(selectActiveOverlay);
  const isMemoryDrawerOpen = activeOverlay === 'memory';
  const isSideDrawerOpen =
    isMemoryDrawerOpen ||
    activeOverlay === 'storyCodex' ||
    activeOverlay === 'storyCharacterAssistant' ||
    activeOverlay === 'storyDraftAssistant' ||
    activeOverlay === 'storyLocationAssistant' ||
    activeOverlay === 'storyParametersAssistant' ||
    activeOverlay === 'storySceneAssistant';

  return (
    <div
      className={styles.shell}
      data-memory-drawer-open={isMemoryDrawerOpen ? 'true' : 'false'}
      data-side-drawer-open={isSideDrawerOpen ? 'true' : 'false'}
      data-testid="app-shell"
    >
      <TitleBar />
      <div className={styles.body}>
        <main className={styles.canvas}>{children}</main>
        <div className={styles.overlayHost}>
          <GlobalOverlayHost />
        </div>
      </div>
      <CopilotPanelHost />
    </div>
  );
}
