#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { access, mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const emptyZipBuffer = Buffer.from('504b0506000000000000000000000000000000000000', 'hex');

function readOption(argv, name) {
  const index = argv.indexOf(name);

  if (index === -1) {
    return undefined;
  }

  const value = argv[index + 1];

  if (!value || value.startsWith('--')) {
    throw new Error(`Missing value for ${name}`);
  }

  return value;
}

function requireOption(argv, name) {
  const value = readOption(argv, name);

  if (!value) {
    throw new Error(`Missing required ${name}`);
  }

  return value;
}

function timestampForPath(date = new Date()) {
  return date.toISOString().replaceAll(':', '').replaceAll('.', '');
}

export function parseBackupArgs(argv) {
  return {
    backupRoot:
      readOption(argv, '--backup-root') ?? join(process.cwd(), 'backups', timestampForPath()),
    database: readOption(argv, '--database') ?? process.env.INFINITY_POSTGRES_DB ?? 'infinity_chat',
    fileVaultVolume:
      readOption(argv, '--file-vault-volume') ??
      process.env.INFINITY_FILE_VAULT_VOLUME ??
      'infinity-chat-dev_infinity_file_vault_dev',
    postgresService: readOption(argv, '--postgres-service') ?? 'postgres',
    postgresUser:
      readOption(argv, '--postgres-user') ?? process.env.INFINITY_POSTGRES_USER ?? 'infinity',
    userDataPath: requireOption(argv, '--user-data'),
  };
}

export function buildBackupPlan(options) {
  const backupRoot = resolve(options.backupRoot);
  const platform = options.platform ?? process.platform;
  const fileVaultArchivePath = join(backupRoot, 'file-vault.tar.gz');
  const postgresDumpPath = join(backupRoot, 'postgres.dump');
  const userDataZipPath = join(backupRoot, 'user-data.zip');
  const userDataTarPath = join(backupRoot, 'user-data.tar.gz');
  const manifestPath = join(backupRoot, 'manifest.json');

  return {
    backupRoot,
    fileVaultArchive: {
      command: 'docker',
      args: [
        'run',
        '--rm',
        '--mount',
        `type=volume,source=${options.fileVaultVolume},target=/data,readonly`,
        '--mount',
        `type=bind,source=${backupRoot},target=/backup`,
        'alpine:3.20',
        'tar',
        '-czf',
        '/backup/file-vault.tar.gz',
        '-C',
        '/data',
        '.',
      ],
    },
    fileVaultArchivePath,
    manifestPath,
    postgresDump: {
      command: 'docker',
      args: [
        'compose',
        '-f',
        'docker-compose.dev.yml',
        'exec',
        '-T',
        options.postgresService,
        'pg_dump',
        '-U',
        options.postgresUser,
        '-d',
        options.database,
        '--format=custom',
      ],
    },
    postgresDumpPath,
    userDataArchive:
      platform === 'win32'
        ? {
            command: 'powershell',
            args: [
              '-NoProfile',
              '-Command',
              'Compress-Archive',
              '-LiteralPath',
              options.userDataPath,
              '-DestinationPath',
              userDataZipPath,
              '-Force',
            ],
            outputFile: 'user-data.zip',
          }
        : {
            command: 'tar',
            args: ['-czf', userDataTarPath, '-C', options.userDataPath, '.'],
            outputFile: 'user-data.tar.gz',
          },
  };
}

async function assertOutputFile(path, label, statImpl) {
  try {
    const stats = await statImpl(path);

    if (!stats.isFile()) {
      throw new Error(`Backup did not create required ${label}: ${path}`);
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Backup did not create required')) {
      throw error;
    }

    throw new Error(`Backup did not create required ${label}: ${path}`, { cause: error });
  }
}

export async function validateBackupOutputs(plan, options = {}) {
  const statImpl = options.statImpl ?? stat;
  const readdirImpl = options.readdirImpl ?? readdir;
  const writeFileImpl = options.writeFileImpl ?? writeFile;
  const userDataArchivePath = join(plan.backupRoot, plan.userDataArchive.outputFile);

  await assertOutputFile(plan.postgresDumpPath, 'postgres dump', statImpl);
  await assertOutputFile(plan.fileVaultArchivePath, 'file-vault archive', statImpl);

  try {
    await assertOutputFile(userDataArchivePath, 'user data archive', statImpl);
  } catch (error) {
    const canCreateEmptyWindowsZip =
      plan.userDataArchive.outputFile === 'user-data.zip' && options.userDataPath;

    if (!canCreateEmptyWindowsZip) {
      throw error;
    }

    const entries = await readdirImpl(options.userDataPath);

    if (entries.length > 0) {
      throw error;
    }

    await writeFileImpl(userDataArchivePath, emptyZipBuffer);
  }
}

export async function runBackupCommand(command, args, options = {}) {
  await new Promise((resolveRun, rejectRun) => {
    const spawnImpl = options.spawnImpl ?? spawn;
    const createWriteStreamImpl = options.createWriteStreamImpl ?? createWriteStream;
    let child;
    let childClosed = false;
    let childExitCode;
    let outputStream;
    let settled = false;
    let streamFinished = !options.stdoutFile;

    function rejectOnce(error, { killChild = false } = {}) {
      if (settled) {
        return;
      }

      settled = true;

      if (killChild && child && !child.killed && typeof child.kill === 'function') {
        child.kill();
      }

      rejectRun(error);
    }

    function maybeResolve() {
      if (settled || !childClosed || !streamFinished) {
        return;
      }

      settled = true;

      if (childExitCode === 0) {
        resolveRun();
        return;
      }

      rejectRun(
        new Error(
          `${command} ${args.join(' ')} failed with exit code ${childExitCode ?? 'unknown'}`,
        ),
      );
    }

    try {
      child = spawnImpl(command, args, {
        cwd: process.cwd(),
        stdio: options.stdoutFile ? ['ignore', 'pipe', 'inherit'] : 'inherit',
      });
    } catch (error) {
      rejectOnce(error);
      return;
    }

    child.once('error', rejectOnce);

    child.once('close', (exitCode) => {
      if (exitCode !== 0) {
        rejectOnce(
          new Error(`${command} ${args.join(' ')} failed with exit code ${exitCode ?? 'unknown'}`),
        );
        return;
      }

      childClosed = true;
      childExitCode = exitCode;
      maybeResolve();
    });

    if (options.stdoutFile) {
      outputStream = createWriteStreamImpl(options.stdoutFile);
      outputStream.once('error', (error) => {
        rejectOnce(error, { killChild: true });
      });
      outputStream.once('finish', () => {
        streamFinished = true;
        maybeResolve();
      });

      if (!child.stdout) {
        rejectOnce(new Error(`${command} did not provide stdout for file output`), {
          killChild: true,
        });
        return;
      }

      child.stdout.pipe(outputStream);
    }
  });
}

async function main() {
  const options = parseBackupArgs(process.argv.slice(2));
  const plan = buildBackupPlan(options);

  await access(options.userDataPath);
  const userDataStats = await stat(options.userDataPath);

  if (!userDataStats.isDirectory()) {
    throw new Error(`--user-data must point to a directory: ${options.userDataPath}`);
  }

  await mkdir(plan.backupRoot, { recursive: true });

  await runBackupCommand(plan.postgresDump.command, plan.postgresDump.args, {
    stdoutFile: plan.postgresDumpPath,
  });
  await runBackupCommand(plan.fileVaultArchive.command, plan.fileVaultArchive.args);
  await runBackupCommand(plan.userDataArchive.command, plan.userDataArchive.args);
  await validateBackupOutputs(plan, { userDataPath: options.userDataPath });

  await writeFile(
    plan.manifestPath,
    `${JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        database: options.database,
        fileVaultVolume: options.fileVaultVolume,
        files: ['postgres.dump', 'file-vault.tar.gz', plan.userDataArchive.outputFile],
        postgresService: options.postgresService,
        postgresUser: options.postgresUser,
        userDataPath: options.userDataPath,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );

  console.log(`Backup created at ${plan.backupRoot}`);
}

const isMainModule = process.argv[1]
  ? resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])
  : false;

if (isMainModule) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
