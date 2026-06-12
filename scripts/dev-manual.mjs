import { spawn } from 'node:child_process';
import { buildManualDevEnv, printManualDevSummary } from './manual-dev-env.mjs';

const env = buildManualDevEnv();
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';

printManualDevSummary(env);

const child = spawn(npmCommand, ['run', 'dev'], {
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
