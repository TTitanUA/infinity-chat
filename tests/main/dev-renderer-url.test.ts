import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => {
  const windowInstance = {
    close: vi.fn(),
    isMaximized: vi.fn(() => false),
    loadFile: vi.fn(() => Promise.resolve()),
    loadURL: vi.fn(() => Promise.resolve()),
    maximize: vi.fn(),
    minimize: vi.fn(),
    once: vi.fn((_event: string, callback: () => void) => {
      callback();
    }),
    show: vi.fn(),
    unmaximize: vi.fn(),
    webContents: {
      on: vi.fn(),
      openDevTools: vi.fn(),
      setWindowOpenHandler: vi.fn(),
    },
  };

  const BrowserWindow = vi.fn(function BrowserWindow() {
    return windowInstance;
  });
  BrowserWindow.fromWebContents = vi.fn(() => windowInstance);
  BrowserWindow.getAllWindows = vi.fn(() => []);

  const handledChannels: string[] = [];
  const app = {
    getName: vi.fn(() => 'Infinity Chat'),
    getVersion: vi.fn(() => '0.1.0'),
    on: vi.fn(() => app),
    quit: vi.fn(),
    whenReady: vi.fn(() => Promise.resolve()),
  };

  return {
    BrowserWindow,
    app,
    handledChannels,
    ipcMain: {
      handle: vi.fn((channel: string) => {
        handledChannels.push(channel);
      }),
    },
    shell: {
      openExternal: vi.fn(),
    },
    windowInstance,
  };
});

vi.mock('electron', () => {
  return {
    BrowserWindow: electronMock.BrowserWindow,
    app: electronMock.app,
    ipcMain: electronMock.ipcMain,
    shell: electronMock.shell,
  };
});

async function waitForMainStartup(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function restoreEnvValue(key: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[key];
    return;
  }

  process.env[key] = value;
}

describe('thin shell main process', () => {
  const originalRendererUrl = process.env.ELECTRON_RENDERER_URL;

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    electronMock.handledChannels.length = 0;
  });

  afterEach(() => {
    restoreEnvValue('ELECTRON_RENDERER_URL', originalRendererUrl);
  });

  it('loads the nested renderer HTML entry in development', async () => {
    process.env.ELECTRON_RENDERER_URL = 'http://127.0.0.1:5199';

    await import('../../src/main/index');
    await waitForMainStartup();

    expect(electronMock.windowInstance.loadURL).toHaveBeenCalledWith(
      'http://127.0.0.1:5199/src/app/index.html',
    );
    expect(electronMock.windowInstance.loadFile).not.toHaveBeenCalled();
  });

  it('loads the packaged renderer file when no dev server URL is set', async () => {
    delete process.env.ELECTRON_RENDERER_URL;

    await import('../../src/main/index');
    await waitForMainStartup();

    expect(electronMock.windowInstance.loadFile).toHaveBeenCalledTimes(1);
    expect(electronMock.windowInstance.loadURL).not.toHaveBeenCalled();
  });

  it('creates the main window with a Full HD default size and compact minimum size', async () => {
    process.env.ELECTRON_RENDERER_URL = 'http://127.0.0.1:5199';

    await import('../../src/main/index');
    await waitForMainStartup();

    expect(electronMock.BrowserWindow).toHaveBeenCalledWith(
      expect.objectContaining({
        height: 1080,
        minHeight: 620,
        minWidth: 900,
        width: 1920,
      }),
    );
  });

  it('opens detached devtools in development', async () => {
    process.env.ELECTRON_RENDERER_URL = 'http://127.0.0.1:5199';

    await import('../../src/main/index');
    await waitForMainStartup();

    expect(electronMock.windowInstance.webContents.openDevTools).toHaveBeenCalledWith({
      mode: 'detach',
    });
  });

  it('registers only native shell IPC channels (no domain handlers)', async () => {
    process.env.ELECTRON_RENDERER_URL = 'http://127.0.0.1:5199';

    await import('../../src/main/index');
    await waitForMainStartup();

    expect([...electronMock.handledChannels].sort()).toEqual([
      'app:get-info',
      'window:close',
      'window:get-state',
      'window:minimize',
      'window:toggle-maximize',
    ]);
  });
});
