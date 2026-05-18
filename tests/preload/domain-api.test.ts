import type { ElectronBridge } from '../../src/shared/lib/electron-api';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => {
  return {
    exposeInMainWorld: vi.fn(),
    invoke: vi.fn(),
  };
});

vi.mock('electron', () => {
  return {
    contextBridge: {
      exposeInMainWorld: electronMock.exposeInMainWorld,
    },
    ipcRenderer: {
      invoke: electronMock.invoke,
    },
  };
});

describe('preload domain API bridge', () => {
  beforeEach(() => {
    vi.resetModules();
    electronMock.exposeInMainWorld.mockClear();
    electronMock.invoke.mockReset();
  });

  it('maps domain methods to fixed IPC channels', async () => {
    electronMock.invoke.mockResolvedValue({ ok: true, data: [] });

    await import('../../src/preload/index');

    const bridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as ElectronBridge;

    await bridge.setup.getStatus();
    await bridge.setup.complete({
      dataDirectoryConfirmed: true,
      locale: 'ru',
      providerMode: 'skip',
    });
    await bridge.projects.list();
    await bridge.projects.createChat({
      title: 'Личный ассистент',
      tags: ['работа'],
    });
    await bridge.jobs.listActive();

    expect(electronMock.invoke).toHaveBeenNthCalledWith(1, 'setup:getStatus', undefined);
    expect(electronMock.invoke).toHaveBeenNthCalledWith(2, 'setup:complete', {
      dataDirectoryConfirmed: true,
      locale: 'ru',
      providerMode: 'skip',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(3, 'projects:list', undefined);
    expect(electronMock.invoke).toHaveBeenNthCalledWith(4, 'projects:createChat', {
      title: 'Личный ассистент',
      tags: ['работа'],
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(5, 'jobs:listActive', undefined);
  });

  it('unwraps user-facing errors as InfinityApiError', async () => {
    electronMock.invoke.mockResolvedValue({
      ok: false,
      error: {
        code: 'validation',
        message: 'Некорректные данные запроса.',
      },
    });

    await import('../../src/preload/index');

    const bridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as ElectronBridge;

    await expect(bridge.jobs.update({ id: 'job-1', progress: 0.5 })).rejects.toMatchObject({
      name: 'InfinityApiError',
      userFacing: {
        code: 'validation',
      },
    });
  });

  it('does not expose raw ipcRenderer methods', async () => {
    electronMock.invoke.mockResolvedValue({ ok: true, data: [] });

    await import('../../src/preload/index');

    const bridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as Record<string, unknown>;

    expect(bridge.ipcRenderer).toBeUndefined();
    expect(bridge.invoke).toBeUndefined();
    expect(bridge.on).toBeUndefined();
  });
});
