/// <reference types="vite/client" />

import type { ElectronBridge, ShellNativeBridge } from '@shared/lib/electron-api';

declare global {
  interface Window {
    readonly infinity: ElectronBridge;
    // Present only inside the Electron thin shell (injected by the preload).
    readonly shellNative?: ShellNativeBridge;
  }
}

export {};
