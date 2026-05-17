import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const dataDirectoryName = 'data';
const databaseFileName = 'infinity.sqlite';

export type DatabasePaths = {
  readonly dataDir: string;
  readonly dbPath: string;
};

export function resolveDatabasePaths(userDataPath: string): DatabasePaths {
  const dataDir = join(userDataPath, dataDirectoryName);

  return {
    dataDir,
    dbPath: join(dataDir, databaseFileName),
  };
}

export async function ensureDatabasePaths(userDataPath: string): Promise<DatabasePaths> {
  const paths = resolveDatabasePaths(userDataPath);
  await mkdir(paths.dataDir, { recursive: true });

  return paths;
}
