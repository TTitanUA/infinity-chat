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

  return {
    BrowserWindow,
    app: {
      getName: vi.fn(() => 'Infinity Chat'),
      getVersion: vi.fn(() => '0.1.0'),
      on: vi.fn(),
      quit: vi.fn(),
      whenReady: vi.fn(() => Promise.resolve()),
    },
    ipcMain: {
      handle: vi.fn(),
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

describe('main process renderer loading', () => {
  const originalRendererUrl = process.env.ELECTRON_RENDERER_URL;

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  afterEach(() => {
    process.env.ELECTRON_RENDERER_URL = originalRendererUrl;
  });

  it('loads the nested renderer HTML entry in development', async () => {
    process.env.ELECTRON_RENDERER_URL = 'http://127.0.0.1:5199';

    await import('../../src/main/index');
    await Promise.resolve();

    expect(electronMock.windowInstance.loadURL).toHaveBeenCalledWith(
      'http://127.0.0.1:5199/src/app/index.html',
    );
    expect(electronMock.windowInstance.loadFile).not.toHaveBeenCalled();
  });

  it('creates the main window at full HD with full HD as its minimum size', async () => {
    process.env.ELECTRON_RENDERER_URL = 'http://127.0.0.1:5199';

    await import('../../src/main/index');
    await Promise.resolve();

    expect(electronMock.BrowserWindow).toHaveBeenCalledWith(
      expect.objectContaining({
        height: 1080,
        minHeight: 1080,
        minWidth: 1920,
        width: 1920,
      }),
    );
  });

  it('opens detached devtools in development', async () => {
    process.env.ELECTRON_RENDERER_URL = 'http://127.0.0.1:5199';

    await import('../../src/main/index');
    await Promise.resolve();

    expect(electronMock.windowInstance.webContents.openDevTools).toHaveBeenCalledWith({
      mode: 'detach',
    });
  });
});
