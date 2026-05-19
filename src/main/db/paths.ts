import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const dataDirectoryName = 'data';
const legacySqliteDatabaseFileName = 'infinity.sqlite';

export type LocalDataPaths = {
  readonly dataDir: string;
};

export type DatabasePaths = LocalDataPaths;

export function resolveLocalDataPaths(userDataPath: string): LocalDataPaths {
  return {
    dataDir: join(userDataPath, dataDirectoryName),
  };
}

export function resolveLegacySqliteImportPath(userDataPath: string): string {
  return join(resolveLocalDataPaths(userDataPath).dataDir, legacySqliteDatabaseFileName);
}

export async function ensureLocalDataPaths(userDataPath: string): Promise<LocalDataPaths> {
  const paths = resolveLocalDataPaths(userDataPath);
  await mkdir(paths.dataDir, { recursive: true });

  return paths;
}
