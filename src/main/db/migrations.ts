import type { SqlMigration } from './migration-runner';
import initialSchemaSql from '../../../migrations/0001_initial_schema.sql?raw';

export const sqlMigrations: readonly SqlMigration[] = [
  {
    id: '0001_initial_schema',
    name: 'initial schema',
    sql: initialSchemaSql,
  },
];
