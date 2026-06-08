import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(fileURLToPath(new URL('../package.json', import.meta.url)));

export const storyTestSuites = {
  runtime: [
    'tests/main/story',
    'tests/main/services/story-runtime-service.agentic-regeneration.test.ts',
    'tests/main/services/story-runtime-service.agentic.test.ts',
    'tests/main/services/story-runtime-service.canon-context.test.ts',
    'tests/main/services/story-runtime-service.choices.test.ts',
    'tests/main/services/story-runtime-service.context-canon.test.ts',
    'tests/main/services/story-runtime-service.errors-context.test.ts',
    'tests/main/services/story-runtime-service.scene-state.test.ts',
    'tests/main/services/story-runtime-service.subjective-extraction.test.ts',
    'tests/main/services/story-runtime-service.subjective-extraction-gating.test.ts',
    'tests/main/services/story-runtime-service.subjective-image-poise.test.ts',
    'tests/main/services/story-runtime-service.subjective.test.ts',
    'tests/main/services/story-runtime-service.turn-memory.test.ts',
    'tests/main/services/story-scenes-service-completion.test.ts',
    'tests/main/services/story-scenes-service.test.ts',
    'tests/main/services/story-codex-service.test.ts',
    'tests/main/services/story-character-agents-service.test.ts',
  ],
  app: discoverStoryTests('tests/app', /^tests\/app\/story-.*\.test\.(?:ts|tsx)$/),
  shared: discoverStoryTests('tests/shared', /^tests\/shared\/story-.*\.test\.ts$/),
};

storyTestSuites.all = [
  ...storyTestSuites.runtime,
  ...storyTestSuites.app,
  ...storyTestSuites.shared,
];

export function buildVitestArgs(input = {}) {
  const suite = input.suite ?? 'all';
  const selectedSuite = storyTestSuites[suite];
  const serial = input.serial ?? true;

  if (!selectedSuite) {
    throw new Error(
      `Unknown Story test suite "${suite}". Expected one of: ${Object.keys(storyTestSuites).join(
        ', ',
      )}.`,
    );
  }

  return [
    'run',
    ...(serial ? ['--fileParallelism=false'] : []),
    '--testTimeout=10000',
    ...selectedSuite,
    ...(input.passThrough ?? []),
  ];
}

export function parseStoryTestCliArgs(argv) {
  const passThroughSeparatorIndex = argv.indexOf('--');
  const ownArgs =
    passThroughSeparatorIndex === -1 ? argv : argv.slice(0, passThroughSeparatorIndex);
  const passThrough =
    passThroughSeparatorIndex === -1 ? [] : argv.slice(passThroughSeparatorIndex + 1);
  let suite = 'all';
  let serial = true;

  for (const arg of ownArgs) {
    if (arg === '--serial') {
      serial = true;
      continue;
    }

    if (arg === '--parallel') {
      serial = false;
      continue;
    }

    if (arg.startsWith('--suite=')) {
      suite = arg.slice('--suite='.length);
      continue;
    }

    throw new Error(
      `Unknown Story test option "${arg}". Use --suite=<all|runtime|app|shared>, --serial, or --parallel.`,
    );
  }

  return { passThrough, serial, suite };
}

export async function runStoryTests(input = {}) {
  const vitestBin = join(root, 'node_modules', 'vitest', 'vitest.mjs');
  const args = [vitestBin, ...buildVitestArgs(input)];
  const child = spawn(process.execPath, args, {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true,
  });

  return new Promise((resolve) => {
    child.on('exit', (code, signal) => {
      if (signal) {
        resolve(1);
        return;
      }

      resolve(code ?? 1);
    });
  });
}

function discoverStoryTests(relativeDirectory, pattern) {
  return walkFiles(join(root, relativeDirectory))
    .map((path) => relative(root, path).replaceAll('\\', '/'))
    .filter((path) => pattern.test(path))
    .sort();
}

function walkFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);

    return entry.isDirectory() ? walkFiles(path) : [path];
  });
}

function isCliEntrypoint() {
  return import.meta.url === pathToFileURL(process.argv[1]).href;
}

if (isCliEntrypoint()) {
  try {
    const exitCode = await runStoryTests(parseStoryTestCliArgs(process.argv.slice(2)));

    process.exitCode = exitCode;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
