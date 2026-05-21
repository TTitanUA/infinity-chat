#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';

const packagedExecutablePath = resolve(process.cwd(), 'dist/win-unpacked/Infinity Chat.exe');
const playwrightCliPath = resolve(process.cwd(), 'node_modules/playwright/cli.js');

async function assertPackagedExecutableExists() {
  try {
    await access(packagedExecutablePath);
  } catch {
    throw new Error(
      `Packaged executable was not found at ${packagedExecutablePath}. Run npm run dist:win:dir first.`,
    );
  }
}

async function runPackagedE2e() {
  await assertPackagedExecutableExists();

  const command = process.execPath;
  const child = spawn(
    command,
    [
      playwrightCliPath,
      'test',
      '-c',
      'playwright.config.ts',
      'tests/e2e/packaged-v1-smoke.spec.ts',
    ],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        INFINITY_E2E_PACKAGED_EXECUTABLE_PATH: packagedExecutablePath,
      },
      stdio: 'inherit',
    },
  );

  const exitCode = await new Promise((resolveExitCode, reject) => {
    child.once('error', reject);
    child.once('close', resolveExitCode);
  });

  if (exitCode !== 0) {
    process.exit(typeof exitCode === 'number' ? exitCode : 1);
  }
}

runPackagedE2e().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
