import type { LocalServicesConfig } from './local-services';

type ProbeStatus = 'ok' | 'error';

export type LocalServiceProbeResult = {
  readonly qdrant: { readonly status: ProbeStatus };
  readonly fileVault: { readonly status: ProbeStatus };
};

type ProbeInput = Pick<LocalServicesConfig, 'qdrant' | 'fileVault'>;

async function fetchOk(url: string, timeoutMs = 1500): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { signal: controller.signal });

    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

function joinUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}${path}`;
}

export async function probeLocalServicesHealth(
  input: ProbeInput,
): Promise<LocalServiceProbeResult> {
  const [qdrantOk, fileVaultOk] = await Promise.all([
    fetchOk(joinUrl(input.qdrant.url, '/healthz')),
    fetchOk(joinUrl(input.fileVault.url, '/health')),
  ]);

  return {
    qdrant: { status: qdrantOk ? 'ok' : 'error' },
    fileVault: { status: fileVaultOk ? 'ok' : 'error' },
  };
}
