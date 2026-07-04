// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMainBackend } from '@main/backend';
import storyProfileFieldGroupsSql from '../../../migrations/postgres/0038_story_profile_field_groups.sql?raw';
import { createPostgresTestDb } from '../db/postgres-test-db';

/**
 * Миграция 0038 (см. `packages/server/src/db/postgres-migrations.ts`) применяется на старте сервера
 * ДО того, как тесты успевают создать проект — стандартный `createMainBackend` фикстуры увидит 0
 * story-проектов в момент бэкфилла и не покроет реальную вставку строк. Этот тест обходит проблему:
 * поднимает бэкенд как обычно (все 38 миграций уже применены на пустой схеме), затем вставляет
 * проект + поле профиля вручную и повторно выполняет САМ SQL-ФАЙЛ миграции напрямую (не через
 * мигратор — тот молча пропустит её по совпавшему checksum) — бэкфилл должен сработать на этих
 * данных так же, как сработал бы при первом прогоне на существующей БД. Заодно доказывает
 * идемпотентность: повторный прогон того же файла не дублирует строки и не падает на ON CONFLICT.
 */
async function createBackendFixture() {
  const userDataPath = join(
    tmpdir(),
    `infinity-profile-field-groups-backfill-${crypto.randomUUID()}`,
  );
  await mkdir(userDataPath, { recursive: true });
  const postgres = await createPostgresTestDb();
  const backend = await createMainBackend({
    postgresPool: postgres.pool,
    userDataPath,
  });

  return {
    backend,
    postgres,
    cleanup: async () => {
      await backend.dispose();
      await postgres.cleanup();
      await rm(userDataPath, { force: true, recursive: true });
    },
  };
}

describe('story profile field groups migration backfill (0038)', () => {
  it('backfills default categories + settings.group for a project created AFTER the migration already ran, when the migration SQL is re-applied', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await fixture.backend.repositories.projects.createProject({
        title: 'Проект без категорий',
        type: 'interactive-story',
        tags: [],
      });

      // Несистемное поле character без явной группы — ровно то, что бэкфилл №2 должен закрыть
      // (settings.group проставится по DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY.appearance = 'appearance').
      const [ungroupedField] = await fixture.backend.repositories.storyProfileFields.upsertFields({
        projectId: project.id,
        fields: [
          {
            description: '',
            fieldType: 'short_text',
            includeInContext: true,
            isEnabled: true,
            isRequired: false,
            isSystem: false,
            key: 'appearance',
            kindId: 'character',
            label: 'Внешность',
            promptHint: '',
            settings: {},
            sortOrder: 10,
            storagePath: 'attributes.appearance',
            valueFormat: 'free_text',
          },
        ],
      });

      expect(ungroupedField).toBeDefined();

      // До повторного прогона файла — категорий у проекта нет (createProject не сидирует их;
      // сидирует только projects:createStory, см. backend-services.test.ts).
      await expect(
        fixture.backend.repositories.storyProfileFieldGroups.listGroups({
          projectId: project.id,
        }),
      ).resolves.toEqual([]);

      // Повторный прогон САМОГО SQL-файла (не мигратора) — эмулирует то, что бэкфилл увидел бы
      // при первом прогоне на реальной существующей БД с этим проектом/полем.
      await fixture.postgres.pool.query(storyProfileFieldGroupsSql);

      const groupsAfterFirstRun =
        await fixture.backend.repositories.storyProfileFieldGroups.listGroups({
          projectId: project.id,
        });

      expect(groupsAfterFirstRun).toHaveLength(18);
      const characterGroups = groupsAfterFirstRun.filter((group) => group.kind_id === 'character');
      expect(characterGroups.map((group) => group.key)).toEqual([
        'appearance',
        'inner',
        'social',
        'notes',
      ]);
      expect(characterGroups.map((group) => group.label)).toEqual([
        'Облик',
        'Внутренний мир',
        'Связи и социальное',
        'Заметки',
      ]);
      expect(characterGroups.map((group) => group.sort_order)).toEqual([10, 20, 30, 40]);

      const fieldAfterFirstRun = await fixture.backend.repositories.storyProfileFields.getField({
        projectId: project.id,
        fieldId: ungroupedField.id,
      });

      expect(fieldAfterFirstRun?.settings_json).toEqual({ group: 'appearance' });

      // Идемпотентность: повторный прогон не дублирует строки и не бросает ON CONFLICT-ошибку.
      await fixture.postgres.pool.query(storyProfileFieldGroupsSql);

      const groupsAfterSecondRun =
        await fixture.backend.repositories.storyProfileFieldGroups.listGroups({
          projectId: project.id,
        });

      expect(groupsAfterSecondRun).toHaveLength(18);
    } finally {
      await fixture.cleanup();
    }
  });

  it("does not overwrite an already-explicit settings.group with the backfill's key-based mapping", async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await fixture.backend.repositories.projects.createProject({
        title: 'Проект с явной группой',
        type: 'interactive-story',
        tags: [],
      });

      const [explicitField] = await fixture.backend.repositories.storyProfileFields.upsertFields({
        projectId: project.id,
        fields: [
          {
            description: '',
            fieldType: 'short_text',
            includeInContext: true,
            isEnabled: true,
            isRequired: false,
            isSystem: false,
            key: 'appearance',
            kindId: 'character',
            label: 'Внешность',
            promptHint: '',
            // Уже несёт явную (пусть и «неожиданную» с точки зрения дефолт-маппинга) группу —
            // бэкфилл №2 обязан её уважать (WHERE NOT settings_json ? 'group').
            settings: { group: 'social' },
            sortOrder: 10,
            storagePath: 'attributes.appearance',
            valueFormat: 'free_text',
          },
        ],
      });

      await fixture.postgres.pool.query(storyProfileFieldGroupsSql);

      const field = await fixture.backend.repositories.storyProfileFields.getField({
        projectId: project.id,
        fieldId: explicitField.id,
      });

      expect(field?.settings_json).toEqual({ group: 'social' });
    } finally {
      await fixture.cleanup();
    }
  });
});
