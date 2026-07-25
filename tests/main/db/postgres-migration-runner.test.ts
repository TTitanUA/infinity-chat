// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations, type PostgresMigration } from '@main/db/postgres-migration-runner';
import { createPostgresTestDb } from './postgres-test-db';

const originalFilesAndChunksSql = `ALTER TABLE files
ADD COLUMN IF NOT EXISTS storage_key text,
ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'unknown'
  CHECK (kind IN ('unknown', 'rag-text', 'image-attachment'));

CREATE TABLE IF NOT EXISTS file_chunks (
  id text PRIMARY KEY,
  file_id text NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id text REFERENCES sessions(id) ON DELETE SET NULL,
  chunk_index integer NOT NULL,
  content text NOT NULL,
  token_estimate integer NOT NULL,
  char_start integer NOT NULL,
  char_end integer NOT NULL,
  embedding_status text NOT NULL DEFAULT 'pending'
    CHECK (embedding_status IN ('pending', 'embedded', 'error')),
  vector_id text,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (file_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_file_chunks_file_index ON file_chunks(file_id, chunk_index);
CREATE INDEX IF NOT EXISTS idx_file_chunks_project ON file_chunks(project_id, file_id);
CREATE INDEX IF NOT EXISTS idx_file_chunks_search ON file_chunks USING gin(search_vector);
`;

async function seedFileChunkScopeFixture(
  fixture: Awaited<ReturnType<typeof createPostgresTestDb>>,
) {
  await fixture.pool.query(`
    INSERT INTO projects (id, type, title)
    VALUES ('project-a', 'chat', 'Project A'), ('project-b', 'chat', 'Project B')
  `);
  await fixture.pool.query(`
    INSERT INTO sessions (id, project_id, title)
    VALUES
      ('session-a', 'project-a', 'Session A'),
      ('session-b', 'project-b', 'Session B')
  `);
  await fixture.pool.query(`
    INSERT INTO files (
      id,
      project_id,
      session_id,
      original_name,
      mime_type,
      file_path,
      sha256,
      size_bytes
    )
    VALUES (
      'file-a',
      'project-a',
      'session-a',
      'note.txt',
      'text/plain',
      'vault-file-a',
      'sha',
      12
    )
  `);
}

async function expectFileChunkScopeProtection(
  fixture: Awaited<ReturnType<typeof createPostgresTestDb>>,
) {
  await expect(
    fixture.pool.query(`
      INSERT INTO file_chunks (
        id,
        file_id,
        project_id,
        session_id,
        chunk_index,
        content,
        token_estimate,
        char_start,
        char_end
      )
      VALUES (
        'chunk-wrong-project',
        'file-a',
        'project-b',
        'session-b',
        0,
        'wrong project',
        3,
        0,
        13
      )
    `),
  ).rejects.toThrow(/file_chunks\.file_id project mismatch/i);

  await expect(
    fixture.pool.query(`
      INSERT INTO file_chunks (
        id,
        file_id,
        project_id,
        session_id,
        chunk_index,
        content,
        token_estimate,
        char_start,
        char_end
      )
      VALUES (
        'chunk-wrong-session',
        'file-a',
        'project-a',
        'session-b',
        0,
        'wrong session',
        3,
        0,
        13
      )
    `),
  ).rejects.toThrow(/file_chunks\.session_id project mismatch/i);
}

describe('Postgres migration runner', () => {
  it('imports Postgres schema migrations as raw SQL', () => {
    expect(postgresMigrations).toHaveLength(48);
    expect(postgresMigrations[0]).toMatchObject({
      id: '0001_initial_schema',
      name: 'initial Postgres schema',
    });
    expect(postgresMigrations[0]?.sql).toContain('CREATE TABLE app_settings');
    expect(postgresMigrations[0]?.sql).toContain('search_vector tsvector');
    expect(postgresMigrations[0]?.sql).toContain('UNIQUE (provider_id, name)');
    expect(postgresMigrations[0]?.sql).not.toContain('provider_model_id text');
    expect(postgresMigrations[0]?.sql).not.toContain('display_name text');
    expect(postgresMigrations[2]).toMatchObject({
      id: '0003_files_and_chunks',
      name: 'files and RAG chunks',
    });
    expect(postgresMigrations[2]?.sql).toContain('CREATE TABLE IF NOT EXISTS file_chunks');
    expect(postgresMigrations[3]).toMatchObject({
      id: '0004_file_chunks_scope_integrity',
      name: 'file chunks scope integrity',
    });
    expect(postgresMigrations[3]?.sql).toContain(
      'CREATE OR REPLACE FUNCTION validate_file_chunks_project_scope',
    );
    expect(postgresMigrations[4]).toMatchObject({
      id: '0005_story_memory_foundations',
      name: 'story memory foundations',
    });
    expect(postgresMigrations[4]?.sql).toContain('CREATE TABLE IF NOT EXISTS story_entities');
    expect(postgresMigrations[4]?.sql).toContain(
      'CREATE OR REPLACE FUNCTION validate_story_relations_project_scope',
    );
    expect(postgresMigrations[5]).toMatchObject({
      id: '0006_observability_journal',
      name: 'observability journal',
    });
    expect(postgresMigrations[5]?.sql).toContain('CREATE TABLE app_journal_entries');
    expect(postgresMigrations[6]).toMatchObject({
      id: '0007_provider_model_identity',
      name: 'provider model identity and display name',
    });
    expect(postgresMigrations[6]?.sql).toContain('provider_model_id text');
    expect(postgresMigrations[7]).toMatchObject({
      id: '0008_provider_model_reranker_type',
      name: 'provider model reranker type',
    });
    expect(postgresMigrations[7]?.sql).toContain("'reranker'");
    expect(postgresMigrations[8]).toMatchObject({
      id: '0009_project_reranker_model',
      name: 'project reranker model selection',
    });
    expect(postgresMigrations[8]?.sql).toContain('reranker_model_id');
    expect(postgresMigrations[9]).toMatchObject({
      id: '0010_project_status_lifecycle',
      name: 'project status lifecycle',
    });
    expect(postgresMigrations[9]?.sql).toContain('ADD COLUMN status');
    expect(postgresMigrations[10]).toMatchObject({
      id: '0011_provider_model_tokenizer_profile',
      name: 'provider_model_tokenizer_profile',
    });
    expect(postgresMigrations[10]?.sql).toContain('tokenizer_profile_json jsonb');
    expect(postgresMigrations[11]).toMatchObject({
      id: '0012_chat_message_traces',
      name: 'chat message traces',
    });
    expect(postgresMigrations[11]?.sql).toContain('CREATE TABLE IF NOT EXISTS chat_message_traces');
    expect(postgresMigrations[11]?.sql).toContain('chat_message_traces_assistant_message_id_idx');
    expect(postgresMigrations[12]).toMatchObject({
      id: '0013_provider_model_settings',
      name: 'provider model settings',
    });
    expect(postgresMigrations[12]?.sql).toContain('settings_json jsonb');
    expect(postgresMigrations[13]).toMatchObject({
      id: '0014_story_state',
      name: 'story mechanics state',
    });
    expect(postgresMigrations[13]?.sql).toContain(
      'CREATE TABLE IF NOT EXISTS story_state_snapshots',
    );
    expect(postgresMigrations[13]?.sql).toContain('CREATE TABLE IF NOT EXISTS story_state_deltas');
    expect(postgresMigrations[14]).toMatchObject({
      id: '0015_story_character_agents',
      name: 'story character agents',
    });
    expect(postgresMigrations[14]?.sql).toContain(
      'CREATE TABLE IF NOT EXISTS story_character_agents',
    );
    expect(postgresMigrations[14]?.sql).toContain(
      'CREATE TABLE IF NOT EXISTS story_character_agent_runs',
    );
    expect(postgresMigrations[15]).toMatchObject({
      id: '0016_project_ai_chat_settings',
      name: 'project AI chat settings',
    });
    expect(postgresMigrations[15]?.sql).toContain(
      'CREATE TABLE IF NOT EXISTS project_ai_chat_settings',
    );
    expect(postgresMigrations[16]).toMatchObject({
      id: '0017_story_profile_fields',
      name: 'story profile fields',
    });
    expect(postgresMigrations[16]?.sql).toContain(
      'CREATE TABLE IF NOT EXISTS story_entity_profile_fields',
    );
    expect(postgresMigrations[17]).toMatchObject({
      id: '0018_story_entities_label_guard',
      name: 'story entities label guard',
    });
    expect(postgresMigrations[17]?.sql).toContain('table_schema = current_schema()');
    expect(postgresMigrations[18]).toMatchObject({
      id: '0019_story_entity_ref_slug',
      name: 'story entity ref slug',
    });
    expect(postgresMigrations[18]?.sql).toContain(
      'ALTER TABLE story_entities ADD COLUMN IF NOT EXISTS ref_slug text',
    );
    expect(postgresMigrations[18]?.sql).toContain('WHERE ref_slug IS NOT NULL');
    expect(postgresMigrations[19]).toMatchObject({
      id: '0020_story_entity_ref_slug_required',
      name: 'story entity ref slug required',
    });
    expect(postgresMigrations[19]?.sql).toContain('ALTER COLUMN ref_slug SET NOT NULL');
    expect(postgresMigrations[19]?.sql).toContain('story_entities_ref_slug_not_blank');
    expect(postgresMigrations[20]).toMatchObject({
      id: '0021_story_subjective_state',
      name: 'story subjective state',
    });
    expect(postgresMigrations[20]?.sql).toContain(
      'CREATE TABLE IF NOT EXISTS story_subjective_states',
    );
    expect(postgresMigrations[20]?.sql).toContain(
      'CREATE TABLE IF NOT EXISTS story_subjective_proposals',
    );
    expect(postgresMigrations[21]).toMatchObject({
      id: '0022_story_subjective_drive',
      name: 'story subjective drive kind',
    });
    expect(postgresMigrations[21]?.sql).toContain('story_subjective_states_kind_check');
    expect(postgresMigrations[21]?.sql).toContain('story_subjective_proposals_kind_check');
    expect(postgresMigrations[21]?.sql).toContain("'drive'");
    expect(postgresMigrations[22]).toMatchObject({
      id: '0023_story_profile_field_gender_scope',
      name: 'story profile field gender scope',
    });
    expect(postgresMigrations[22]?.sql).toContain('ADD COLUMN IF NOT EXISTS gender_scope');
    expect(postgresMigrations[22]?.sql).toContain(
      'story_entity_profile_fields_gender_scope_kind_check',
    );
  });

  it('applies migrations once and records them in the test schema', async () => {
    const fixture = await createPostgresTestDb();

    try {
      const firstRun = await runPostgresMigrations(fixture.pool, postgresMigrations);
      const secondRun = await runPostgresMigrations(fixture.pool, postgresMigrations);
      const migrationCount = await fixture.pool.query<{ count: string }>(
        'SELECT COUNT(*) AS count FROM schema_migrations',
      );
      const projectTables = await fixture.pool.query<{ table_name: string }>(
        `
          SELECT table_name
          FROM information_schema.tables
          WHERE table_schema = $1
            AND table_type = 'BASE TABLE'
          ORDER BY table_name
        `,
        [fixture.schemaName],
      );

      expect(firstRun.appliedMigrationIds).toEqual([
        '0001_initial_schema',
        '0002_jobs_claiming',
        '0003_files_and_chunks',
        '0004_file_chunks_scope_integrity',
        '0005_story_memory_foundations',
        '0006_observability_journal',
        '0007_provider_model_identity',
        '0008_provider_model_reranker_type',
        '0009_project_reranker_model',
        '0010_project_status_lifecycle',
        '0011_provider_model_tokenizer_profile',
        '0012_chat_message_traces',
        '0013_provider_model_settings',
        '0014_story_state',
        '0015_story_character_agents',
        '0016_project_ai_chat_settings',
        '0017_story_profile_fields',
        '0018_story_entities_label_guard',
        '0019_story_entity_ref_slug',
        '0020_story_entity_ref_slug_required',
        '0021_story_subjective_state',
        '0022_story_subjective_drive',
        '0023_story_profile_field_gender_scope',
        '0024_story_profile_field_visibility',
        '0025_story_entity_attribute_visibility',
        '0026_story_subjective_scope',
        '0027_story_entity_revisions',
        '0028_story_attribute_library',
        '0029_drop_profile_field_ai_editable',
        '0030_drop_character_agent_legacy_persona',
        '0031_story_time_spine',
        '0032_story_relations_reach',
        '0033_story_relation_history',
        '0034_memory_story_time_ordinal',
        '0035_story_attribute_default_private',
        '0036_memory_reach',
        '0037_copilot_proposals',
        '0038_story_profile_field_groups',
        '0039_story_profile_field_groups_system',
        '0040_story_relations_service_type_cleanup',
        '0041_story_attribute_library_groups',
        '0042_story_item_profile_seeds',
        '0043_story_species_magic_system_profile_seeds',
        '0044_drop_relations_summary_profile_field',
        '0045_seed_character_boundaries_field',
        '0046_drop_story_character_agents',
        '0047_story_attribute_history',
        '0048_story_subjective_preimages',
      ]);
      expect(secondRun.appliedMigrationIds).toEqual([]);
      expect(Number(migrationCount.rows[0]?.count)).toBe(48);
      expect(projectTables.rows.map((row) => row.table_name)).toEqual(
        expect.arrayContaining([
          'app_settings',
          'app_journal_entries',
          'providers',
          'provider_models',
          'projects',
          'sessions',
          'messages',
          'files',
          'file_chunks',
          'background_jobs',
          'memory_items',
          'memory_events',
          'memory_candidates',
          'summaries',
          'story_entity_kinds',
          'story_entities',
          'story_entity_profile_fields',
          'story_events',
          'story_event_entities',
          'story_relations',
          'story_state_deltas',
          'story_state_snapshots',
          'story_subjective_proposals',
          'story_subjective_states',
          'project_ai_chat_settings',
          'chat_message_traces',
          'schema_migrations',
        ]),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('adds character-only gender scope to story profile fields', async () => {
    const fixture = await createPostgresTestDb();

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      await fixture.pool.query(`
        INSERT INTO projects (id, type, title)
        VALUES ('story-profile-gender-project', 'interactive-story', 'Gender Project')
      `);
      await fixture.pool.query(`
        INSERT INTO story_entity_profile_fields (
          id,
          project_id,
          kind_id,
          key,
          label,
          field_type,
          value_format,
          storage_path
        )
        VALUES (
          'field-legacy-all',
          'story-profile-gender-project',
          'character',
          'legacy_note',
          'Legacy note',
          'short_text',
          'free_text',
          'attributes.legacy_note'
        )
      `);
      await fixture.pool.query(`
        INSERT INTO story_entity_profile_fields (
          id,
          project_id,
          kind_id,
          key,
          label,
          field_type,
          value_format,
          storage_path,
          gender_scope
        )
        VALUES (
          'field-male-character',
          'story-profile-gender-project',
          'character',
          'beard_style',
          'Beard style',
          'short_text',
          'free_text',
          'attributes.beard_style',
          'male'
        )
      `);

      const fields = await fixture.pool.query<{ gender_scope: string; key: string }>(`
        SELECT key, gender_scope
        FROM story_entity_profile_fields
        ORDER BY key
      `);

      expect(fields.rows).toEqual([
        { key: 'beard_style', gender_scope: 'male' },
        { key: 'legacy_note', gender_scope: 'all' },
      ]);
      await expect(
        fixture.pool.query(`
          INSERT INTO story_entity_profile_fields (
            id,
            project_id,
            kind_id,
            key,
            label,
            field_type,
            value_format,
            storage_path,
            gender_scope
          )
          VALUES (
            'field-location-male',
            'story-profile-gender-project',
            'location',
            'male_only_location',
            'Male only location',
            'short_text',
            'free_text',
            'attributes.male_only_location',
            'male'
          )
        `),
      ).rejects.toThrow(/story_entity_profile_fields_gender_scope_kind_check/i);
    } finally {
      await fixture.cleanup();
    }
  });

  it('adds drive to explicit story subjective kind constraints', async () => {
    const fixture = await createPostgresTestDb();

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);

      const constraints = await fixture.pool.query<{
        table_name: string;
        constraint_name: string;
        definition: string;
      }>(
        `
          SELECT
            c.relname AS table_name,
            con.conname AS constraint_name,
            pg_get_constraintdef(con.oid) AS definition
          FROM pg_constraint con
          JOIN pg_class c ON c.oid = con.conrelid
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = $1
            AND c.relname IN ('story_subjective_states', 'story_subjective_proposals')
            AND con.conname IN (
              'story_subjective_states_kind_check',
              'story_subjective_proposals_kind_check'
            )
          ORDER BY c.relname
        `,
        [fixture.schemaName],
      );

      expect(constraints.rows).toEqual([
        expect.objectContaining({
          table_name: 'story_subjective_proposals',
          constraint_name: 'story_subjective_proposals_kind_check',
          definition: expect.stringContaining("'drive'::text"),
        }),
        expect.objectContaining({
          table_name: 'story_subjective_states',
          constraint_name: 'story_subjective_states_kind_check',
          definition: expect.stringContaining("'drive'::text"),
        }),
      ]);
      await fixture.pool.query(`
        INSERT INTO projects (id, type, title)
        VALUES ('story-drive-project', 'interactive-story', 'Drive Project')
      `);
      await fixture.pool.query(`
        INSERT INTO sessions (id, project_id, title)
        VALUES ('story-drive-session', 'story-drive-project', 'Drive Session')
      `);
      await fixture.pool.query(`
        INSERT INTO story_entities (
          id,
          project_id,
          kind_id,
          label,
          ref_slug,
          summary,
          visibility,
          status,
          attributes_json,
          created_at,
          updated_at
        )
        VALUES (
          'story-drive-holder',
          'story-drive-project',
          'character',
          'Anna',
          'CH_ANNA_1',
          '',
          'assistant-visible',
          'active',
          '{}'::jsonb,
          now(),
          now()
        )
      `);
      await fixture.pool.query(`
        INSERT INTO story_subjective_states (
          id,
          project_id,
          session_id,
          holder_entity_id,
          target_entity_id,
          kind,
          state_key,
          value_json,
          confidence,
          evidence_json
        )
        VALUES (
          'state-drive',
          'story-drive-project',
          'story-drive-session',
          'story-drive-holder',
          NULL,
          'drive',
          'default',
          '{"summary":"Anna wants control.","evidence":["she redirects"],"confidence":0.7,"polarity":0.1,"band":null,"details":{}}'::jsonb,
          0.7,
          '["she redirects"]'::jsonb
        )
      `);
    } finally {
      await fixture.cleanup();
    }
  });

  it('requires non-empty ref slugs for story entities', async () => {
    const fixture = await createPostgresTestDb();

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      await fixture.pool.query(`
        INSERT INTO projects (id, type, title)
        VALUES ('story-project', 'interactive-story', 'Story Project')
      `);

      await expect(
        fixture.pool.query(`
          INSERT INTO story_entities (
            id,
            project_id,
            kind_id,
            label,
            summary,
            visibility,
            status,
            attributes_json,
            created_at,
            updated_at
          )
          VALUES (
            'story-entity-without-ref',
            'story-project',
            'character',
            'Анна',
            '',
            'assistant-visible',
            'active',
            '{}'::jsonb,
            now(),
            now()
          )
        `),
      ).rejects.toThrow(/ref_slug/i);

      await expect(
        fixture.pool.query(`
          INSERT INTO story_entities (
            id,
            project_id,
            kind_id,
            label,
            ref_slug,
            summary,
            visibility,
            status,
            attributes_json,
            created_at,
            updated_at
          )
          VALUES (
            'story-entity-empty-ref',
            'story-project',
            'character',
            'Анна',
            '',
            '',
            'assistant-visible',
            'active',
            '{}'::jsonb,
            now(),
            now()
          )
        `),
      ).rejects.toThrow(/story_entities_ref_slug_not_blank/i);
    } finally {
      await fixture.cleanup();
    }
  });

  it('drops incompatible story entities before requiring ref slugs', async () => {
    const fixture = await createPostgresTestDb();

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations.slice(0, 19));
      await fixture.pool.query(`
        INSERT INTO projects (id, type, title)
        VALUES ('story-project', 'interactive-story', 'Story Project')
      `);
      await fixture.pool.query(`
        INSERT INTO story_entities (
          id,
          project_id,
          kind_id,
          label,
          summary,
          visibility,
          status,
          attributes_json,
          created_at,
          updated_at
        )
        VALUES (
          'story-entity-without-ref',
          'story-project',
          'character',
          'Анна',
          '',
          'assistant-visible',
          'active',
          '{}'::jsonb,
          now(),
          now()
        )
      `);
      await fixture.pool.query(`
        INSERT INTO story_entities (
          id,
          project_id,
          kind_id,
          label,
          ref_slug,
          summary,
          visibility,
          status,
          attributes_json,
          created_at,
          updated_at
        )
        VALUES (
          'story-entity-with-ref',
          'story-project',
          'character',
          'Борис',
          'CH_BORIS_1',
          '',
          'assistant-visible',
          'active',
          '{}'::jsonb,
          now(),
          now()
        )
      `);

      const upgrade = await runPostgresMigrations(fixture.pool, postgresMigrations);
      const entities = await fixture.pool.query<{ id: string; ref_slug: string }>(`
        SELECT id, ref_slug
        FROM story_entities
        ORDER BY id
      `);

      expect(upgrade.appliedMigrationIds).toEqual([
        '0020_story_entity_ref_slug_required',
        '0021_story_subjective_state',
        '0022_story_subjective_drive',
        '0023_story_profile_field_gender_scope',
        '0024_story_profile_field_visibility',
        '0025_story_entity_attribute_visibility',
        '0026_story_subjective_scope',
        '0027_story_entity_revisions',
        '0028_story_attribute_library',
        '0029_drop_profile_field_ai_editable',
        '0030_drop_character_agent_legacy_persona',
        '0031_story_time_spine',
        '0032_story_relations_reach',
        '0033_story_relation_history',
        '0034_memory_story_time_ordinal',
        '0035_story_attribute_default_private',
        '0036_memory_reach',
        '0037_copilot_proposals',
        '0038_story_profile_field_groups',
        '0039_story_profile_field_groups_system',
        '0040_story_relations_service_type_cleanup',
        '0041_story_attribute_library_groups',
        '0042_story_item_profile_seeds',
        '0043_story_species_magic_system_profile_seeds',
        '0044_drop_relations_summary_profile_field',
        '0045_seed_character_boundaries_field',
        '0046_drop_story_character_agents',
        '0047_story_attribute_history',
        '0048_story_subjective_preimages',
      ]);
      expect(entities.rows).toEqual([{ id: 'story-entity-with-ref', ref_slug: 'CH_BORIS_1' }]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('serializes concurrent migration runners against the same schema', async () => {
    const fixture = await createPostgresTestDb();
    const migrations: readonly PostgresMigration[] = [
      {
        id: '0001_concurrent',
        name: 'create concurrent example table',
        sql: `
          CREATE TABLE concurrent_example (id text PRIMARY KEY);
          SELECT pg_sleep(0.2);
        `,
      },
    ];

    try {
      const [firstRun, secondRun] = await Promise.all([
        runPostgresMigrations(fixture.pool, migrations),
        runPostgresMigrations(fixture.pool, migrations),
      ]);
      const migrationCount = await fixture.pool.query<{ count: string }>(
        'SELECT COUNT(*) AS count FROM schema_migrations',
      );
      const tables = await fixture.pool.query<{ table_name: string }>(
        `
          SELECT table_name
          FROM information_schema.tables
          WHERE table_schema = $1
            AND table_name = 'concurrent_example'
        `,
        [fixture.schemaName],
      );

      expect([firstRun.appliedMigrationIds, secondRun.appliedMigrationIds]).toEqual(
        expect.arrayContaining([['0001_concurrent'], []]),
      );
      expect(Number(migrationCount.rows[0]?.count)).toBe(1);
      expect(tables.rows).toHaveLength(1);
    } finally {
      await fixture.cleanup();
    }
  });

  it('creates Postgres-native column types for converted SQLite fields', async () => {
    const fixture = await createPostgresTestDb();

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);

      const columns = await fixture.pool.query<{
        table_name: string;
        column_name: string;
        data_type: string;
        udt_name: string;
        column_default: string | null;
      }>(
        `
          SELECT table_name, column_name, data_type, udt_name, column_default
          FROM information_schema.columns
          WHERE table_schema = $1
            AND (
              (table_name = 'providers' AND column_name IN ('enabled', 'settings_json', 'created_at'))
              OR (table_name = 'provider_models' AND column_name IN ('tokenizer_profile_json', 'settings_json'))
              OR (table_name = 'projects' AND column_name IN ('nsfw', 'tags_json'))
              OR (table_name = 'messages' AND column_name = 'search_vector')
            )
        `,
        [fixture.schemaName],
      );

      expect(columns.rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            table_name: 'providers',
            column_name: 'enabled',
            data_type: 'boolean',
          }),
          expect.objectContaining({
            table_name: 'providers',
            column_name: 'settings_json',
            data_type: 'jsonb',
          }),
          expect.objectContaining({
            table_name: 'providers',
            column_name: 'created_at',
            data_type: 'timestamp with time zone',
          }),
          expect.objectContaining({
            table_name: 'provider_models',
            column_name: 'tokenizer_profile_json',
            data_type: 'jsonb',
            column_default: `'{"kind": "estimated"}'::jsonb`,
          }),
          expect.objectContaining({
            table_name: 'provider_models',
            column_name: 'settings_json',
            data_type: 'jsonb',
            column_default: "'{}'::jsonb",
          }),
          expect.objectContaining({
            table_name: 'projects',
            column_name: 'nsfw',
            data_type: 'boolean',
          }),
          expect.objectContaining({
            table_name: 'projects',
            column_name: 'tags_json',
            data_type: 'jsonb',
          }),
          expect.objectContaining({
            table_name: 'messages',
            column_name: 'search_vector',
            udt_name: 'tsvector',
          }),
        ]),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('indexes message content with a generated tsvector and GIN index', async () => {
    const fixture = await createPostgresTestDb();

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      await fixture.pool.query(`
        INSERT INTO projects (id, type, title)
        VALUES ('project-fts', 'chat', 'Postgres Search')
      `);
      await fixture.pool.query(`
        INSERT INTO sessions (id, project_id, title)
        VALUES ('session-fts', 'project-fts', 'Search Session')
      `);
      await fixture.pool.query(`
        INSERT INTO messages (id, project_id, session_id, order_index, role, content)
        VALUES ('message-fts', 'project-fts', 'session-fts', 1, 'user', 'needleword searchable text')
      `);

      const foundMessage = await fixture.pool.query<{ id: string }>(`
        SELECT id
        FROM messages
        WHERE search_vector @@ plainto_tsquery('simple', 'needleword')
      `);
      const indexes = await fixture.pool.query<{ indexname: string; indexdef: string }>(
        `
          SELECT indexname, indexdef
          FROM pg_indexes
          WHERE schemaname = $1
            AND tablename = 'messages'
        `,
        [fixture.schemaName],
      );

      expect(foundMessage.rows[0]?.id).toBe('message-fts');
      expect(indexes.rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            indexname: 'idx_messages_search_vector',
            indexdef: expect.stringContaining('gin'),
          }),
        ]),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('keeps project-scope integrity checks from the SQLite schema', async () => {
    const fixture = await createPostgresTestDb();

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      await fixture.pool.query(`
        INSERT INTO projects (id, type, title)
        VALUES ('project-a', 'chat', 'Project A'), ('project-b', 'chat', 'Project B')
      `);
      await fixture.pool.query(`
        INSERT INTO sessions (id, project_id, title)
        VALUES ('session-a', 'project-a', 'Session A')
      `);

      await expect(
        fixture.pool.query(`
          INSERT INTO messages (id, project_id, session_id, order_index, role, content)
          VALUES ('cross-project-message', 'project-b', 'session-a', 1, 'user', 'wrong project')
        `),
      ).rejects.toThrow(/violates foreign key constraint/i);

      await expect(
        fixture.pool.query(`
          INSERT INTO files (
            id,
            project_id,
            session_id,
            original_name,
            mime_type,
            file_path,
            sha256,
            size_bytes
          )
          VALUES (
            'cross-project-file',
            'project-b',
            'session-a',
            'note.txt',
            'text/plain',
            '/tmp/note.txt',
            'sha',
            12
          )
        `),
      ).rejects.toThrow(/files\.session_id project mismatch/i);
    } finally {
      await fixture.cleanup();
    }
  });

  it('keeps file chunk project and session scope aligned with files', async () => {
    const fixture = await createPostgresTestDb();

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      await seedFileChunkScopeFixture(fixture);
      await expectFileChunkScopeProtection(fixture);
    } finally {
      await fixture.cleanup();
    }
  });

  it('upgrades databases that already applied the original 0003 checksum', async () => {
    const fixture = await createPostgresTestDb();
    const migrationsThroughOriginal0003: readonly PostgresMigration[] = [
      postgresMigrations[0] as PostgresMigration,
      postgresMigrations[1] as PostgresMigration,
      {
        id: '0003_files_and_chunks',
        name: 'files and RAG chunks',
        sql: originalFilesAndChunksSql,
      },
    ];

    try {
      await runPostgresMigrations(fixture.pool, migrationsThroughOriginal0003);

      const upgrade = await runPostgresMigrations(fixture.pool, postgresMigrations);

      expect(upgrade.appliedMigrationIds).toEqual([
        '0004_file_chunks_scope_integrity',
        '0005_story_memory_foundations',
        '0006_observability_journal',
        '0007_provider_model_identity',
        '0008_provider_model_reranker_type',
        '0009_project_reranker_model',
        '0010_project_status_lifecycle',
        '0011_provider_model_tokenizer_profile',
        '0012_chat_message_traces',
        '0013_provider_model_settings',
        '0014_story_state',
        '0015_story_character_agents',
        '0016_project_ai_chat_settings',
        '0017_story_profile_fields',
        '0018_story_entities_label_guard',
        '0019_story_entity_ref_slug',
        '0020_story_entity_ref_slug_required',
        '0021_story_subjective_state',
        '0022_story_subjective_drive',
        '0023_story_profile_field_gender_scope',
        '0024_story_profile_field_visibility',
        '0025_story_entity_attribute_visibility',
        '0026_story_subjective_scope',
        '0027_story_entity_revisions',
        '0028_story_attribute_library',
        '0029_drop_profile_field_ai_editable',
        '0030_drop_character_agent_legacy_persona',
        '0031_story_time_spine',
        '0032_story_relations_reach',
        '0033_story_relation_history',
        '0034_memory_story_time_ordinal',
        '0035_story_attribute_default_private',
        '0036_memory_reach',
        '0037_copilot_proposals',
        '0038_story_profile_field_groups',
        '0039_story_profile_field_groups_system',
        '0040_story_relations_service_type_cleanup',
        '0041_story_attribute_library_groups',
        '0042_story_item_profile_seeds',
        '0043_story_species_magic_system_profile_seeds',
        '0044_drop_relations_summary_profile_field',
        '0045_seed_character_boundaries_field',
        '0046_drop_story_character_agents',
        '0047_story_attribute_history',
        '0048_story_subjective_preimages',
      ]);

      await seedFileChunkScopeFixture(fixture);
      await expectFileChunkScopeProtection(fixture);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rolls back a failing migration and releases the client', async () => {
    const fixture = await createPostgresTestDb();
    const failingMigrations: readonly PostgresMigration[] = [
      {
        id: '0001_failure',
        name: 'failing migration',
        sql: `
          CREATE TABLE should_rollback (id text PRIMARY KEY);
          INSERT INTO missing_table (id) VALUES ('1');
        `,
      },
    ];

    try {
      await expect(runPostgresMigrations(fixture.pool, failingMigrations)).rejects.toThrow();

      const rolledBackTable = await fixture.pool.query<{ table_name: string }>(
        `
          SELECT table_name
          FROM information_schema.tables
          WHERE table_schema = $1
            AND table_name = 'should_rollback'
        `,
        [fixture.schemaName],
      );
      const poolStillUsable = await fixture.pool.query<{ ok: number }>('SELECT 1 AS ok');

      expect(rolledBackTable.rows).toHaveLength(0);
      expect(poolStillUsable.rows[0]?.ok).toBe(1);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects changed SQL for an already applied migration id', async () => {
    const fixture = await createPostgresTestDb();
    const firstMigration: PostgresMigration = {
      id: '0001_example',
      name: 'create example table',
      sql: 'CREATE TABLE example (id text PRIMARY KEY);',
    };
    const changedMigration: PostgresMigration = {
      ...firstMigration,
      sql: 'CREATE TABLE example (id text PRIMARY KEY, name text NOT NULL);',
    };

    try {
      await runPostgresMigrations(fixture.pool, [firstMigration]);

      await expect(runPostgresMigrations(fixture.pool, [changedMigration])).rejects.toThrow(
        /checksum mismatch/i,
      );
    } finally {
      await fixture.cleanup();
    }
  });
});
