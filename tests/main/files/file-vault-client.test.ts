// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createFileVaultClient, FileVaultError } from '@main/files/file-vault-client';

describe('file-vault client', () => {
  it('stores, reads, stats and deletes bytes through the dev service', async () => {
    const client = createFileVaultClient({
      url: process.env.INFINITY_FILE_VAULT_URL ?? 'http://127.0.0.1:17003',
      token: process.env.INFINITY_FILE_VAULT_TOKEN ?? 'infinity-dev-file-vault-token',
    });
    const fileId = `test-${Date.now()}-${crypto.randomUUID()}`;

    try {
      const stored = await client.put(fileId, new Blob(['hello vault']));
      const bytes = await client.get(fileId);
      const head = await client.head(fileId);

      expect(stored).toMatchObject({ fileId, sizeBytes: 11 });
      expect(stored.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(await bytes.text()).toBe('hello vault');
      expect(head.sizeBytes).toBe(11);
    } finally {
      await client.delete(fileId);
    }

    await expect(client.get(fileId)).rejects.toBeInstanceOf(FileVaultError);
    await expect(client.get(fileId)).rejects.toMatchObject({ status: 404 });
  });
});
