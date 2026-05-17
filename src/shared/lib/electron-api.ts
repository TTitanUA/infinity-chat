export type AppInfo = {
  readonly name: string;
  readonly version: string;
  readonly platform: string;
};

export type ElectronBridge = {
  readonly ping: () => Promise<'pong'>;
  readonly getAppInfo: () => Promise<AppInfo>;
};
