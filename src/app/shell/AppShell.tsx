import type { JSX, ReactNode } from 'react';
import { selectActiveOverlay, useUiStore } from '@app/state';
import { JournalOverlay } from '@features/journal';
import { TitleBar } from './TitleBar';
import styles from './AppShell.module.css';

type AppShellProps = {
  readonly children: ReactNode;
};

export function AppShell({ children }: AppShellProps): JSX.Element {
  const activeOverlay = useUiStore(selectActiveOverlay);
  const closeOverlay = useUiStore((state) => state.closeOverlay);

  return (
    <div className={styles.shell}>
      <TitleBar />
      <main className={styles.canvas}>{children}</main>
      {activeOverlay === 'journal' ? <JournalOverlay onClose={closeOverlay} /> : null}
    </div>
  );
}
