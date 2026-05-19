import type { SqlMigration } from './migration-runner';
import initialSchemaSql from '../../../migrations/0001_initial_schema.sql?raw';
import fileChunksSql from '../../../migrations/0002_file_chunks.sql?raw';
import activeFileIngestionJobsSql from '../../../migrations/0003_active_file_ingestion_jobs.sql?raw';

export const sqlMigrations: readonly SqlMigration[] = [
  {
    id: '0001_initial_schema',
    name: 'initial schema',
    sql: initialSchemaSql,
  },
  {
    id: '0002_file_chunks',
    name: 'file chunks',
    sql: fileChunksSql,
  },
  {
    id: '0003_active_file_ingestion_jobs',
    name: 'active file ingestion jobs',
    sql: activeFileIngestionJobsSql,
  },
];
