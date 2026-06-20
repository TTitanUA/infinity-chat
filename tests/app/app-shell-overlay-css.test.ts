import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const appShellCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/app/shell/AppShell.module.css'),
  'utf8',
);

function getRuleBody(selector: string): string {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`${escapedSelector}\\s*{(?<body>[^}]*)}`, 's').exec(appShellCss);

  return match?.groups?.body ?? '';
}

describe('AppShell overlay layering', () => {
  it('keeps the global overlay host above positioned workspace canvases', () => {
    const overlayHostRule = getRuleBody('.overlayHost');
    const zIndexMatch = /(?:^|\n)\s*z-index:\s*(?<zIndex>\d+);/.exec(overlayHostRule);

    expect(overlayHostRule).toMatch(/(?:^|\n)\s*position:\s*fixed;/);
    expect(zIndexMatch?.groups?.zIndex).toBeDefined();
    expect(Number(zIndexMatch?.groups?.zIndex)).toBeGreaterThan(20);
  });
});
