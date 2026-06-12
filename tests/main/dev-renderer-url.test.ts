import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => {
  const appHandlers = new Map<string, (...args: unknown[]) => unknown>();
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

  const app = {
    getPath: vi.fn(() => 'F:\\mock-user-data'),
    getName: vi.fn(() => 'Infinity Chat'),
    getVersion: vi.fn(() => '0.1.0'),
    setPath: vi.fn(),
    on: vi.fn((eventName: string, handler: (...args: unknown[]) => unknown) => {
      appHandlers.set(eventName, handler);
      return app;
    }),
    quit: vi.fn(),
    whenReady: vi.fn(() => Promise.resolve()),
  };

  return {
    BrowserWindow,
    app,
    appHandlers,
    dialog: {
      showOpenDialog: vi.fn(),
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

const backendMock = vi.hoisted(() => {
  let resolveDispose: (() => void) | undefined;
  const backend = {
    dispose: vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveDispose = resolve;
        }),
    ),
    services: {},
  };

  return {
    backend,
    createMainBackend: vi.fn(() => Promise.resolve(backend)),
    resetDispose: () => {
      resolveDispose = undefined;
      backend.dispose.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            resolveDispose = resolve;
          }),
      );
    },
    resolveDispose: () => {
      resolveDispose?.();
    },
  };
});

const ipcRegistrationMock = vi.hoisted(() => {
  const dispose = vi.fn();

  return {
    dispose,
    registerIpcHandlers: vi.fn(() => dispose),
  };
});

vi.mock('electron', () => {
  return {
    BrowserWindow: electronMock.BrowserWindow,
    app: electronMock.app,
    dialog: electronMock.dialog,
    ipcMain: electronMock.ipcMain,
    shell: electronMock.shell,
  };
});

vi.mock('@main/backend', () => {
  return {
    createMainBackend: backendMock.createMainBackend,
  };
});

vi.mock('@main/ipc/register-ipc-handlers', () => {
  return {
    registerIpcHandlers: ipcRegistrationMock.registerIpcHandlers,
  };
});

async function waitForMainStartup(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

async function flushMicrotasks(): Promise<void> {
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

describe('main process renderer loading', () => {
  const originalRendererUrl = process.env.ELECTRON_RENDERER_URL;
  const originalE2e = process.env.INFINITY_E2E;
  const originalManualDev = process.env.INFINITY_MANUAL_DEV;
  const originalUserDataPath = process.env.INFINITY_USER_DATA_PATH;

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    electronMock.appHandlers.clear();
    backendMock.resetDispose();
  });

  afterEach(() => {
    restoreEnvValue('ELECTRON_RENDERER_URL', originalRendererUrl);
    restoreEnvValue('INFINITY_E2E', originalE2e);
    restoreEnvValue('INFINITY_MANUAL_DEV', originalManualDev);
    restoreEnvValue('INFINITY_USER_DATA_PATH', originalUserDataPath);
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

  it('initializes the backend with Electron userData before creating the main window', async () => {
    process.env.ELECTRON_RENDERER_URL = 'http://127.0.0.1:5199';

    await import('../../src/main/index');
    await waitForMainStartup();

    expect(backendMock.createMainBackend).toHaveBeenCalledWith({
      userDataPath: 'F:\\mock-user-data',
    });
    expect(backendMock.createMainBackend.mock.invocationCallOrder[0]).toBeLessThan(
      electronMock.BrowserWindow.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
    );
    expect(ipcRegistrationMock.registerIpcHandlers).toHaveBeenCalledWith(
      electronMock.ipcMain,
      backendMock.backend.services,
      expect.objectContaining({
        nativeFiles: {
          showOpenFileDialog: expect.any(Function),
        },
      }),
    );
  });

  it('uses an e2e userData path override before backend initialization', async () => {
    process.env.ELECTRON_RENDERER_URL = 'http://127.0.0.1:5199';
    process.env.INFINITY_E2E = '1';
    process.env.INFINITY_USER_DATA_PATH = 'F:\\tmp\\infinity-e2e-user-data';

    await import('../../src/main/index');
    await waitForMainStartup();

    expect(electronMock.app.setPath).toHaveBeenCalledWith(
      'userData',
      'F:\\tmp\\infinity-e2e-user-data',
    );
    expect(backendMock.createMainBackend.mock.invocationCallOrder[0]).toBeGreaterThan(
      electronMock.app.setPath.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
    );
  });

  it('uses a manual dev userData path override before backend initialization', async () => {
    process.env.ELECTRON_RENDERER_URL = 'http://127.0.0.1:5199';
    process.env.INFINITY_MANUAL_DEV = '1';
    process.env.INFINITY_USER_DATA_PATH = 'F:\\tmp\\infinity-manual-user-data';

    await import('../../src/main/index');
    await waitForMainStartup();

    expect(electronMock.app.setPath).toHaveBeenCalledWith(
      'userData',
      'F:\\tmp\\infinity-manual-user-data',
    );
    expect(backendMock.createMainBackend.mock.invocationCallOrder[0]).toBeGreaterThan(
      electronMock.app.setPath.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
    );
  });

  it('prevents quit until backend disposal finishes and ignores the follow-up quit', async () => {
    process.env.ELECTRON_RENDERER_URL = 'http://127.0.0.1:5199';

    await import('../../src/main/index');
    await waitForMainStartup();

    const beforeQuit = electronMock.appHandlers.get('before-quit');
    expect(beforeQuit).toBeDefined();

    const event = { preventDefault: vi.fn() };

    beforeQuit?.(event);

    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(ipcRegistrationMock.dispose).toHaveBeenCalledTimes(1);
    expect(backendMock.backend.dispose).toHaveBeenCalledTimes(1);
    expect(electronMock.app.quit).not.toHaveBeenCalled();

    backendMock.resolveDispose();
    await flushMicrotasks();

    expect(electronMock.app.quit).toHaveBeenCalledTimes(1);

    const followUpEvent = { preventDefault: vi.fn() };

    beforeQuit?.(followUpEvent);

    expect(followUpEvent.preventDefault).not.toHaveBeenCalled();
    expect(backendMock.backend.dispose).toHaveBeenCalledTimes(1);
    expect(electronMock.app.quit).toHaveBeenCalledTimes(1);
  });
});
