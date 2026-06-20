import type { ElectronBridge } from '../../packages/shared/src/lib/electron-api';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => {
  return {
    exposeInMainWorld: vi.fn(),
    invoke: vi.fn((channel: string) => {
      if (channel === 'window:toggle-maximize' || channel === 'window:get-state') {
        return Promise.resolve({ isMaximized: false });
      }

      if (channel.startsWith('window:')) {
        return Promise.resolve(undefined);
      }

      if (channel === 'app:ping') {
        return Promise.resolve('pong');
      }

      if (channel === 'app:get-info') {
        return Promise.resolve({
          name: 'Infinity Chat',
          platform: 'win32',
          version: '0.1.0',
        });
      }

      return Promise.resolve(undefined);
    }),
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

describe('preload window controls bridge', () => {
  beforeEach(() => {
    vi.resetModules();
    electronMock.exposeInMainWorld.mockClear();
    electronMock.invoke.mockClear();
  });

  it('exposes safe window controls mapped to IPC channels', async () => {
    await import('../../src/preload/index');

    expect(electronMock.exposeInMainWorld).toHaveBeenCalledTimes(1);
    expect(electronMock.exposeInMainWorld).toHaveBeenCalledWith('infinity', expect.any(Object));

    const exposedBridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as ElectronBridge;

    await exposedBridge.windowControls.minimize();
    await exposedBridge.windowControls.toggleMaximize();
    await exposedBridge.windowControls.close();
    await exposedBridge.windowControls.getState();

    expect(electronMock.invoke).toHaveBeenNthCalledWith(1, 'window:minimize');
    expect(electronMock.invoke).toHaveBeenNthCalledWith(2, 'window:toggle-maximize');
    expect(electronMock.invoke).toHaveBeenNthCalledWith(3, 'window:close');
    expect(electronMock.invoke).toHaveBeenNthCalledWith(4, 'window:get-state');
  });
});
