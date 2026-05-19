// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { detectSupportedFileKind, inferMimeType } from '@main/files/file-types';

describe('file type detection', () => {
  it('classifies supported text files as RAG text', () => {
    expect(detectSupportedFileKind('notes.md', 'text/markdown')).toBe('rag-text');
    expect(detectSupportedFileKind('notes.MD', 'text/x-markdown')).toBe('rag-text');
    expect(detectSupportedFileKind('transcript.txt', 'text/plain')).toBe('rag-text');
    expect(detectSupportedFileKind('transcript.txt')).toBe('rag-text');
  });

  it('classifies supported images as image attachments', () => {
    expect(detectSupportedFileKind('photo.jpg', 'image/jpeg')).toBe('image-attachment');
    expect(detectSupportedFileKind('photo.jpeg', 'image/jpeg')).toBe('image-attachment');
    expect(detectSupportedFileKind('diagram.png', 'image/png')).toBe('image-attachment');
    expect(detectSupportedFileKind('preview.webp', 'image/webp')).toBe('image-attachment');
    expect(detectSupportedFileKind('animation.gif', 'image/gif')).toBe('image-attachment');
  });

  it('rejects unsupported or contradictory extension and MIME combinations', () => {
    expect(detectSupportedFileKind('archive.zip', 'text/plain')).toBeNull();
    expect(detectSupportedFileKind('notes.md', 'application/zip')).toBeNull();
    expect(detectSupportedFileKind('photo.png', 'text/plain')).toBeNull();
  });

  it('infers stable MIME types from supported extensions', () => {
    expect(inferMimeType('notes.md')).toBe('text/markdown');
    expect(inferMimeType('notes.txt')).toBe('text/plain');
    expect(inferMimeType('photo.jpeg')).toBe('image/jpeg');
    expect(inferMimeType('photo.png')).toBe('image/png');
    expect(inferMimeType('archive.zip')).toBe('application/octet-stream');
  });
});
