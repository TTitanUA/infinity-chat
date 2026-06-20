import type { LocalServicesConfig } from './local-services';

type ProbeStatus = 'ok' | 'error';

export type LocalServiceProbeResult = {
  readonly qdrant: { readonly status: ProbeStatus };
  readonly fileVault: { readonly status: ProbeStatus };
};

type ProbeInput = Pick<LocalServicesConfig, 'qdrant' | 'fileVault'>;

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 1500,
): Promise<Response | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchOk(url: string, timeoutMs = 1500): Promise<boolean> {
  const response = await fetchWithTimeout(url, {}, timeoutMs);

  return response?.ok === true;
}

function joinUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}${path}`;
}

async function probeFileVault(input: ProbeInput['fileVault']): Promise<boolean> {
  const healthOk = await fetchOk(joinUrl(input.url, '/health'));

  if (!healthOk || input.token.trim().length === 0) {
    return false;
  }

  const headers = new Headers();
  headers.set('Authorization', `Bearer ${input.token}`);
  const authResponse = await fetchWithTimeout(
    joinUrl(input.url, '/files/__infinity_health_probe__'),
    {
      headers,
      method: 'HEAD',
    },
  );

  return authResponse?.ok === true || authResponse?.status === 404;
}

export async function probeLocalServicesHealth(
  input: ProbeInput,
): Promise<LocalServiceProbeResult> {
  const [qdrantOk, fileVaultOk] = await Promise.all([
    fetchOk(joinUrl(input.qdrant.url, '/healthz')),
    probeFileVault(input.fileVault),
  ]);

  return {
    qdrant: { status: qdrantOk ? 'ok' : 'error' },
    fileVault: { status: fileVaultOk ? 'ok' : 'error' },
  };
}
