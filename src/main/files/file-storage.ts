import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, stat } from 'node:fs/promises';
import { basename, join, win32 } from 'node:path';

export type CopySelectedFileIntoProjectStorageInput = {
  readonly dataDir: string;
  readonly fileId: string;
  readonly projectId: string;
  readonly sourcePath: string;
};

export type StoredSelectedFile = {
  readonly filePath: string;
  readonly originalName: string;
  readonly relativePath: string;
  readonly sha256: string;
  readonly sizeBytes: number;
};

export async function copySelectedFileIntoProjectStorage(
  input: CopySelectedFileIntoProjectStorageInput,
): Promise<StoredSelectedFile> {
  const originalName = basename(input.sourcePath);
  const safeOriginalName = sanitizePathSegment(originalName);
  const projectId = sanitizePathSegment(input.projectId);
  const fileId = sanitizePathSegment(input.fileId);
  const directoryPath = join(input.dataDir, 'files', projectId, fileId);
  const filePath = join(directoryPath, safeOriginalName);

  await mkdir(directoryPath, { recursive: true });
  await copyFile(input.sourcePath, filePath);

  const [sha256, fileStats] = await Promise.all([computeSha256(filePath), stat(filePath)]);

  return {
    filePath,
    originalName,
    relativePath: win32.join('files', projectId, fileId, safeOriginalName),
    sha256,
    sizeBytes: fileStats.size,
  };
}

function sanitizePathSegment(value: string): string {
  const sanitized = value
    .replace(/[^ a-zA-Z0-9._-]/gu, '_')
    .replace(/\.\.+/gu, '.')
    .trim();

  if (sanitized.length === 0 || sanitized === '.' || sanitized === '..') {
    return 'file';
  }

  return sanitized;
}

async function computeSha256(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  const stream = createReadStream(filePath);

  for await (const chunk of stream) {
    hash.update(chunk);
  }

  return hash.digest('hex');
}
