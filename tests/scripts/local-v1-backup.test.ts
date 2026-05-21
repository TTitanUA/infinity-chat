// @vitest-environment node

import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  buildBackupPlan,
  createZipFromDirectory,
  parseBackupArgs,
  runBackupCommand,
  validateBackupOutputs,
} from '../../scripts/local-v1-backup.mjs';

function nextTick() {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

function createFakeChild() {
  const child = new EventEmitter() as EventEmitter & {
    kill: ReturnType<typeof vi.fn>;
    killed: boolean;
    stdout: PassThrough;
  };
  child.killed = false;
  child.kill = vi.fn(() => {
    child.killed = true;
    return true;
  });
  child.stdout = new PassThrough();

  return child;
}

function createFileStat() {
  return {
    isDirectory: () => false,
    isFile: () => true,
  };
}

function hideFileOnWindows(path: string) {
  if (process.platform !== 'win32') {
    return Promise.resolve();
  }

  return new Promise<void>((resolveHide, rejectHide) => {
    execFile('attrib', ['+h', path], (error) => {
      if (error) {
        rejectHide(error);
        return;
      }

      resolveHide();
    });
  });
}

function readZipEntryNames(buffer: Buffer) {
  const names: string[] = [];
  let offset = 0;

  while (offset < buffer.length) {
    const signature = buffer.readUInt32LE(offset);

    if (signature === 0x06054b50 || signature === 0x02014b50) {
      break;
    }

    expect(signature).toBe(0x04034b50);

    const compressedSize = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const nameEnd = nameStart + nameLength;

    names.push(buffer.subarray(nameStart, nameEnd).toString('utf8'));
    offset = nameEnd + extraLength + compressedSize;
  }

  return names;
}

describe('local v1 backup script', () => {
  it('parses explicit backup arguments', () => {
    expect(
      parseBackupArgs([
        '--user-data',
        'F:\\tmp\\Infinity Chat',
        '--backup-root',
        'F:\\tmp\\infinity-backups',
        '--postgres-user',
        'infinity',
        '--database',
        'infinity_chat',
        '--file-vault-volume',
        'infinity-chat-dev_infinity_file_vault_dev',
      ]),
    ).toEqual({
      backupRoot: 'F:\\tmp\\infinity-backups',
      database: 'infinity_chat',
      fileVaultVolume: 'infinity-chat-dev_infinity_file_vault_dev',
      postgresService: 'postgres',
      postgresUser: 'infinity',
      userDataPath: 'F:\\tmp\\Infinity Chat',
    });
  });

  it('requires an explicit user data path', () => {
    expect(() => parseBackupArgs([])).toThrow('Missing required --user-data');
  });

  it('builds Windows commands and an internal user data archive plan', () => {
    const backupRoot = join('tmp', 'infinity-backups', '2026-05-21T120000Z');
    const resolvedBackupRoot = resolve(backupRoot);
    const userDataPath = join('Users', 'dev', 'AppData', 'Roaming', 'Infinity Chat');

    const plan = buildBackupPlan({
      backupRoot,
      database: 'infinity_chat',
      fileVaultVolume: 'infinity-chat-dev_infinity_file_vault_dev',
      platform: 'win32',
      postgresService: 'postgres',
      postgresUser: 'infinity',
      userDataPath,
    });

    expect(plan.postgresDumpPath).toBe(join(resolvedBackupRoot, 'postgres.dump'));
    expect(plan.fileVaultArchive).toEqual({
      command: 'docker',
      args: [
        'run',
        '--rm',
        '--mount',
        'type=volume,source=infinity-chat-dev_infinity_file_vault_dev,target=/data,readonly',
        '--mount',
        `type=bind,source=${resolvedBackupRoot},target=/backup`,
        'alpine:3.20',
        'tar',
        '-czf',
        '/backup/file-vault.tar.gz',
        '-C',
        '/data',
        '.',
      ],
    });
    expect(plan.userDataArchive).toEqual({
      args: ['zip-directory', userDataPath, join(resolvedBackupRoot, 'user-data.zip')],
      command: 'node-internal',
      destinationPath: join(resolvedBackupRoot, 'user-data.zip'),
      internal: 'zip-directory',
      outputFile: 'user-data.zip',
      sourceDir: userDataPath,
    });
    expect(plan.manifestPath).toBe(join(resolvedBackupRoot, 'manifest.json'));
  });

  it('builds non-Windows user data archive commands', () => {
    const backupRoot = join('tmp', 'infinity-backups', '2026-05-21T120000Z');
    const resolvedBackupRoot = resolve(backupRoot);
    const userDataPath = join('home', 'dev', '.config', 'Infinity Chat');

    const plan = buildBackupPlan({
      backupRoot,
      database: 'infinity_chat',
      fileVaultVolume: 'infinity-chat-dev_infinity_file_vault_dev',
      platform: 'linux',
      postgresService: 'postgres',
      postgresUser: 'infinity',
      userDataPath,
    });

    expect(plan.userDataArchive).toEqual({
      command: 'tar',
      args: ['-czf', join(resolvedBackupRoot, 'user-data.tar.gz'), '-C', userDataPath, '.'],
      outputFile: 'user-data.tar.gz',
    });
  });

  it('waits for child close and stdout file stream finish before resolving', async () => {
    const child = createFakeChild();
    const output = new Writable({
      write(_chunk, _encoding, callback) {
        callback();
      },
    });
    let resolved = false;

    const result = runBackupCommand('pg_dump', ['--format=custom'], {
      createWriteStreamImpl: () => output,
      spawnImpl: () => child,
      stdoutFile: 'postgres.dump',
    }).then(() => {
      resolved = true;
    });

    child.emit('close', 0);
    await nextTick();
    expect(resolved).toBe(false);

    child.stdout.end('dump');
    await result;
    expect(resolved).toBe(true);
  });

  it('rejects and kills the child when the stdout file stream errors', async () => {
    const child = createFakeChild();
    const output = new Writable({
      write(_chunk, _encoding, callback) {
        callback();
      },
    });
    const streamError = new Error('disk full');

    const result = runBackupCommand('pg_dump', ['--format=custom'], {
      createWriteStreamImpl: () => output,
      spawnImpl: () => child,
      stdoutFile: 'postgres.dump',
    });

    output.emit('error', streamError);

    await expect(result).rejects.toThrow('disk full');
    expect(child.kill).toHaveBeenCalledTimes(1);

    child.emit('close', 0);
    await nextTick();
  });

  it('rejects when the child exits with a nonzero code', async () => {
    const child = createFakeChild();

    const result = runBackupCommand('docker', ['compose', 'exec'], {
      spawnImpl: () => child,
    });

    child.emit('close', 2);

    await expect(result).rejects.toThrow('docker compose exec failed with exit code 2');
  });

  it('archives hidden user data files with the Node zip writer', async () => {
    const root = join(tmpdir(), `infinity-backup-user-data-${randomUUID()}`);
    const archivePath = join(tmpdir(), `infinity-backup-user-data-${randomUUID()}.zip`);
    const hiddenFileName =
      process.platform === 'win32' ? 'hidden-settings.json' : '.hidden-settings';

    try {
      await mkdir(join(root, 'nested'), { recursive: true });
      await writeFile(join(root, 'settings.json'), '{}');
      await writeFile(join(root, hiddenFileName), 'hidden');
      await writeFile(join(root, 'nested', '.nested-hidden-settings'), 'nested-hidden');
      await hideFileOnWindows(join(root, hiddenFileName));

      await createZipFromDirectory(root, archivePath);

      const names = readZipEntryNames(await readFile(archivePath));

      expect(names).toEqual([hiddenFileName, 'nested/.nested-hidden-settings', 'settings.json']);
    } finally {
      await rm(root, { force: true, recursive: true });
      await rm(archivePath, { force: true });
    }
  });

  it('validates all expected backup output files', async () => {
    const plan = buildBackupPlan({
      backupRoot: join('tmp', 'infinity-backups', '2026-05-21T120000Z'),
      database: 'infinity_chat',
      fileVaultVolume: 'infinity-chat-dev_infinity_file_vault_dev',
      platform: 'win32',
      postgresService: 'postgres',
      postgresUser: 'infinity',
      userDataPath: join('Users', 'dev', 'AppData', 'Roaming', 'Infinity Chat'),
    });
    const statImpl = vi.fn(async () => createFileStat());
    const writeFileImpl = vi.fn();

    await expect(
      validateBackupOutputs(plan, {
        readdirImpl: vi.fn(),
        statImpl,
        userDataPath: join('Users', 'dev', 'AppData', 'Roaming', 'Infinity Chat'),
        writeFileImpl,
      }),
    ).resolves.toBeUndefined();

    expect(statImpl).toHaveBeenCalledWith(plan.postgresDumpPath);
    expect(statImpl).toHaveBeenCalledWith(join(plan.backupRoot, 'file-vault.tar.gz'));
    expect(statImpl).toHaveBeenCalledWith(join(plan.backupRoot, 'user-data.zip'));
    expect(writeFileImpl).not.toHaveBeenCalled();
  });

  it.each([
    ['postgres dump', 'postgres.dump', 'postgres dump'],
    ['file-vault archive', 'file-vault.tar.gz', 'file-vault archive'],
    ['user data archive', 'user-data.tar.gz', 'user data archive'],
  ])('throws when the required %s is missing', async (_label, missingFile, errorLabel) => {
    const plan = buildBackupPlan({
      backupRoot: join('tmp', 'infinity-backups', '2026-05-21T120000Z'),
      database: 'infinity_chat',
      fileVaultVolume: 'infinity-chat-dev_infinity_file_vault_dev',
      platform: 'linux',
      postgresService: 'postgres',
      postgresUser: 'infinity',
      userDataPath: join('home', 'dev', '.config', 'Infinity Chat'),
    });
    const statImpl = vi.fn(async (path: string) => {
      if (path.endsWith(missingFile)) {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      }

      return createFileStat();
    });

    await expect(
      validateBackupOutputs(plan, {
        readdirImpl: vi.fn(),
        statImpl,
        userDataPath: join('home', 'dev', '.config', 'Infinity Chat'),
        writeFileImpl: vi.fn(),
      }),
    ).rejects.toThrow(`Backup did not create required ${errorLabel}`);
  });

  it('creates an empty zip fallback for empty Windows user data when the archive is missing', async () => {
    const userDataPath = join('Users', 'dev', 'AppData', 'Roaming', 'Infinity Chat');
    const plan = buildBackupPlan({
      backupRoot: join('tmp', 'infinity-backups', '2026-05-21T120000Z'),
      database: 'infinity_chat',
      fileVaultVolume: 'infinity-chat-dev_infinity_file_vault_dev',
      platform: 'win32',
      postgresService: 'postgres',
      postgresUser: 'infinity',
      userDataPath,
    });
    const userDataZipPath = join(plan.backupRoot, 'user-data.zip');
    const statImpl = vi.fn(async (path: string) => {
      if (path === userDataZipPath) {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      }

      return createFileStat();
    });
    const writeFileImpl = vi.fn();

    await expect(
      validateBackupOutputs(plan, {
        readdirImpl: vi.fn(async () => []),
        statImpl,
        userDataPath,
        writeFileImpl,
      }),
    ).resolves.toBeUndefined();

    expect(writeFileImpl).toHaveBeenCalledWith(
      userDataZipPath,
      Buffer.from('504b0506000000000000000000000000000000000000', 'hex'),
    );
  });

  it('throws for non-empty Windows user data when the archive is missing', async () => {
    const userDataPath = join('Users', 'dev', 'AppData', 'Roaming', 'Infinity Chat');
    const plan = buildBackupPlan({
      backupRoot: join('tmp', 'infinity-backups', '2026-05-21T120000Z'),
      database: 'infinity_chat',
      fileVaultVolume: 'infinity-chat-dev_infinity_file_vault_dev',
      platform: 'win32',
      postgresService: 'postgres',
      postgresUser: 'infinity',
      userDataPath,
    });
    const userDataZipPath = join(plan.backupRoot, 'user-data.zip');
    const statImpl = vi.fn(async (path: string) => {
      if (path === userDataZipPath) {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      }

      return createFileStat();
    });

    await expect(
      validateBackupOutputs(plan, {
        readdirImpl: vi.fn(async () => ['settings.json']),
        statImpl,
        userDataPath,
        writeFileImpl: vi.fn(),
      }),
    ).rejects.toThrow('Backup did not create required user data archive');
  });
});
