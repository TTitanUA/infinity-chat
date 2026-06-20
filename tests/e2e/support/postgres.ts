import { randomUUID } from 'node:crypto';
import pg from 'pg';

const { Pool } = pg;

type PostgresConfig = {
  readonly database: string;
  readonly host: string;
  readonly password: string;
  readonly port: number;
  readonly user: string;
};

export type SeededMockProvider = {
  readonly chatModelId: string;
  readonly providerId: string;
};

export type E2ePostgresSchema = {
  readonly cleanup: () => Promise<void>;
  readonly pool: pg.Pool;
  readonly schemaName: string;
  readonly seedMockProvider: () => Promise<SeededMockProvider>;
  readonly waitForPendingMemoryCandidate: (input: {
    readonly content: string;
    readonly projectName: string;
  }) => Promise<{ readonly id: string }>;
};

// Qdrant — общий для всех e2e-прогонов (services.ts проверяет один инстанс на 17002), тогда как
// Postgres изолируется отдельной схемой на прогон. DROP SCHEMA чистит только PG, поэтому
// эмбеддинги, записанные приложением во время теста, оставались сиротами в общем Qdrant и копились
// от прогона к прогону. Перед сносом схемы удаляем точки по projectId именно этого прогона.
const QDRANT_COLLECTIONS = [
  'knowledge_chunks',
  'memories',
  'narrative_entities',
  'narrative_events',
  'conversation_context',
] as const;

async function purgeRunQdrantPoints(pool: pg.Pool): Promise<void> {
  let projectIds: string[] = [];

  try {
    const { rows } = await pool.query<{ id: string }>('SELECT id FROM projects');
    projectIds = rows.map((row) => row.id);
  } catch {
    // Схема могла не дойти до миграций/таблицы projects — чистить нечего.
    return;
  }

  if (projectIds.length === 0) {
    return;
  }

  const baseUrl = process.env.INFINITY_QDRANT_URL ?? 'http://127.0.0.1:17002';
  const filter = {
    should: projectIds.map((id) => ({ key: 'projectId', match: { value: id } })),
  };

  // Best-effort: сбой зачистки Qdrant не должен ронять teardown теста.
  await Promise.all(
    QDRANT_COLLECTIONS.map((collection) =>
      fetch(`${baseUrl}/collections/${collection}/points/delete?wait=true`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filter }),
      }).catch(() => undefined),
    ),
  );
}

function getConfig(): PostgresConfig {
  return {
    database: process.env.INFINITY_POSTGRES_DB ?? 'infinity_chat',
    host: process.env.INFINITY_POSTGRES_HOST ?? '127.0.0.1',
    password: process.env.INFINITY_POSTGRES_PASSWORD ?? 'infinity_dev',
    port: Number.parseInt(process.env.INFINITY_POSTGRES_PORT ?? '17001', 10),
    user: process.env.INFINITY_POSTGRES_USER ?? 'infinity',
  };
}

function createSchemaName(): string {
  return `infinity_e2e_${randomUUID().replaceAll('-', '_')}`;
}

function quoteIdentifier(identifier: string): string {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(identifier)) {
    throw new Error(`Unsafe Postgres identifier: ${identifier}`);
  }

  return `"${identifier}"`;
}

async function endPool(pool: pg.Pool): Promise<void> {
  await pool.end().catch((error: unknown) => {
    if (error instanceof Error && /end on pool more than once/i.test(error.message)) {
      return;
    }

    throw error;
  });
}

async function seedMockProvider(pool: pg.Pool): Promise<SeededMockProvider> {
  const providerId = `e2e-mock-provider-${randomUUID()}`;
  const chatModelId = `e2e-mock-chat-${randomUUID()}`;
  const timestamp = new Date().toISOString();

  await pool.query(
    `
      INSERT INTO providers (id, name, kind, base_url, enabled, settings_json, created_at, updated_at)
      VALUES ($1, 'E2E Mock Provider', 'mock', NULL, true, '{}'::jsonb, $2, $2)
    `,
    [providerId, timestamp],
  );

  await pool.query(
    `
      INSERT INTO provider_models (
        id,
        provider_id,
        name,
        provider_model_id,
        display_name,
        model_type,
        context_window,
        supports_streaming,
        supports_vision,
        supports_embeddings,
        created_at,
        updated_at
      )
      VALUES ($1, $2, 'mock-chat', 'mock-chat', 'mock-chat', 'chat', 8192, true, false, false, $3, $3)
    `,
    [chatModelId, providerId, timestamp],
  );

  await pool.query(
    `
      INSERT INTO app_settings (key, value_json, updated_at)
      VALUES
        (
          'providerModelSelections',
          jsonb_build_object(
            $1::text,
            jsonb_build_object(
              'selectedChatModelIds', jsonb_build_array($2::text),
              'selectedEmbeddingModelIds', '[]'::jsonb
            )
          ),
          $3
        )
    `,
    [providerId, chatModelId, timestamp],
  );

  return { chatModelId, providerId };
}

async function waitForPendingMemoryCandidate(
  pool: pg.Pool,
  input: {
    readonly content: string;
    readonly projectName: string;
  },
): Promise<{ readonly id: string }> {
  const timeoutMs = 10_000;
  const intervalMs = 200;
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    const result = await pool.query<{ id: string }>(
      `
        SELECT memory_candidates.id
        FROM memory_candidates
        INNER JOIN projects ON projects.id = memory_candidates.project_id
        WHERE projects.title = $1
          AND memory_candidates.content = $2
          AND memory_candidates.status = 'pending'
        ORDER BY memory_candidates.created_at DESC
        LIMIT 1
      `,
      [input.projectName, input.content],
    );
    const row = result.rows[0];

    if (row !== undefined) {
      return row;
    }

    await new Promise((resolve) => {
      setTimeout(resolve, intervalMs);
    });
  }

  throw new Error(
    `Timed out waiting for pending memory candidate "${input.content}" in project "${input.projectName}".`,
  );
}

export async function createE2ePostgresSchema(): Promise<E2ePostgresSchema> {
  const config = getConfig();
  const schemaName = createSchemaName();
  const quotedSchemaName = quoteIdentifier(schemaName);
  const adminPool = new Pool(config);
  let pool: pg.Pool | null = null;

  try {
    await adminPool.query(`CREATE SCHEMA ${quotedSchemaName}`);

    const e2ePool = new Pool({
      ...config,
      options: `-c search_path=${schemaName}`,
    });
    pool = e2ePool;

    return {
      pool: e2ePool,
      schemaName,
      cleanup: async () => {
        // До endPool: запрос идёт через e2ePool с search_path схемы прогона.
        await purgeRunQdrantPoints(e2ePool);
        await endPool(e2ePool);
        await adminPool.query(`DROP SCHEMA IF EXISTS ${quotedSchemaName} CASCADE`);
        await endPool(adminPool);
      },
      seedMockProvider: () => seedMockProvider(e2ePool),
      waitForPendingMemoryCandidate: (input) => waitForPendingMemoryCandidate(e2ePool, input),
    };
  } catch (error) {
    if (pool !== null) {
      await endPool(pool);
    }

    await adminPool.query(`DROP SCHEMA IF EXISTS ${quotedSchemaName} CASCADE`).catch(() => {
      // The original setup error is more useful than a best-effort cleanup failure.
    });
    await endPool(adminPool);
    throw error;
  }
}
