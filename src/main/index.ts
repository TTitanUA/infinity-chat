import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { AppInfo, WindowState } from '@shared/lib/electron-api';

// Thin shell. The backend runs out-of-process (Docker @infinity/server); this
// process only hosts the window, loads the SPA renderer, and exposes native
// shell capabilities (window controls, app info, external-link handling). The
// SPA reaches the backend over HTTP — there is no domain IPC here.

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

app.whenReady().then(() => {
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
