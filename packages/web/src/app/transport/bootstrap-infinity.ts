import type { ElectronBridge } from '@shared/lib/electron-api';
import { createInfinityHttpClient } from './infinity-http-client';

type InfinityEnv = {
  readonly VITE_INFINITY_SERVER_URL?: string;
  readonly VITE_INFINITY_API_TOKEN?: string;
};

// Optional runtime config a host can inject before the SPA bundle runs
// (`window.__INFINITY_CONFIG__ = { serverUrl, apiToken }`). Lets one static
// build target different backends without a rebuild — used by the browser e2e
// harness and by deployments that ship a config snippet ahead of the bundle.
export type InfinityRuntimeConfig = {
  readonly serverUrl?: string;
  readonly apiToken?: string;
};

// Default matches the server's default bind (127.0.0.1:17010) via `localhost`,
// which the index.html CSP `connect-src http://localhost:*` already permits.
const defaultServerUrl = 'http://localhost:17010';

type ResolveInput = {
  readonly runtime: InfinityRuntimeConfig;
  readonly env: InfinityEnv;
};

export function resolveInfinityConfig(input: ResolveInput): {
  readonly baseUrl: string;
  readonly token?: string;
} {
  const baseUrl =
    input.runtime.serverUrl ?? input.env.VITE_INFINITY_SERVER_URL ?? defaultServerUrl;
  const token = input.runtime.apiToken ?? input.env.VITE_INFINITY_API_TOKEN;

  return token !== undefined && token !== '' ? { baseUrl, token } : { baseUrl };
}

/**
 * Provide `window.infinity` for the browser SPA. In Electron the preload script
 * has already injected the IPC bridge, so this is a no-op there.
 */
export function ensureInfinityClient(): void {
  if (typeof window === 'undefined') {
    return;
  }

  const target = window as {
    infinity?: ElectronBridge;
    __INFINITY_CONFIG__?: InfinityRuntimeConfig;
  };
  if (target.infinity !== undefined) {
    return;
  }

  const config = resolveInfinityConfig({
    runtime: target.__INFINITY_CONFIG__ ?? {},
    env: import.meta.env as unknown as InfinityEnv,
  });

  target.infinity = createInfinityHttpClient(config);
}

ensureInfinityClient();
