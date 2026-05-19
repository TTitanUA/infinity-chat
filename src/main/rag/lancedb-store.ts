import * as lancedb from '@lancedb/lancedb';
import { Field, FixedSizeList, Float32, Int32, Schema, Utf8 } from 'apache-arrow';

const FILE_CHUNKS_TABLE = 'file_chunks';

export type FileChunkVectorRow = {
  readonly id: string;
  readonly fileId: string;
  readonly projectId: string;
  readonly sessionId: string | null;
  readonly chunkIndex: number;
  readonly content: string;
  readonly sourceName: string;
  readonly sha256: string;
  readonly charStart: number;
  readonly charEnd: number;
  readonly vector: readonly number[];
  readonly embeddingRuntime: string;
  readonly embeddingVersion: number;
};

export type FileChunkSearchInput = {
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly vector: readonly number[];
  readonly limit?: number;
};

export type FileChunkSearchResult = FileChunkVectorRow & {
  readonly _distance?: number;
};

export type LanceDbFileChunkStore = {
  readonly addFileChunks: (rows: readonly FileChunkVectorRow[]) => Promise<void>;
  readonly deleteFileChunks: (fileId: string) => Promise<void>;
  readonly listFileChunks: (fileId: string) => Promise<FileChunkVectorRow[]>;
  readonly searchFileChunks: (input: FileChunkSearchInput) => Promise<FileChunkSearchResult[]>;
};

export type CreateLanceDbFileChunkStoreOptions = {
  readonly vectorDir: string;
  readonly dimension: number;
};

export async function createLanceDbFileChunkStore(
  options: CreateLanceDbFileChunkStoreOptions,
): Promise<LanceDbFileChunkStore> {
  validateDimension(options.dimension);

  const connection = await lancedb.connect(options.vectorDir);
  const tableNames = await connection.tableNames();
  const schema = createFileChunksSchema(options.dimension);
  const table = tableNames.includes(FILE_CHUNKS_TABLE)
    ? await connection.openTable(FILE_CHUNKS_TABLE)
    : await connection.createEmptyTable(FILE_CHUNKS_TABLE, schema, {
        mode: 'create',
        existOk: true,
      });
  await validateTableDimension(table, options.dimension);

  async function listFileChunks(fileId: string): Promise<FileChunkVectorRow[]> {
    const rows = (await table
      .query()
      .where(`fileId = ${toSqlString(fileId)}`)
      .toArray()) as readonly unknown[];

    return rows.map(toSearchResult);
  }

  return {
    async addFileChunks(rows) {
      if (rows.length === 0) {
        return;
      }

      for (const row of rows) {
        validateVectorDimension(row.vector, options.dimension);
      }

      const fileIds = Array.from(new Set(rows.map((row) => row.fileId)));
      const existingRows = (
        await Promise.all(fileIds.map((fileId) => listFileChunks(fileId)))
      ).flat();

      try {
        for (const fileId of fileIds) {
          await table.delete(`fileId = ${toSqlString(fileId)}`);
        }

        await table.add(lancedb.makeArrowTable(rows.map(toLanceDbRecord), { schema }));
      } catch (error) {
        for (const fileId of fileIds) {
          await table.delete(`fileId = ${toSqlString(fileId)}`);
        }

        if (existingRows.length > 0) {
          await table.add(lancedb.makeArrowTable(existingRows.map(toLanceDbRecord), { schema }));
        }

        throw error;
      }
    },
    async deleteFileChunks(fileId) {
      await table.delete(`fileId = ${toSqlString(fileId)}`);
    },
    listFileChunks,
    async searchFileChunks(input) {
      validateVectorDimension(input.vector, options.dimension);

      const rows = (await table
        .vectorSearch(Array.from(input.vector))
        .column('vector')
        .where(createSearchFilter(input))
        .limit(normalizeLimit(input.limit))
        .toArray()) as readonly unknown[];

      return rows.map(toSearchResult);
    },
  };
}

function createFileChunksSchema(dimension: number): Schema {
  const stringType = new Utf8();
  const intType = new Int32();

  return new Schema([
    new Field('id', stringType, false),
    new Field('fileId', stringType, false),
    new Field('projectId', stringType, false),
    new Field('sessionId', stringType, true),
    new Field('chunkIndex', intType, false),
    new Field('content', stringType, false),
    new Field('sourceName', stringType, false),
    new Field('sha256', stringType, false),
    new Field('charStart', intType, false),
    new Field('charEnd', intType, false),
    new Field(
      'vector',
      new FixedSizeList(dimension, new Field('item', new Float32(), false)),
      false,
    ),
    new Field('embeddingRuntime', stringType, false),
    new Field('embeddingVersion', intType, false),
  ]);
}

function toLanceDbRecord(row: FileChunkVectorRow): Record<string, unknown> {
  return {
    id: row.id,
    fileId: row.fileId,
    projectId: row.projectId,
    sessionId: row.sessionId,
    chunkIndex: row.chunkIndex,
    content: row.content,
    sourceName: row.sourceName,
    sha256: row.sha256,
    charStart: row.charStart,
    charEnd: row.charEnd,
    vector: Array.from(row.vector),
    embeddingRuntime: row.embeddingRuntime,
    embeddingVersion: row.embeddingVersion,
  };
}

function createSearchFilter(input: FileChunkSearchInput): string {
  const filters = [`projectId = ${toSqlString(input.projectId)}`];

  if (input.sessionId !== undefined) {
    filters.push(
      input.sessionId === null
        ? 'sessionId IS NULL'
        : `sessionId = ${toSqlString(input.sessionId)}`,
    );
  }

  return filters.join(' AND ');
}

function toSqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function normalizeLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) {
    return 10;
  }

  return Math.min(20, Math.max(1, Math.trunc(limit)));
}

function validateDimension(dimension: number): void {
  if (!Number.isInteger(dimension) || dimension <= 0) {
    throw new RangeError('dimension must be a positive integer');
  }
}

function validateVectorDimension(vector: readonly number[], dimension: number): void {
  if (vector.length !== dimension) {
    throw new RangeError(`vector dimension must be ${dimension}`);
  }

  if (!vector.every((value) => Number.isFinite(value))) {
    throw new RangeError('vector must contain only finite numbers');
  }
}

async function validateTableDimension(table: lancedb.Table, dimension: number): Promise<void> {
  const schema = await table.schema();
  const vectorField = schema.fields.find((field) => field.name === 'vector');

  if (!isFixedSizeListType(vectorField?.type)) {
    throw new RangeError('file_chunks vector column must be a fixed-size list');
  }

  if (vectorField.type.listSize !== dimension) {
    throw new RangeError(`file_chunks vector dimension must be ${dimension}`);
  }
}

function isFixedSizeListType(value: unknown): value is { readonly listSize: number } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'listSize' in value &&
    typeof value.listSize === 'number'
  );
}

function toSearchResult(value: unknown): FileChunkSearchResult {
  if (!isRecord(value)) {
    throw new TypeError('LanceDB returned a non-object row');
  }

  const result: FileChunkVectorRow = {
    id: readString(value, 'id'),
    fileId: readString(value, 'fileId'),
    projectId: readString(value, 'projectId'),
    sessionId: readNullableString(value, 'sessionId'),
    chunkIndex: readNumber(value, 'chunkIndex'),
    content: readString(value, 'content'),
    sourceName: readString(value, 'sourceName'),
    sha256: readString(value, 'sha256'),
    charStart: readNumber(value, 'charStart'),
    charEnd: readNumber(value, 'charEnd'),
    vector: readVector(value, 'vector'),
    embeddingRuntime: readString(value, 'embeddingRuntime'),
    embeddingVersion: readNumber(value, 'embeddingVersion'),
  };
  const distance = value._distance;

  return typeof distance === 'number' ? { ...result, _distance: distance } : result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readString(row: Record<string, unknown>, key: string): string {
  const value = row[key];

  if (typeof value !== 'string') {
    throw new TypeError(`LanceDB row ${key} must be a string`);
  }

  return value;
}

function readNullableString(row: Record<string, unknown>, key: string): string | null {
  const value = row[key];

  if (value === null || typeof value === 'string') {
    return value;
  }

  throw new TypeError(`LanceDB row ${key} must be a string or null`);
}

function readNumber(row: Record<string, unknown>, key: string): number {
  const value = row[key];

  if (typeof value !== 'number') {
    throw new TypeError(`LanceDB row ${key} must be a number`);
  }

  return value;
}

function readVector(row: Record<string, unknown>, key: string): readonly number[] {
  const value = row[key];

  if (Array.isArray(value) && value.every((item) => typeof item === 'number')) {
    return value;
  }

  if (isVectorLike(value)) {
    return readVectorLike(value);
  }

  throw new TypeError(`LanceDB row ${key} must be a number vector`);
}

function isVectorLike(
  value: unknown,
): value is { readonly length: number; get(index: number): unknown } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'length' in value &&
    'get' in value &&
    typeof value.length === 'number' &&
    typeof value.get === 'function'
  );
}

function readVectorLike(value: {
  readonly length: number;
  get(index: number): unknown;
}): readonly number[] {
  const vector: number[] = [];

  for (let index = 0; index < value.length; index += 1) {
    const item = value.get(index);

    if (typeof item !== 'number') {
      throw new TypeError('LanceDB vector item must be a number');
    }

    vector.push(item);
  }

  return vector;
}
