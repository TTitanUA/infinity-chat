import { extname } from 'node:path';
import type { FileRow } from '@main/db/schema';

export type AppFileKind = Extract<FileRow['kind'], 'rag-text' | 'image-attachment'>;

const textExtensions = new Set(['.txt', '.md']);
const textMimeTypes = new Set(['text/plain', 'text/markdown', 'text/x-markdown']);
const imageExtensions = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const imageMimeTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

function kindFromExtension(filePath: string): AppFileKind | null {
  const extension = extname(filePath).toLowerCase();

  if (textExtensions.has(extension)) {
    return 'rag-text';
  }

  if (imageExtensions.has(extension)) {
    return 'image-attachment';
  }

  return null;
}

function kindFromMimeType(mimeType: string): AppFileKind | null {
  const normalizedMimeType = mimeType.toLowerCase();

  if (textMimeTypes.has(normalizedMimeType)) {
    return 'rag-text';
  }

  if (imageMimeTypes.has(normalizedMimeType)) {
    return 'image-attachment';
  }

  return null;
}

export function detectSupportedFileKind(
  filePath: string,
  suppliedMimeType?: string,
): AppFileKind | null {
  const extensionKind = kindFromExtension(filePath);

  if (suppliedMimeType === undefined) {
    return extensionKind;
  }

  const mimeKind = kindFromMimeType(suppliedMimeType);

  return extensionKind !== null && extensionKind === mimeKind ? extensionKind : null;
}

export function inferMimeType(filePath: string): string {
  switch (extname(filePath).toLowerCase()) {
    case '.md':
      return 'text/markdown';
    case '.txt':
      return 'text/plain';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    default:
      return 'application/octet-stream';
  }
}
