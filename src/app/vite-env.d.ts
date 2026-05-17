/// <reference types="vite/client" />

import type { ElectronBridge } from '@shared/lib/electron-api';

declare global {
  interface Window {
    readonly infinity: ElectronBridge;
  }
}

export {};
