import { spawn } from 'node:child_process';
import {
  buildManualDevEnv,
  createNpmRunCommand,
  printManualDevSummary,
} from './manual-dev-env.mjs';

// Browser SPA (dev:web) wired to the manual stack: serves on :17100 and targets
// the manual @infinity/server on :17110 (via VITE_INFINITY_SERVER_URL). Run the
// manual backend first: `npm run docker:manual:up`.
const env = buildManualDevEnv();
const npmRun = createNpmRunCommand('dev:web');

printManualDevSummary(env);

const child = spawn(npmRun.command, npmRun.args, {
  env,
  stdio: 'inherit',
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }

  process.exit(code ?? 0);
});
