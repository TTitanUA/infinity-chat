type E2eRuntimeEnv = {
  readonly [key: string]: string | undefined;
  readonly INFINITY_E2E?: string;
  readonly INFINITY_E2E_FILE_PICKER_PATHS?: string;
  readonly INFINITY_MANUAL_DEV?: string;
  readonly INFINITY_USER_DATA_PATH?: string;
};

type UserDataPathApp = {
  readonly setPath: (name: 'userData', path: string) => void;
};

export type E2eOpenDialogSelection = {
  readonly canceled: boolean;
  readonly filePaths: readonly string[];
};

export function configureE2eUserDataPath(
  app: UserDataPathApp,
  env: E2eRuntimeEnv = process.env,
): void {
  if (env.INFINITY_E2E !== '1' || !env.INFINITY_USER_DATA_PATH) {
    return;
  }

  app.setPath('userData', env.INFINITY_USER_DATA_PATH);
}

export function configureRuntimeUserDataPath(
  app: UserDataPathApp,
  env: E2eRuntimeEnv = process.env,
): void {
  if (env.INFINITY_E2E !== '1' && env.INFINITY_MANUAL_DEV !== '1') {
    return;
  }

  if (!env.INFINITY_USER_DATA_PATH) {
    return;
  }

  app.setPath('userData', env.INFINITY_USER_DATA_PATH);
}

export function getE2eOpenDialogSelection(
  env: E2eRuntimeEnv = process.env,
): E2eOpenDialogSelection | null {
  if (env.INFINITY_E2E !== '1' || env.INFINITY_E2E_FILE_PICKER_PATHS === undefined) {
    return null;
  }

  const parsed: unknown = JSON.parse(env.INFINITY_E2E_FILE_PICKER_PATHS);

  if (!Array.isArray(parsed) || !parsed.every((value) => typeof value === 'string')) {
    throw new Error('INFINITY_E2E_FILE_PICKER_PATHS must be a JSON array of file paths.');
  }

  return {
    canceled: parsed.length === 0,
    filePaths: parsed,
  };
}
