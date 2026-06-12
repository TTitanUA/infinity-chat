import { spawn } from 'node:child_process';
import {
  buildManualDevEnv,
  createNpmRunCommand,
  printManualDevSummary,
} from './manual-dev-env.mjs';

const env = buildManualDevEnv();
const npmRun = createNpmRunCommand('dev');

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
