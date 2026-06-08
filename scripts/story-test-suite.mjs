import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
  app: [
    'tests/app/story-debug-display.test.ts',
    'tests/app/story-codex-drawer.test.tsx',
    'tests/app/story-codex-drawer-dialogs.test.tsx',
    'tests/app/story-codex-drawer-model.test.ts',
    'tests/app/story-character-assistant-drawer-model.test.ts',
    'tests/app/story-character-screen-model.test.ts',
    'tests/app/story-character-screen-ui.test.tsx',
    'tests/app/story-assistant-model-settings.test.ts',
    'tests/app/story-draft-assistant-quick-actions.test.tsx',
    'tests/app/story-draft-assistant-drawer-model.test.ts',
    'tests/app/story-draft-assistant-runtime.test.ts',
    'tests/app/story-draft-assistant-drawer-ui.test.tsx',
    'tests/app/story-group-screen-model.test.ts',
    'tests/app/story-group-screen-ui.test.tsx',
    'tests/app/story-location-screen-model.test.ts',
    'tests/app/story-location-screen-ui.test.tsx',
    'tests/app/story-parameters-assistant-tools.test.ts',
    'tests/app/story-profile-fields-screen-model.test.ts',
    'tests/app/story-parameters-screen-model.test.ts',
    'tests/app/story-project-hub-canvas.test.tsx',
    'tests/app/story-project-hub-css.test.ts',
    'tests/app/story-project-hub-extraction-dialog-bindings.test.ts',
    'tests/app/story-project-hub-flow-layout-model.test.ts',
    'tests/app/story-project-hub-layer-extraction-handlers.test.ts',
    'tests/app/story-project-hub-flow-renderers.test.tsx',
    'tests/app/story-project-hub-manual-create-actions.test.ts',
    'tests/app/story-project-hub-overlays.test.tsx',
    'tests/app/story-project-hub-template-screen.test.tsx',
    'tests/app/story-relation-ai-tools.test.ts',
    'tests/app/story-scene-player-role.test.ts',
    'tests/app/story-scene-screen-actor-controllers.test.tsx',
    'tests/app/story-scene-screen-content.test.tsx',
    'tests/app/story-scene-screen-model.test.ts',
    'tests/app/story-scene-screen-ui.test.tsx',
    'tests/app/story-scene-preparation-assistant-tools.test.ts',
    'tests/app/story-scene-preparation-confirmation.test.tsx',
    'tests/app/story-scene-preparation-agents.test.tsx',
    'tests/app/story-scene-preparation-model.test.ts',
    'tests/app/story-scene-preparation-references.test.tsx',
    'tests/app/story-scene-preparation-screen.test.tsx',
    'tests/app/story-session-composer.test.tsx',
    'tests/app/story-session-model.test.ts',
    'tests/app/story-session-screen.test.tsx',
    'tests/app/story-session-screen-subjective-inbox.test.tsx',
    'tests/app/story-session-screen-turn-debug.test.tsx',
    'tests/app/story-session-transcript.test.tsx',
    'tests/app/story-subjective-inbox-dialog.test.tsx',
    'tests/app/story-subjective-inbox-model.test.ts',
  ],
  shared: [
    'tests/shared/story-agentic-input.test.ts',
    'tests/shared/story-character-agents.test.ts',
    'tests/shared/story-entity-refs.test.ts',
    'tests/shared/story-parameters-settings.test.ts',
    'tests/shared/story-scene-settings.test.ts',
    'tests/shared/story-state.test.ts',
    'tests/shared/story-subjective.test.ts',
    'tests/shared/story-subjective-identity.test.ts',
  ],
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
  const root = dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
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
