// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { classifySelectedFile, getOpenDialogFilters } from '@main/files/file-types';

describe('file type classification', () => {
  it('accepts txt and markdown as RAG text files', () => {
    expect(classifySelectedFile('notes.txt')).toMatchObject({
      kind: 'rag-text',
      mimeType: 'text/plain',
    });
    expect(classifySelectedFile('plan.md')).toMatchObject({
      kind: 'rag-text',
      mimeType: 'text/markdown',
    });
  });

  it('accepts supported images as local attachments', () => {
    expect(classifySelectedFile('image.PNG')).toMatchObject({
      kind: 'image-attachment',
      mimeType: 'image/png',
    });
    expect(classifySelectedFile('animation.gif')).toMatchObject({
      kind: 'image-attachment',
      mimeType: 'image/gif',
    });
  });

  it('rejects unsupported files', () => {
    expect(classifySelectedFile('archive.zip')).toBeNull();
    expect(classifySelectedFile('document.pdf')).toBeNull();
  });

  it('exposes a compact native dialog filter set', () => {
    expect(getOpenDialogFilters()).toEqual([
      {
        name: 'Поддерживаемые файлы',
        extensions: ['txt', 'md', 'jpg', 'jpeg', 'png', 'webp', 'gif'],
      },
      { name: 'Текст для RAG', extensions: ['txt', 'md'] },
      { name: 'Изображения', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] },
    ]);
  });
});
