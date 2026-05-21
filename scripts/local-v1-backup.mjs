#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { access, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const emptyZipBuffer = Buffer.from('504b0506000000000000000000000000000000000000', 'hex');
const maxZipUInt16 = 0xffff;
const maxZipUInt32 = 0xffffffff;
const utf8Flag = 0x0800;

const crc32Table = new Uint32Array(256);

for (let index = 0; index < crc32Table.length; index += 1) {
  let checksum = index;

  for (let bit = 0; bit < 8; bit += 1) {
    checksum = checksum & 1 ? 0xedb88320 ^ (checksum >>> 1) : checksum >>> 1;
  }

  crc32Table[index] = checksum >>> 0;
}

function crc32(buffer) {
  let checksum = 0xffffffff;

  for (const byte of buffer) {
    checksum = crc32Table[(checksum ^ byte) & 0xff] ^ (checksum >>> 8);
  }

  return (checksum ^ 0xffffffff) >>> 0;
}

function toDosDateTime(date) {
  const year = Math.max(date.getFullYear(), 1980);

  return {
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
  };
}

function assertZipUInt16(value, label) {
  if (value > maxZipUInt16) {
    throw new Error(`${label} exceeds the ZIP limit of ${maxZipUInt16}`);
  }
}

function assertZipUInt32(value, label) {
  if (value > maxZipUInt32) {
    throw new Error(`${label} exceeds the ZIP32 limit of ${maxZipUInt32}`);
  }
}

function createLocalFileHeader(entry) {
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(utf8Flag, 6);
  header.writeUInt16LE(0, 8);
  header.writeUInt16LE(entry.time, 10);
  header.writeUInt16LE(entry.date, 12);
  header.writeUInt32LE(entry.crc, 14);
  header.writeUInt32LE(entry.size, 18);
  header.writeUInt32LE(entry.size, 22);
  header.writeUInt16LE(entry.nameBuffer.length, 26);
  header.writeUInt16LE(0, 28);

  return header;
}

function createCentralDirectoryHeader(entry) {
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(20, 6);
  header.writeUInt16LE(utf8Flag, 8);
  header.writeUInt16LE(0, 10);
  header.writeUInt16LE(entry.time, 12);
  header.writeUInt16LE(entry.date, 14);
  header.writeUInt32LE(entry.crc, 16);
  header.writeUInt32LE(entry.size, 20);
  header.writeUInt32LE(entry.size, 24);
  header.writeUInt16LE(entry.nameBuffer.length, 28);
  header.writeUInt16LE(0, 30);
  header.writeUInt16LE(0, 32);
  header.writeUInt16LE(0, 34);
  header.writeUInt16LE(0, 36);
  header.writeUInt32LE(entry.isDirectory ? 0x10 : 0x20, 38);
  header.writeUInt32LE(entry.localHeaderOffset, 42);

  return header;
}

function createEndOfCentralDirectory({ centralDirectoryOffset, centralDirectorySize, entryCount }) {
  const header = Buffer.alloc(22);
  header.writeUInt32LE(0x06054b50, 0);
  header.writeUInt16LE(0, 4);
  header.writeUInt16LE(0, 6);
  header.writeUInt16LE(entryCount, 8);
  header.writeUInt16LE(entryCount, 10);
  header.writeUInt32LE(centralDirectorySize, 12);
  header.writeUInt32LE(centralDirectoryOffset, 16);
  header.writeUInt16LE(0, 20);

  return header;
}

async function collectZipEntries(rootPath, currentPath = rootPath, prefix = '') {
  const dirents = await readdir(currentPath, { withFileTypes: true });
  const entries = [];

  for (const dirent of dirents.toSorted((left, right) => left.name.localeCompare(right.name))) {
    const absolutePath = join(currentPath, dirent.name);
    const zipName = prefix ? `${prefix}/${dirent.name}` : dirent.name;

    if (dirent.isDirectory()) {
      const nestedEntries = await collectZipEntries(rootPath, absolutePath, zipName);

      if (nestedEntries.length === 0) {
        entries.push({ isDirectory: true, name: `${zipName}/`, path: absolutePath });
      } else {
        entries.push(...nestedEntries);
      }

      continue;
    }

    if (dirent.isFile()) {
      entries.push({ isDirectory: false, name: zipName, path: absolutePath });
    }
  }

  return entries;
}

export async function createZipFromDirectory(sourceDirectory, destinationPath) {
  const entries = await collectZipEntries(sourceDirectory);

  if (entries.length === 0) {
    await writeFile(destinationPath, emptyZipBuffer);
    return;
  }

  assertZipUInt16(entries.length, 'ZIP entry count');

  const chunks = [];
  const centralDirectoryChunks = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuffer = Buffer.from(entry.name.replaceAll('\\', '/'), 'utf8');
    const stats = await stat(entry.path);
    const { date, time } = toDosDateTime(stats.mtime);
    const content = entry.isDirectory ? Buffer.alloc(0) : await readFile(entry.path);
    const size = content.length;

    assertZipUInt16(nameBuffer.length, `ZIP entry name ${entry.name}`);
    assertZipUInt32(size, `ZIP entry ${entry.name}`);
    assertZipUInt32(offset, 'ZIP local header offset');

    const zipEntry = {
      crc: entry.isDirectory ? 0 : crc32(content),
      date,
      isDirectory: entry.isDirectory,
      localHeaderOffset: offset,
      nameBuffer,
      size,
      time,
    };
    const localHeader = createLocalFileHeader(zipEntry);

    chunks.push(localHeader, nameBuffer, content);
    offset += localHeader.length + nameBuffer.length + content.length;
    centralDirectoryChunks.push(createCentralDirectoryHeader(zipEntry), nameBuffer);
  }

  const centralDirectoryOffset = offset;
  const centralDirectorySize = centralDirectoryChunks.reduce(
    (size, chunk) => size + chunk.length,
    0,
  );

  assertZipUInt32(centralDirectoryOffset, 'ZIP central directory offset');
  assertZipUInt32(centralDirectorySize, 'ZIP central directory size');

  const endOfCentralDirectory = createEndOfCentralDirectory({
    centralDirectoryOffset,
    centralDirectorySize,
    entryCount: entries.length,
  });

  await writeFile(
    destinationPath,
    Buffer.concat([...chunks, ...centralDirectoryChunks, endOfCentralDirectory]),
  );
}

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
            command: 'node-internal',
            args: ['zip-directory', options.userDataPath, userDataZipPath],
            destinationPath: userDataZipPath,
            internal: 'zip-directory',
            outputFile: 'user-data.zip',
            sourceDir: options.userDataPath,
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

export async function runUserDataArchive(archivePlan) {
  if (archivePlan.internal === 'zip-directory') {
    await createZipFromDirectory(archivePlan.sourceDir, archivePlan.destinationPath);
    return;
  }

  await runBackupCommand(archivePlan.command, archivePlan.args);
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
  await runUserDataArchive(plan.userDataArchive);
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
