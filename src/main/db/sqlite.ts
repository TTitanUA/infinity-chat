import Database from 'better-sqlite3';
import { Kysely, SqliteDialect } from 'kysely';
import type { InfinityDatabase } from './schema';

export type SqliteConnection = {
  readonly db: Kysely<InfinityDatabase>;
  readonly native: Database.Database;
  readonly databasePath: string;
};

export function openSqliteConnection(databasePath: string): SqliteConnection {
  const native = new Database(databasePath);

  native.pragma('foreign_keys = ON');
  native.pragma('journal_mode = WAL');
  native.pragma('synchronous = NORMAL');
  native.pragma('busy_timeout = 5000');

  const db = new Kysely<InfinityDatabase>({
    dialect: new SqliteDialect({
      database: native,
    }),
  });

  return {
    db,
    native,
    databasePath,
  };
}

export async function closeSqliteConnection(connection: SqliteConnection): Promise<void> {
  await connection.db.destroy();

  if (connection.native.open) {
    connection.native.close();
  }
}
