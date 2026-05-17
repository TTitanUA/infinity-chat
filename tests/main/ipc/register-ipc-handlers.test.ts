// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { registerIpcHandlers } from '@main/ipc/register-ipc-handlers';
import type { BackendServices } from '@main/services';

function createIpcMainMock() {
  const handlers = new Map<string, (event: unknown, payload: unknown) => Promise<unknown>>();

  return {
    handlers,
    ipcMain: {
      handle: vi.fn(
        (channel: string, handler: (event: unknown, payload: unknown) => Promise<unknown>) => {
          handlers.set(channel, handler);
        },
      ),
      removeHandler: vi.fn((channel: string) => {
        handlers.delete(channel);
      }),
    },
  };
}

describe('registerIpcHandlers', () => {
  it('registers domain handlers and disposes them', () => {
    const mock = createIpcMainMock();
    const dispose = registerIpcHandlers(mock.ipcMain, createServicesMock());

    expect(mock.ipcMain.handle).toHaveBeenCalledWith('health:get', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('jobs:create', expect.any(Function));

    dispose();

    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('health:get');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('jobs:create');
  });

  it('validates payload before calling a service', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const handler = mock.handlers.get('jobs:update');
    expect(handler).toBeDefined();

    const envelope = await handler?.({}, { id: 'job-1', progress: 2 });

    expect(envelope).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: 'validation',
        fieldErrors: expect.arrayContaining([expect.objectContaining({ path: 'progress' })]),
      }),
    });
    expect(services.jobs.update).not.toHaveBeenCalled();
  });

  it('returns service data in an ok envelope', async () => {
    const mock = createIpcMainMock();
    registerIpcHandlers(mock.ipcMain, createServicesMock());

    const handler = mock.handlers.get('health:get');
    const envelope = await handler?.({}, undefined);

    expect(envelope).toEqual({
      ok: true,
      data: expect.objectContaining({
        overall: 'ok',
      }),
    });
  });
});

function createServicesMock(): BackendServices {
  return {
    appSettings: {
      get: vi.fn(),
      set: vi.fn(),
    },
    files: {
      listProjectFiles: vi.fn(),
    },
    health: {
      get: vi.fn().mockResolvedValue({
        overall: 'ok',
        database: { status: 'ok', path: 'F:\\mock\\infinity.sqlite' },
        providers: { configured: true, count: 1 },
        backgroundJobs: { active: 0 },
      }),
    },
    jobs: {
      create: vi.fn(),
      update: vi.fn(),
      listActive: vi.fn(),
    },
    memory: {
      createManual: vi.fn(),
      listActive: vi.fn(),
    },
    messages: {
      append: vi.fn(),
      listRecent: vi.fn(),
    },
    projects: {
      create: vi.fn(),
      get: vi.fn(),
      list: vi.fn(),
    },
    providers: {
      list: vi.fn(),
      listModels: vi.fn(),
    },
    sessions: {
      create: vi.fn(),
      get: vi.fn(),
      list: vi.fn(),
    },
  };
}
