import { contextBridge, ipcRenderer } from 'electron';
import type { AppInfo, ShellNativeBridge } from '@shared/lib/electron-api';

// Thin shell: the renderer is the same SPA served in the browser and talks to
// the backend over HTTP (window.infinity is built in-app). The preload exposes
// only native shell capabilities the browser cannot provide.
const shellNative: ShellNativeBridge = {
  getAppInfo: () => ipcRenderer.invoke('app:get-info') as Promise<AppInfo>,
  windowControls: {
    minimize: () => ipcRenderer.invoke('window:minimize') as Promise<void>,
    toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
    close: () => ipcRenderer.invoke('window:close') as Promise<void>,
    getState: () => ipcRenderer.invoke('window:get-state'),
  },
};

contextBridge.exposeInMainWorld('shellNative', shellNative);
