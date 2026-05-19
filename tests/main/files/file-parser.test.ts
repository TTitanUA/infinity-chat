// @vitest-environment node

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseTextFile } from '@main/files/file-parser';

describe('file parser', () => {
  it('strips UTF-8 BOM and counts mixed line endings', async () => {
    const root = join(tmpdir(), `infinity-file-parser-${crypto.randomUUID()}`);
    await mkdir(root, { recursive: true });
    const filePath = join(root, 'bom.txt');
    await writeFile(filePath, '\uFEFFfirst\r\nsecond\nthird\rfourth', 'utf8');

    try {
      await expect(parseTextFile(filePath)).resolves.toEqual({
        text: 'first\r\nsecond\nthird\rfourth',
        lineCount: 4,
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('reports empty input as empty text with zero lines', async () => {
    const root = join(tmpdir(), `infinity-file-parser-${crypto.randomUUID()}`);
    await mkdir(root, { recursive: true });
    const filePath = join(root, 'empty.txt');
    await writeFile(filePath, '');

    try {
      await expect(parseTextFile(filePath)).resolves.toEqual({
        text: '',
        lineCount: 0,
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('rejects invalid UTF-8 input', async () => {
    const root = join(tmpdir(), `infinity-file-parser-${crypto.randomUUID()}`);
    await mkdir(root, { recursive: true });
    const filePath = join(root, 'invalid.txt');
    await writeFile(filePath, Buffer.from([0xff, 0xfe, 0xfd]));

    try {
      await expect(parseTextFile(filePath)).rejects.toThrow(TypeError);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
