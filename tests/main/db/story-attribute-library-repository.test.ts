// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { createRepositories } from '@main/db/repositories';
import { createPostgresTestDb } from './postgres-test-db';

describe('story attribute library repository', () => {
  it('seeds built-in templates and gates NSFW behind the includeNsfw flag', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);

      const safe = await repos.storyAttributeLibrary.listTemplates({ kindId: 'character' });
      const safeKeys = safe.map((template) => template.key);

      expect(safeKeys).toContain('appearance');
      expect(safe.every((template) => template.is_nsfw === false)).toBe(true);
      expect(safeKeys).not.toContain('intimate_body');

      const withNsfw = await repos.storyAttributeLibrary.listTemplates({
        kindId: 'character',
        includeNsfw: true,
      });

      expect(withNsfw.map((template) => template.key)).toContain('intimate_body');
      expect(withNsfw.find((template) => template.key === 'intimate_body')?.is_nsfw).toBe(true);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });

  it('creates, reads, updates and deletes a template', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);

      const created = await repos.storyAttributeLibrary.createTemplate({
        kindId: 'character',
        key: 'combat_style',
        label: 'Боевой стиль',
        description: 'Как персонаж дерётся.',
        fieldType: 'select',
        valueFormat: 'enum_one',
        defaultVisibility: 'public',
        includeInContext: true,
        isRequired: false,
        isNsfw: false,
        promptHint: 'Один устойчивый стиль.',
        settings: { options: ['Фехтование', 'Магия'] },
        sortOrder: 500,
      });

      expect(created.key).toBe('combat_style');
      await expect(
        repos.storyAttributeLibrary.getTemplate({ id: created.id }),
      ).resolves.toMatchObject({ key: 'combat_style', label: 'Боевой стиль' });

      const updated = await repos.storyAttributeLibrary.updateTemplate({
        id: created.id,
        label: 'Стиль боя',
        isNsfw: true,
      });

      expect(updated.label).toBe('Стиль боя');
      expect(updated.is_nsfw).toBe(true);

      await repos.storyAttributeLibrary.deleteTemplate({ id: created.id });
      await expect(
        repos.storyAttributeLibrary.getTemplate({ id: created.id }),
      ).resolves.toBeNull();
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });
});
