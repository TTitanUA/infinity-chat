import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('ProjectWorkspace CSS', () => {
  it('keeps the Story workspace flush with the AppShell body row', () => {
    const css = readFileSync(
      resolve(process.cwd(), 'packages/web/src/features/projects/ProjectWorkspace.module.css'),
      'utf8',
    );
    const storyWorkspaceBlocks = [...css.matchAll(/\.storyWorkspace\s*\{(?<body>[^}]*)\}/gu)].map(
      (match) => match.groups?.body ?? '',
    );

    expect(storyWorkspaceBlocks.length).toBeGreaterThan(0);

    for (const block of storyWorkspaceBlocks) {
      expect(block).not.toContain('padding: var(--top-bar-height)');
      expect(block).not.toContain('padding-top: var(--top-bar-height)');
    }
  });
});
