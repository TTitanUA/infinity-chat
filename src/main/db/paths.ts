import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const dataDirectoryName = 'data';
const legacySqliteDatabaseFileName = 'infinity.sqlite';

export type LocalDataPaths = {
  readonly dataDir: string;
  readonly logsDir: string;
};

export function resolveLocalDataPaths(userDataPath: string): LocalDataPaths {
  const dataDir = join(userDataPath, dataDirectoryName);
  const paths = { dataDir } as LocalDataPaths;
  Object.defineProperty(paths, 'logsDir', {
    enumerable: false,
    value: join(dataDir, 'logs', 'journal'),
  });
  return paths;
}

export function resolveLegacySqliteImportPath(userDataPath: string): string {
  return join(resolveLocalDataPaths(userDataPath).dataDir, legacySqliteDatabaseFileName);
}

export async function ensureLocalDataPaths(userDataPath: string): Promise<LocalDataPaths> {
  const paths = resolveLocalDataPaths(userDataPath);
  await mkdir(paths.dataDir, { recursive: true });
  await mkdir(paths.logsDir, { recursive: true });

  return paths;
}
