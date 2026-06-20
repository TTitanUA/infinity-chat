import type { ElectronBridge } from '@shared/lib/electron-api';
import { createInfinityHttpClient } from './infinity-http-client';

type InfinityEnv = {
  readonly VITE_INFINITY_SERVER_URL?: string;
  readonly VITE_INFINITY_API_TOKEN?: string;
};

// Default matches the server's default bind (127.0.0.1:17010) via `localhost`,
// which the index.html CSP `connect-src http://localhost:*` already permits.
const defaultServerUrl = 'http://localhost:17010';

/**
 * Provide `window.infinity` for the browser SPA. In Electron the preload script
 * has already injected the IPC bridge, so this is a no-op there.
 */
export function ensureInfinityClient(): void {
  if (typeof window === 'undefined') {
    return;
  }

  const target = window as { infinity?: ElectronBridge };
  if (target.infinity !== undefined) {
    return;
  }

  const env = import.meta.env as unknown as InfinityEnv;
  const baseUrl = env.VITE_INFINITY_SERVER_URL ?? defaultServerUrl;
  const token = env.VITE_INFINITY_API_TOKEN;

  target.infinity = createInfinityHttpClient({
    baseUrl,
    ...(token !== undefined && token !== '' ? { token } : {}),
  });
}

ensureInfinityClient();
