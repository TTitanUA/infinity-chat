// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMainBackend } from '@main/backend';

describe('main backend', () => {
  it('initializes the sqlite backend under Electron userData', async () => {
    const userDataPath = join(tmpdir(), `infinity-chat-backend-${crypto.randomUUID()}`);
    await mkdir(userDataPath, { recursive: true });

    const backend = await createMainBackend({ userDataPath });

    try {
      expect(backend.paths.dbPath).toBe(join(userDataPath, 'data', 'infinity.sqlite'));

      await backend.repositories.appSettings.set('theme', { mode: 'dark' });

      await expect(backend.repositories.appSettings.get('theme')).resolves.toEqual({
        mode: 'dark',
      });
    } finally {
      await backend.dispose();
      await rm(userDataPath, { force: true, recursive: true });
    }
  });
});
