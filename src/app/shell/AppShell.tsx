import type { JSX, ReactNode } from 'react';
import { GlobalOverlayHost } from './GlobalOverlayHost';
import { TitleBar } from './TitleBar';
import styles from './AppShell.module.css';

type AppShellProps = {
  readonly children: ReactNode;
};

export function AppShell({ children }: AppShellProps): JSX.Element {
  return (
    <div className={styles.shell}>
      <TitleBar />
      <main className={styles.canvas}>{children}</main>
      <GlobalOverlayHost />
    </div>
  );
}
