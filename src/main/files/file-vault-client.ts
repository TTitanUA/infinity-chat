export interface FileVaultConfig {
  readonly url: string;
  readonly token: string;
}

export interface StoredFileResult {
  readonly fileId: string;
  readonly sha256: string;
  readonly sizeBytes: number;
}

export interface FileVaultHeadResult {
  readonly sizeBytes: number;
}

export interface FileVaultClient {
  put(fileId: string, body: BodyInit): Promise<StoredFileResult>;
  get(fileId: string): Promise<Blob>;
  head(fileId: string): Promise<FileVaultHeadResult>;
  delete(fileId: string): Promise<void>;
}

export class FileVaultError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'FileVaultError';
  }
}

async function ensureOk(response: Response): Promise<void> {
  if (response.ok) {
    return;
  }

  throw new FileVaultError(`file-vault request failed: ${response.status}`, response.status);
}

async function fetchFileVault(input: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch {
    throw new FileVaultError('file-vault request failed: network', 0);
  }
}

export function createFileVaultClient(config: FileVaultConfig): FileVaultClient {
  const baseUrl = config.url.replace(/\/+$/, '');
  const headers = {
    Authorization: `Bearer ${config.token}`,
  };

  function fileUrl(fileId: string): string {
    return `${baseUrl}/files/${encodeURIComponent(fileId)}`;
  }

  return {
    async put(fileId, body) {
      const response = await fetchFileVault(fileUrl(fileId), {
        method: 'PUT',
        headers,
        body,
      });
      await ensureOk(response);

      return (await response.json()) as StoredFileResult;
    },

    async get(fileId) {
      const response = await fetchFileVault(fileUrl(fileId), { headers });
      await ensureOk(response);

      return response.blob();
    },

    async head(fileId) {
      const response = await fetchFileVault(fileUrl(fileId), {
        method: 'HEAD',
        headers,
      });
      await ensureOk(response);

      return { sizeBytes: Number(response.headers.get('content-length') ?? 0) };
    },

    async delete(fileId) {
      const response = await fetchFileVault(fileUrl(fileId), {
        method: 'DELETE',
        headers,
      });
      await ensureOk(response);
    },
  };
}
