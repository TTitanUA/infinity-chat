import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const VALID_COMMANDS = new Set(['tail', 'query', 'dump', 'clear']);
const VALID_FORMATS = new Set(['compact', 'jsonl']);
const RELATIVE_DURATION_PATTERN = /^(\d+)(m|h|d)$/;

export function parseDuration(value) {
  const match = RELATIVE_DURATION_PATTERN.exec(value);
  if (!match) {
    throw new Error(`Invalid duration: ${value}`);
  }

  const amount = Number(match[1]);
  const unit = match[2];
  const multiplier = unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : 86_400_000;
  return amount * multiplier;
}

export function formatCompactEntry(entry, options = {}) {
  const run = entry.run_id ? ` run=${entry.run_id}` : '';
  const line = `${new Date(entry.created_at).toISOString()} ${entry.level} ${entry.area} ${entry.event}${run} ${entry.message}`;

  if (!options.includePayload || entry.payload_json === null || entry.payload_json === undefined) {
    return line;
  }

  return `${line}\n${JSON.stringify(entry.payload_json)}`;
}

export function parseArgs(argv) {
  const [first = 'tail', ...rest] = argv;
  const hasCommand = VALID_COMMANDS.has(first);
  const command = hasCommand ? first : 'tail';
  const args = hasCommand ? rest : argv;
  const options = {
    command,
    limit: command === 'tail' ? 50 : 100,
    includePayload: false,
    format: 'compact',
  };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (arg === '--include-payload') {
      options.includePayload = true;
    } else if (arg === '--limit') {
      options.limit = parsePositiveInteger(readOptionValue(args, ++index, arg), arg);
    } else if (arg === '--level') {
      options.level = readOptionValue(args, ++index, arg);
    } else if (arg === '--area') {
      options.area = readOptionValue(args, ++index, arg);
    } else if (arg === '--run') {
      options.runId = readOptionValue(args, ++index, arg);
    } else if (arg === '--since') {
      options.since = readOptionValue(args, ++index, arg);
    } else if (arg === '--older-than') {
      options.olderThan = readOptionValue(args, ++index, arg);
    } else if (arg === '--format') {
      const format = readOptionValue(args, ++index, arg);
      if (!VALID_FORMATS.has(format)) {
        throw new Error(`Invalid --format: ${format}`);
      }
      options.format = format;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

function readOptionValue(args, index, optionName) {
  const value = args[index];
  if (!value || value.startsWith('--')) {
    throw new Error(`${optionName} requires a value`);
  }
  return value;
}

function parsePositiveInteger(value, optionName) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(`${optionName} must be a positive integer`);
  }
  return parsed;
}

function getPostgresConfig() {
  return {
    host: process.env.INFINITY_POSTGRES_HOST ?? '127.0.0.1',
    port: Number.parseInt(process.env.INFINITY_POSTGRES_PORT ?? '17001', 10),
    database: process.env.INFINITY_POSTGRES_DB ?? 'infinity_chat',
    user: process.env.INFINITY_POSTGRES_USER ?? 'infinity',
    password: process.env.INFINITY_POSTGRES_PASSWORD ?? 'infinity_dev',
  };
}

function resolveTimestampFilter(value) {
  if (RELATIVE_DURATION_PATTERN.test(value)) {
    return new Date(Date.now() - parseDuration(value)).toISOString();
  }
  return value;
}

function createPool() {
  const { Pool } = pg;
  return new Pool(getPostgresConfig());
}

async function queryEntries(options) {
  const pool = createPool();

  try {
    const where = [];
    const values = [];

    addWhere(where, values, options.level, 'level =');
    addWhere(where, values, options.area, 'area =');
    addWhere(where, values, options.runId, 'run_id =');

    if (options.since) {
      addWhere(where, values, resolveTimestampFilter(options.since), 'created_at >=');
    }
    if (options.olderThan) {
      addWhere(where, values, resolveTimestampFilter(options.olderThan), 'created_at <');
    }

    values.push(options.limit);
    const limitPlaceholder = `$${values.length}`;
    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const result = await pool.query(
      `SELECT * FROM app_journal_entries ${whereClause} ORDER BY created_at DESC LIMIT ${limitPlaceholder}`,
      values,
    );

    return result.rows;
  } finally {
    await pool.end();
  }
}

function addWhere(where, values, value, sqlPrefix) {
  if (!value) {
    return;
  }

  values.push(value);
  where.push(`${sqlPrefix} $${values.length}`);
}

async function clearEntries(options) {
  if (!options.olderThan) {
    throw new Error('clear requires --older-than');
  }

  const pool = createPool();

  try {
    const olderThan = resolveTimestampFilter(options.olderThan);
    const result = await pool.query('DELETE FROM app_journal_entries WHERE created_at < $1', [
      olderThan,
    ]);
    return result.rowCount ?? 0;
  } finally {
    await pool.end();
  }
}

function printEntries(rows, options) {
  for (const row of rows) {
    if (options.format === 'jsonl') {
      console.log(JSON.stringify(row));
    } else {
      console.log(formatCompactEntry(row, { includePayload: options.includePayload }));
    }
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.command === 'clear') {
    const deletedCount = await clearEntries(options);
    console.log(`Deleted ${deletedCount} journal entries.`);
    return;
  }

  const rows = await queryEntries(options);
  printEntries(rows, options);
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
