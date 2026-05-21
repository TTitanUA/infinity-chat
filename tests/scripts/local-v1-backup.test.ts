// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { buildBackupPlan, parseBackupArgs } from '../../scripts/local-v1-backup.mjs';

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

  it('builds commands for the Postgres dump, file-vault archive and user data archive', () => {
    const plan = buildBackupPlan({
      backupRoot: 'F:\\tmp\\infinity-backups\\2026-05-21T120000Z',
      database: 'infinity_chat',
      fileVaultVolume: 'infinity-chat-dev_infinity_file_vault_dev',
      postgresService: 'postgres',
      postgresUser: 'infinity',
      userDataPath: 'F:\\Users\\dev\\AppData\\Roaming\\Infinity Chat',
    });

    expect(plan.postgresDumpPath).toBe(
      'F:\\tmp\\infinity-backups\\2026-05-21T120000Z\\postgres.dump',
    );
    expect(plan.fileVaultArchive).toEqual({
      command: 'docker',
      args: [
        'run',
        '--rm',
        '--mount',
        'type=volume,source=infinity-chat-dev_infinity_file_vault_dev,target=/data,readonly',
        '--mount',
        'type=bind,source=F:\\tmp\\infinity-backups\\2026-05-21T120000Z,target=/backup',
        'alpine:3.20',
        'tar',
        '-czf',
        '/backup/file-vault.tar.gz',
        '-C',
        '/data',
        '.',
      ],
    });
    expect(plan.userDataArchive.command).toBe('powershell');
    expect(plan.userDataArchive.args).toContain('Compress-Archive');
    expect(plan.manifestPath).toBe('F:\\tmp\\infinity-backups\\2026-05-21T120000Z\\manifest.json');
  });
});
