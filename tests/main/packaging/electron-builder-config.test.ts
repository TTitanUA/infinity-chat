// @vitest-environment node

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

type ElectronBuilderConfig = {
  readonly appId: string;
  readonly productName: string;
  readonly directories: {
    readonly output: string;
  };
  readonly files: readonly string[];
  readonly asar: boolean;
  readonly publish?: unknown;
  readonly win: {
    readonly target: readonly (
      | string
      | {
          readonly target: string;
          readonly arch?: readonly string[];
        }
    )[];
    readonly requestedExecutionLevel: string;
    readonly signAndEditExecutable: boolean;
  };
  readonly nsis: {
    readonly oneClick: boolean;
    readonly perMachine: boolean;
    readonly allowElevation: boolean;
    readonly allowToChangeInstallationDirectory: boolean;
    readonly runAfterFinish: boolean;
  };
};

function readConfig(): ElectronBuilderConfig {
  return JSON.parse(
    readFileSync(resolve(process.cwd(), 'electron-builder.json'), 'utf8'),
  ) as ElectronBuilderConfig;
}

describe('electron-builder config', () => {
  it('packages the compiled electron-vite output as a Windows desktop app', () => {
    const config = readConfig();

    expect(config.appId).toBe('ua.ttitan.infinity-chat');
    expect(config.productName).toBe('Infinity Chat');
    expect(config.directories.output).toBe('dist');
    expect(config.asar).toBe(true);
    expect(config.publish).toBeNull();
    expect(config.files).toContain('out/**/*');
  });

  it('builds local Windows artifacts without elevated install requirements', () => {
    const config = readConfig();

    expect(config.win.requestedExecutionLevel).toBe('asInvoker');
    expect(config.win.signAndEditExecutable).toBe(false);
    expect(config.win.target).toEqual([
      { target: 'dir', arch: ['x64'] },
      { target: 'nsis', arch: ['x64'] },
    ]);
    expect(config.nsis).toMatchObject({
      allowElevation: false,
      allowToChangeInstallationDirectory: true,
      oneClick: false,
      perMachine: false,
      runAfterFinish: false,
    });
  });

  it('keeps documentation, plans, source tests and local artifacts out of packaged files', () => {
    const config = readConfig();

    expect(config.files).toEqual(
      expect.arrayContaining([
        '!00docs/**/*',
        '!00plans/**/*',
        '!tests/**/*',
        '!coverage/**/*',
        '!playwright-report/**/*',
        '!test-results/**/*',
        '!dist/**/*',
        '!backups/**/*',
        '!docker/**/*',
        '!migrations/**/*',
        '!.env',
        '!.env.*',
        '!*.local',
      ]),
    );
  });
});
