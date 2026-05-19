import { readFile } from 'node:fs/promises';

export type ParsedTextFile = {
  readonly text: string;
  readonly lineCount: number;
};

export async function parseTextFile(filePath: string): Promise<ParsedTextFile> {
  const buffer = await readFile(filePath);
  const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/u, '');

  return {
    text,
    lineCount: text.length === 0 ? 0 : text.split(/\r\n|\r|\n/u).length,
  };
}
