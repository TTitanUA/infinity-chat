import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const dataDirectoryName = 'data';
const databaseFileName = 'infinity.sqlite';
const filesDirectoryName = 'files';
const vectorDirectoryName = 'lancedb';

export type DatabasePaths = {
  readonly dataDir: string;
  readonly dbPath: string;
  readonly filesDir: string;
  readonly vectorDir: string;
};

export function resolveDatabasePaths(userDataPath: string): DatabasePaths {
  const dataDir = join(userDataPath, dataDirectoryName);

  return {
    dataDir,
    dbPath: join(dataDir, databaseFileName),
    filesDir: join(dataDir, filesDirectoryName),
    vectorDir: join(dataDir, vectorDirectoryName),
  };
}

export async function ensureDatabasePaths(userDataPath: string): Promise<DatabasePaths> {
  const paths = resolveDatabasePaths(userDataPath);
  await mkdir(paths.dataDir, { recursive: true });
  await mkdir(paths.filesDir, { recursive: true });
  await mkdir(paths.vectorDir, { recursive: true });

  return paths;
}
