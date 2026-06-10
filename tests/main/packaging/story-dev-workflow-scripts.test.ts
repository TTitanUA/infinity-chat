// @vitest-environment node

import { createRequire } from 'node:module';
import { readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const packageJson = require('../../../package.json') as {
  readonly scripts: Record<string, string>;
};

type StoryTestSuiteModule = {
  readonly buildVitestArgs: (input?: {
    readonly serial?: boolean;
    readonly suite?: string;
    readonly passThrough?: readonly string[];
  }) => readonly string[];
  readonly storyTestSuites: {
    readonly all: readonly string[];
    readonly app: readonly string[];
    readonly runtime: readonly string[];
    readonly shared: readonly string[];
  };
};

type FileAuditModule = {
  readonly classifyLineCount: (lineCount: number) => string;
  readonly fileAuditThresholds: {
    readonly critical: number;
    readonly splitPlan: number;
    readonly warning: number;
  };
  readonly formatAuditMarkdown: (
    rows: readonly {
      readonly lineCount: number;
      readonly path: string;
      readonly severity: string;
    }[],
    input?: { readonly limit?: number },
  ) => string;
  readonly isStoryScopedPath: (path: string) => boolean;
};

async function importStoryTestSuite(): Promise<StoryTestSuiteModule> {
  return (await import(
    pathToFileURL(resolve(process.cwd(), 'scripts/story-test-suite.mjs')).href
  )) as StoryTestSuiteModule;
}

async function importFileAudit(): Promise<FileAuditModule> {
  return (await import(
    pathToFileURL(resolve(process.cwd(), 'scripts/file-audit.mjs')).href
  )) as FileAuditModule;
}

function listStoryTestFiles(directory: string): readonly string[] {
  return walkFiles(directory)
    .map((path) => path.replaceAll('\\', '/'))
    .filter(
      (path) =>
        /^tests\/(?:app|shared)\/story-.*\.test\.(?:ts|tsx)$/.test(path) ||
        /^tests\/main\/services\/story-.*\.test\.ts$/.test(path),
    )
    .sort();
}

function walkFiles(directory: string): readonly string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);

    return entry.isDirectory() ? walkFiles(path) : [path];
  });
}

function mockDirent(name: string, directory = false): { isDirectory: () => boolean; name: string } {
  return {
    isDirectory: () => directory,
    name,
  };
}

describe('Story development workflow scripts', () => {
  it('exposes domain-scoped Story test and audit commands', () => {
    expect(packageJson.scripts['test:story']).toBe('node scripts/story-test-suite.mjs --serial');
    expect(packageJson.scripts['test:story:serial']).toBe(
      'node scripts/story-test-suite.mjs --serial',
    );
    expect(packageJson.scripts['test:story:parallel']).toBe(
      'node scripts/story-test-suite.mjs --parallel',
    );
    expect(packageJson.scripts['test:story:runtime']).toBe(
      'node scripts/story-test-suite.mjs --suite=runtime --serial',
    );
    expect(packageJson.scripts['test:story:ui']).toBe(
      'node scripts/story-test-suite.mjs --suite=app --parallel',
    );
    expect(packageJson.scripts['test:story:shared']).toBe(
      'node scripts/story-test-suite.mjs --suite=shared --parallel',
    );
    expect(packageJson.scripts['test:story:e2e']).toBe(
      'playwright test -c playwright.config.ts tests/e2e/ai-interactive-story-smoke.spec.ts',
    );
    expect(packageJson.scripts['audit:files']).toBe('node scripts/file-audit.mjs');
    expect(packageJson.scripts['audit:story-files']).toBe('node scripts/file-audit.mjs --story');
  });

  it('builds a serialized Story vitest command from a curated domain suite by default', async () => {
    const { buildVitestArgs, storyTestSuites } = await importStoryTestSuite();

    expect([...storyTestSuites.runtime].sort()).toEqual(
      ['tests/main/story', ...listStoryTestFiles('tests/main/services')].sort(),
    );
    expect(storyTestSuites.app).toContain('tests/app/story-session-screen.test.tsx');
    expect(storyTestSuites.app).toContain(
      'tests/app/story-session-screen-subjective-inbox.test.tsx',
    );
    expect(storyTestSuites.app).toContain('tests/app/story-session-screen-turn-debug.test.tsx');
    expect(storyTestSuites.app).toContain('tests/app/story-session-composer.test.tsx');
    expect(storyTestSuites.app).toContain('tests/app/story-session-transcript.test.tsx');
    expect(storyTestSuites.app).toContain('tests/app/story-debug-display.test.ts');
    expect(storyTestSuites.app).toContain('tests/app/story-codex-drawer-dialogs.test.tsx');
    expect(storyTestSuites.app).toContain('tests/app/story-codex-drawer-model.test.ts');
    expect(storyTestSuites.app).toContain(
      'tests/app/story-character-assistant-drawer-model.test.ts',
    );
    expect(storyTestSuites.app).toContain('tests/app/story-character-assistant-drawer-ui.test.tsx');
    expect(storyTestSuites.app).toContain('tests/app/story-character-screen-model.test.ts');
    expect(storyTestSuites.app).toContain('tests/app/story-character-screen-ui.test.tsx');
    expect(storyTestSuites.app).toContain('tests/app/story-draft-assistant-quick-actions.test.tsx');
    expect(storyTestSuites.app).toContain('tests/app/story-draft-assistant-drawer-model.test.ts');
    expect(storyTestSuites.app).toContain('tests/app/story-draft-assistant-drawer-ui.test.tsx');
    expect(storyTestSuites.app).toContain('tests/app/story-group-screen-model.test.ts');
    expect(storyTestSuites.app).toContain('tests/app/story-location-screen-model.test.ts');
    expect(storyTestSuites.app).toContain('tests/app/story-parameters-screen-model.test.ts');
    expect(storyTestSuites.app).toContain(
      'tests/app/story-parameters-assistant-drawer-model.test.ts',
    );
    expect(storyTestSuites.app).toContain(
      'tests/app/story-parameters-assistant-drawer-ui.test.tsx',
    );
    expect(storyTestSuites.app).toContain('tests/app/story-relation-screen-model.test.ts');
    expect(storyTestSuites.app).toContain(
      'tests/app/story-project-hub-manual-create-actions.test.ts',
    );
    expect(storyTestSuites.app).toContain(
      'tests/app/story-project-hub-extraction-dialog-bindings.test.ts',
    );
    expect(storyTestSuites.app).toContain('tests/app/story-project-hub-flow-renderers.test.tsx');
    expect(storyTestSuites.app).toContain('tests/app/story-project-hub-canvas.test.tsx');
    expect(storyTestSuites.app).toContain('tests/app/story-project-hub-overlays.test.tsx');
    expect(storyTestSuites.app).toContain('tests/app/story-project-hub-template-screen.test.tsx');
    expect(storyTestSuites.app).toContain('tests/app/story-scene-player-role.test.ts');
    expect(storyTestSuites.app).toContain('tests/app/story-scene-screen-model.test.ts');
    expect(storyTestSuites.app).toContain('tests/app/story-scene-screen-content.test.tsx');
    expect(storyTestSuites.app).toContain('tests/app/story-scene-screen-ui.test.tsx');
    expect(storyTestSuites.app).toContain(
      'tests/app/story-scene-preparation-assistant-tools.test.ts',
    );
    expect(storyTestSuites.app).toContain('tests/app/story-scene-preparation-model.test.ts');
    expect(storyTestSuites.app).toContain('tests/app/story-scene-preparation-agents.test.tsx');
    expect(storyTestSuites.app).toContain(
      'tests/app/story-scene-preparation-confirmation.test.tsx',
    );
    expect(storyTestSuites.app).toContain('tests/app/story-scene-preparation-references.test.tsx');
    expect(storyTestSuites.app).toContain('tests/app/story-subjective-inbox-dialog.test.tsx');
    expect(storyTestSuites.app).toContain(
      'tests/app/story-scene-screen-actor-controllers.test.tsx',
    );
    expect(storyTestSuites.shared).toContain('tests/shared/story-parameters-settings.test.ts');
    expect(storyTestSuites.shared).toContain('tests/shared/story-scene-settings.test.ts');
    expect(storyTestSuites.shared).toContain('tests/shared/story-state.test.ts');
    expect([...storyTestSuites.app].sort()).toEqual(listStoryTestFiles('tests/app'));
    expect([...storyTestSuites.shared].sort()).toEqual(listStoryTestFiles('tests/shared'));

    const args = buildVitestArgs();

    expect(args[0]).toBe('run');
    expect(args).toContain('--fileParallelism=false');
    expect(args).toContain('--testTimeout=10000');
    expect(args).toEqual(expect.arrayContaining(storyTestSuites.all));
  });

  it('discovers runtime Story service tests from the services directory', async () => {
    const actualFs = await vi.importActual<typeof import('node:fs')>('node:fs');

    vi.doMock('node:fs', () => ({
      ...actualFs,
      readdirSync: (directory: unknown, options?: unknown) => {
        const normalizedDirectory = String(directory).replaceAll('\\', '/');

        if (normalizedDirectory.endsWith('/tests/main/services')) {
          return [
            mockDirent('story-fresh-runtime.test.ts'),
            mockDirent('story-runtime-service.test-utils.ts'),
            mockDirent('unrelated-service.test.ts'),
          ];
        }

        if (
          normalizedDirectory.endsWith('/tests/app') ||
          normalizedDirectory.endsWith('/tests/shared')
        ) {
          return [];
        }

        return actualFs.readdirSync(directory as never, options as never);
      },
    }));

    try {
      const imported = (await import(
        `${pathToFileURL(resolve(process.cwd(), 'scripts/story-test-suite.mjs')).href}?runtime-discovery`
      )) as StoryTestSuiteModule;

      expect(imported.storyTestSuites.runtime).toEqual([
        'tests/main/story',
        'tests/main/services/story-fresh-runtime.test.ts',
      ]);
    } finally {
      vi.doUnmock('node:fs');
      vi.resetModules();
    }
  });

  it('can opt into parallel Story test execution for lightweight suites', async () => {
    const { buildVitestArgs } = await importStoryTestSuite();

    expect(buildVitestArgs({ serial: true })).toContain('--fileParallelism=false');
    expect(buildVitestArgs({ serial: false })).not.toContain('--fileParallelism=false');
    expect(buildVitestArgs({ suite: 'app' })).toEqual(
      expect.arrayContaining([
        'run',
        '--fileParallelism=false',
        'tests/app/story-session-screen.test.tsx',
      ]),
    );
    expect(buildVitestArgs({ passThrough: ['-t', 'debug'] }).slice(-2)).toEqual(['-t', 'debug']);
  });

  it('classifies oversized files and recognizes Story-owned paths', async () => {
    const { classifyLineCount, fileAuditThresholds, formatAuditMarkdown, isStoryScopedPath } =
      await importFileAudit();

    expect(classifyLineCount(fileAuditThresholds.warning - 1)).toBe('ok');
    expect(classifyLineCount(fileAuditThresholds.warning)).toBe('warning');
    expect(classifyLineCount(fileAuditThresholds.splitPlan)).toBe('split-plan');
    expect(classifyLineCount(fileAuditThresholds.critical)).toBe('critical');

    expect(isStoryScopedPath('src/features/story/StorySessionScreen.tsx')).toBe(true);
    expect(isStoryScopedPath('src/main/services/story-runtime-service.ts')).toBe(true);
    expect(isStoryScopedPath('tests/shared/story-state.test.ts')).toBe(true);
    expect(isStoryScopedPath('src/features/chat/ChatScreen.tsx')).toBe(false);

    expect(
      formatAuditMarkdown(
        [
          {
            lineCount: fileAuditThresholds.critical,
            path: 'src/features/story/StoryProjectHub.tsx',
            severity: 'critical',
          },
        ],
        { limit: 1 },
      ),
    ).toContain('| critical | 2000 | src/features/story/StoryProjectHub.tsx |');
  });
});
