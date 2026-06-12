import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createMainBackend } from '@main/backend';
import { configureRuntimeUserDataPath, getE2eOpenDialogSelection } from '@main/e2e-runtime';
import { registerIpcHandlers } from '@main/ipc/register-ipc-handlers';
import type { MainBackend } from '@main/backend';
import type { AppInfo, WindowState } from '@shared/lib/electron-api';

const currentDir = dirname(fileURLToPath(import.meta.url));
const developmentRendererPath = '/src/app/index.html';
const defaultWindowSize = {
  height: 1080,
  width: 1920,
} as const;
const minimumWindowSize = {
  height: 620,
  width: 900,
} as const;
const productionRendererPath = join(currentDir, '../renderer/src/app/index.html');
let mainBackend: MainBackend | undefined;
let disposeDomainIpcHandlers: (() => void) | undefined;
let isDisposingBackendForQuit = false;
let isQuittingAfterBackendDispose = false;

function isExpectedRendererUrl(url: string, rendererUrl: string | undefined): boolean {
  if (rendererUrl) {
    return new URL(url).origin === new URL(rendererUrl).origin;
  }

  return url === pathToFileURL(productionRendererPath).toString();
}

function openExternalHttpsUrl(url: string): void {
  if (url.startsWith('https://')) {
    void shell.openExternal(url);
  }
}

function getDevelopmentRendererUrl(rendererUrl: string): string {
  return new URL(developmentRendererPath, rendererUrl).toString();
}

function getWindowState(window: BrowserWindow): WindowState {
  return {
    isMaximized: window.isMaximized(),
  };
}

function reportShutdownError(error: unknown): void {
  console.error('Failed to dispose main backend before quit.', error);
}

function windowFromEvent(event: Electron.IpcMainInvokeEvent): BrowserWindow {
  const window = BrowserWindow.fromWebContents(event.sender);

  if (!window) {
    throw new Error('Unable to resolve BrowserWindow for IPC sender.');
  }

  return window;
}

function createMainWindow(): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: defaultWindowSize.width,
    height: defaultWindowSize.height,
    minWidth: minimumWindowSize.width,
    minHeight: minimumWindowSize.height,
    frame: false,
    show: false,
    backgroundColor: '#10141c',
    webPreferences: {
      preload: join(currentDir, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalHttpsUrl(url);

    return { action: 'deny' };
  });

  const rendererUrl = process.env.ELECTRON_RENDERER_URL;

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isExpectedRendererUrl(url, rendererUrl)) {
      return;
    }

    event.preventDefault();
    openExternalHttpsUrl(url);
  });

  if (rendererUrl) {
    void mainWindow.loadURL(getDevelopmentRendererUrl(rendererUrl));
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    void mainWindow.loadFile(productionRendererPath);
  }

  return mainWindow;
}

ipcMain.handle('app:ping', () => 'pong' as const);

ipcMain.handle('app:get-info', (): AppInfo => {
  return {
    name: app.getName(),
    version: app.getVersion(),
    platform: process.platform,
  };
});

ipcMain.handle('window:minimize', (event) => {
  windowFromEvent(event).minimize();
});

ipcMain.handle('window:toggle-maximize', (event): WindowState => {
  const window = windowFromEvent(event);

  if (window.isMaximized()) {
    window.unmaximize();
  } else {
    window.maximize();
  }

  return getWindowState(window);
});

ipcMain.handle('window:close', (event) => {
  windowFromEvent(event).close();
});

ipcMain.handle('window:get-state', (event): WindowState => {
  return getWindowState(windowFromEvent(event));
});

configureRuntimeUserDataPath(app);

app.whenReady().then(async () => {
  mainBackend = await createMainBackend({ userDataPath: app.getPath('userData') });
  disposeDomainIpcHandlers = registerIpcHandlers(ipcMain, mainBackend.services, {
    nativeFiles: {
      showOpenFileDialog: (event) => {
        const e2eSelection = getE2eOpenDialogSelection();

        if (e2eSelection !== null) {
          return Promise.resolve(e2eSelection);
        }

        return dialog.showOpenDialog(windowFromEvent(event as Electron.IpcMainInvokeEvent), {
          title: 'Выберите файл',
          properties: ['openFile', 'multiSelections'],
          filters: [
            {
              name: 'Поддерживаемые файлы',
              extensions: ['txt', 'md', 'jpg', 'jpeg', 'png', 'webp', 'gif'],
            },
            { name: 'Текст для RAG', extensions: ['txt', 'md'] },
            { name: 'Изображения', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] },
          ],
        });
      },
    },
  });
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', (event) => {
  if (isQuittingAfterBackendDispose) {
    return;
  }

  if (isDisposingBackendForQuit) {
    event.preventDefault();
    return;
  }

  if (!mainBackend) {
    return;
  }

  event.preventDefault();

  const backendToDispose = mainBackend;
  mainBackend = undefined;
  disposeDomainIpcHandlers?.();
  disposeDomainIpcHandlers = undefined;
  isDisposingBackendForQuit = true;

  void backendToDispose
    .dispose()
    .catch(reportShutdownError)
    .finally(() => {
      isDisposingBackendForQuit = false;
      isQuittingAfterBackendDispose = true;
      app.quit();
    });
});
