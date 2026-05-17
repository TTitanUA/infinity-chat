export type AppInfo = {
  readonly name: string;
  readonly version: string;
  readonly platform: string;
};

export type WindowState = {
  readonly isMaximized: boolean;
};

export type WindowControlsBridge = {
  readonly minimize: () => Promise<void>;
  readonly toggleMaximize: () => Promise<WindowState>;
  readonly close: () => Promise<void>;
  readonly getState: () => Promise<WindowState>;
};

export type ElectronBridge = {
  readonly ping: () => Promise<'pong'>;
  readonly getAppInfo: () => Promise<AppInfo>;
  readonly windowControls: WindowControlsBridge;
};
