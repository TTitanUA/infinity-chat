import { describe, expect, it } from 'vitest';
import {
  InfinityApiError,
  ipcContracts,
  isIpcChannel,
  mapZodIssuesToFieldErrors,
  type IpcRequest,
} from '@shared/ipc';

describe('shared IPC contracts', () => {
  it('knows the Stage 3 domain channels', () => {
    expect(isIpcChannel('health:get')).toBe(true);
    expect(isIpcChannel('jobs:create')).toBe(true);
    expect(isIpcChannel('ipc:unknown')).toBe(false);
  });

  it('validates project creation payloads', () => {
    const payload = {
      title: 'Local Chat',
      type: 'chat',
      tags: ['local-first'],
    } satisfies IpcRequest<'projects:create'>;

    expect(ipcContracts['projects:create'].input.parse(payload)).toEqual({
      language: 'ru',
      nsfw: false,
      tags: ['local-first'],
      title: 'Local Chat',
      type: 'chat',
    });
  });

  it('rejects invalid job progress before it reaches services', () => {
    const result = ipcContracts['jobs:update'].input.safeParse({
      id: 'job-1',
      progress: 2,
    });

    expect(result.success).toBe(false);
  });

  it('formats validation issues as field errors', () => {
    const result = ipcContracts['messages:append'].input.safeParse({
      projectId: '',
      sessionId: 'session-1',
      role: 'user',
      content: '',
    });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(mapZodIssuesToFieldErrors(result.error.issues)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: 'projectId' }),
          expect.objectContaining({ path: 'content' }),
        ]),
      );
    }
  });

  it('preserves user-facing error details in InfinityApiError', () => {
    const error = new InfinityApiError({
      code: 'validation',
      message: 'Некорректные данные запроса.',
      fieldErrors: [{ message: 'Required', path: 'title' }],
    });

    expect(error.name).toBe('InfinityApiError');
    expect(error.userFacing.code).toBe('validation');
  });
});
