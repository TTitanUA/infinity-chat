import { extname } from 'node:path';
import type { FileFilter } from 'electron';

export type SupportedFileKind = 'rag-text' | 'image-attachment';

export type SupportedFileType = {
  readonly extension: string;
  readonly kind: SupportedFileKind;
  readonly mimeType: string;
  readonly maxSizeBytes: number;
};

const supportedTypes = new Map<string, SupportedFileType>([
  [
    '.txt',
    { extension: 'txt', kind: 'rag-text', mimeType: 'text/plain', maxSizeBytes: 5 * 1024 * 1024 },
  ],
  [
    '.md',
    { extension: 'md', kind: 'rag-text', mimeType: 'text/markdown', maxSizeBytes: 5 * 1024 * 1024 },
  ],
  [
    '.jpg',
    {
      extension: 'jpg',
      kind: 'image-attachment',
      mimeType: 'image/jpeg',
      maxSizeBytes: 20 * 1024 * 1024,
    },
  ],
  [
    '.jpeg',
    {
      extension: 'jpeg',
      kind: 'image-attachment',
      mimeType: 'image/jpeg',
      maxSizeBytes: 20 * 1024 * 1024,
    },
  ],
  [
    '.png',
    {
      extension: 'png',
      kind: 'image-attachment',
      mimeType: 'image/png',
      maxSizeBytes: 20 * 1024 * 1024,
    },
  ],
  [
    '.webp',
    {
      extension: 'webp',
      kind: 'image-attachment',
      mimeType: 'image/webp',
      maxSizeBytes: 20 * 1024 * 1024,
    },
  ],
  [
    '.gif',
    {
      extension: 'gif',
      kind: 'image-attachment',
      mimeType: 'image/gif',
      maxSizeBytes: 20 * 1024 * 1024,
    },
  ],
]);

export function classifySelectedFile(filePath: string): SupportedFileType | null {
  return supportedTypes.get(extname(filePath).toLowerCase()) ?? null;
}

export function getOpenDialogFilters(): FileFilter[] {
  return [
    {
      name: 'Поддерживаемые файлы',
      extensions: ['txt', 'md', 'jpg', 'jpeg', 'png', 'webp', 'gif'],
    },
    { name: 'Текст для RAG', extensions: ['txt', 'md'] },
    { name: 'Изображения', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] },
  ];
}
