import type { PostgresMigration } from './postgres-migration-runner';
import initialSchemaSql from '../../../migrations/postgres/0001_initial_schema.sql?raw';

export const postgresMigrations: readonly PostgresMigration[] = [
  {
    id: '0001_initial_schema',
    name: 'initial Postgres schema',
    sql: initialSchemaSql,
  },
];
