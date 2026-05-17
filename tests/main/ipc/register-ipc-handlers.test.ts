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

    expect(mock.ipcMain.handle).toHaveBeenCalledWith('setup:getStatus', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('setup:complete', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('health:get', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('jobs:create', expect.any(Function));

    dispose();

    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('setup:getStatus');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('setup:complete');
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

  it('validates setup completion before calling the setup service', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const handler = mock.handlers.get('setup:complete');
    const envelope = await handler?.(
      {},
      {
        dataDirectoryConfirmed: false,
        locale: 'ru',
        providerMode: 'skip',
      },
    );

    expect(envelope).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: 'validation',
        fieldErrors: expect.arrayContaining([
          expect.objectContaining({ path: 'dataDirectoryConfirmed' }),
        ]),
      }),
    });
    expect(services.setup.complete).not.toHaveBeenCalled();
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
        providers: { configured: true, count: 1, enabledCount: 1 },
        models: { chatConfigured: true, chatCount: 1 },
        embeddings: { configured: true, count: 1 },
        vision: { available: true, count: 1 },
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
    setup: {
      complete: vi.fn(),
      getStatus: vi.fn().mockResolvedValue({
        configured: false,
        locale: 'ru',
        dataDirectory: 'F:\\mock\\data',
        databasePath: 'F:\\mock\\data\\infinity.sqlite',
        providers: { configured: false, count: 0, enabledCount: 0 },
        models: { chatConfigured: false, chatCount: 0 },
        embeddings: { configured: false, count: 0 },
        vision: { available: false, count: 0 },
      }),
    },
    sessions: {
      create: vi.fn(),
      get: vi.fn(),
      list: vi.fn(),
    },
  };
}
