import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const primitivesCss = readFileSync(
  resolve(process.cwd(), 'packages/shared/src/ui/primitives.module.css'),
  'utf8',
);

describe('Shared UI primitive CSS contracts', () => {
  it('lets list row actions wrap without crushing the title and metadata column', () => {
    expect(primitivesCss).toMatch(/\.listRow\s*{[^}]*display:\s*flex;/s);
    expect(primitivesCss).toMatch(/\.listRow\s*{[^}]*flex-wrap:\s*wrap;/s);
    expect(primitivesCss).not.toMatch(
      /\.listRow\s*{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto;/s,
    );
    expect(primitivesCss).toMatch(/\.listRowBody\s*{[^}]*flex:\s*1 1 260px;/s);
    expect(primitivesCss).toMatch(/\.listRowActions\s*{[^}]*flex:\s*0 1 auto;/s);
    expect(primitivesCss).toMatch(/\.listRowActions\s*{[^}]*max-width:\s*100%;/s);
    expect(primitivesCss).toMatch(/\.listRowActions\s*{[^}]*min-width:\s*0;/s);
    expect(primitivesCss).toMatch(/\.listRowActions\s*{[^}]*flex-wrap:\s*wrap;/s);
  });
});
