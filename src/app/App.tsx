import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import styles from './App.module.css';

type BridgeStatus = 'checking' | 'connected' | 'failed';

export function App(): JSX.Element {
  const [status, setStatus] = useState<BridgeStatus>('checking');

  useEffect(() => {
    let isMounted = true;

    window.infinity
      .ping()
      .then((result) => {
        if (isMounted) {
          setStatus(result === 'pong' ? 'connected' : 'failed');
        }
      })
      .catch(() => {
        if (isMounted) {
          setStatus('failed');
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const statusText =
    status === 'connected'
      ? 'Preload bridge работает'
      : status === 'failed'
        ? 'Preload bridge не отвечает'
        : 'Проверяем preload bridge';

  return (
    <main className={styles.screen}>
      <section className={styles.panel} aria-labelledby="stage0-title">
        <p className={styles.eyebrow}>Stage 0</p>
        <h1 className={styles.title} id="stage0-title">
          Infinity Chat
        </h1>
        <p className={styles.description}>
          Репозиторий готовится к v1: Electron main process, безопасный preload bridge и React
          renderer уже соединены.
        </p>
        <p className={styles.status}>
          <span className={styles.dot} aria-hidden="true" />
          {statusText}
        </p>
      </section>
    </main>
  );
}
