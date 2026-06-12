import { spawn } from 'node:child_process';
import { buildManualDevEnv, printManualDevSummary } from './manual-dev-env.mjs';

const env = buildManualDevEnv();
const args = process.argv.slice(2);
const dockerCommand = process.platform === 'win32' ? 'docker.exe' : 'docker';

printManualDevSummary(env);

const child = spawn(dockerCommand, ['compose', '-f', 'docker-compose.manual.yml', ...args], {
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
