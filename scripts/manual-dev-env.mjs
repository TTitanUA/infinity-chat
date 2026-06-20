import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

function defaultUserDataPath() {
  const localAppData = process.env.LOCALAPPDATA;

  if (localAppData && localAppData.trim().length > 0) {
    return join(localAppData, 'Infinity Chat Manual Dev');
  }

  return join(homedir(), '.infinity-chat', 'manual-dev');
}

export function buildManualDevEnv(baseEnv = process.env) {
  const postgresPort = baseEnv.INFINITY_POSTGRES_PORT ?? '17101';
  const qdrantPort = baseEnv.INFINITY_QDRANT_PORT ?? '17102';
  const fileVaultPort = baseEnv.INFINITY_FILE_VAULT_PORT ?? '17103';
  const serverHostPort = baseEnv.INFINITY_SERVER_HOST_PORT ?? '17110';
  const webPort = baseEnv.INFINITY_WEB_PORT ?? '17100';
  const userDataPath = baseEnv.INFINITY_USER_DATA_PATH ?? defaultUserDataPath();

  mkdirSync(userDataPath, { recursive: true });

  return {
    ...baseEnv,
    INFINITY_MANUAL_DEV: '1',
    INFINITY_USER_DATA_PATH: userDataPath,
    INFINITY_POSTGRES_HOST: baseEnv.INFINITY_POSTGRES_HOST ?? '127.0.0.1',
    INFINITY_POSTGRES_PORT: postgresPort,
    INFINITY_POSTGRES_DB: baseEnv.INFINITY_POSTGRES_DB ?? 'infinity_chat_manual',
    INFINITY_POSTGRES_USER: baseEnv.INFINITY_POSTGRES_USER ?? 'infinity_manual',
    INFINITY_POSTGRES_PASSWORD: baseEnv.INFINITY_POSTGRES_PASSWORD ?? 'infinity_manual_dev',
    INFINITY_QDRANT_URL: baseEnv.INFINITY_QDRANT_URL ?? `http://127.0.0.1:${qdrantPort}`,
    INFINITY_QDRANT_PORT: qdrantPort,
    INFINITY_FILE_VAULT_URL: baseEnv.INFINITY_FILE_VAULT_URL ?? `http://127.0.0.1:${fileVaultPort}`,
    INFINITY_FILE_VAULT_PORT: fileVaultPort,
    INFINITY_FILE_VAULT_TOKEN:
      baseEnv.INFINITY_FILE_VAULT_TOKEN ?? 'infinity-manual-file-vault-token',
    // Host port the dockerised @infinity/server publishes (container binds 17010).
    INFINITY_SERVER_HOST_PORT: serverHostPort,
    // Front-end dev-server port: 171xx for dev-manual (170xx is plain dev). Read
    // by both the electron-vite renderer (npm run dev) and the standalone web
    // Vite (dev:web) when launched through the manual scripts.
    INFINITY_WEB_PORT: webPort,
    // Point the thin Electron shell's SPA (and any dev:web build run with this
    // env) at the manual backend instead of the default :17010 (the dev stack).
    VITE_INFINITY_SERVER_URL:
      baseEnv.VITE_INFINITY_SERVER_URL ?? `http://localhost:${serverHostPort}`,
  };
}

export function createNpmRunCommand(scriptName, platform = process.platform) {
  if (platform === 'win32') {
    return {
      command: 'cmd.exe',
      args: ['/d', '/s', '/c', `npm run ${scriptName}`],
    };
  }

  return {
    command: 'npm',
    args: ['run', scriptName],
  };
}

export function printManualDevSummary(env, stream = process.stdout) {
  stream.write('Infinity Chat manual dev environment\n');
  stream.write(`  userData: ${env.INFINITY_USER_DATA_PATH}\n`);
  stream.write(
    `  postgres: ${env.INFINITY_POSTGRES_HOST}:${env.INFINITY_POSTGRES_PORT}/${env.INFINITY_POSTGRES_DB}\n`,
  );
  stream.write(`  qdrant: ${env.INFINITY_QDRANT_URL}\n`);
  stream.write(`  file-vault: ${env.INFINITY_FILE_VAULT_URL}\n`);
  stream.write(`  server: ${env.VITE_INFINITY_SERVER_URL} (host ${env.INFINITY_SERVER_HOST_PORT} → container 17010)\n`);
  stream.write(`  web (SPA dev): http://localhost:${env.INFINITY_WEB_PORT}\n`);
}
