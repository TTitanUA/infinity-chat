import { contextBridge, ipcRenderer } from 'electron';
import type { ElectronBridge } from '@shared/lib/electron-api';

const bridge: ElectronBridge = {
  ping: () => ipcRenderer.invoke('app:ping'),
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  windowControls: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    getState: () => ipcRenderer.invoke('window:get-state'),
  },
};

contextBridge.exposeInMainWorld('infinity', bridge);
