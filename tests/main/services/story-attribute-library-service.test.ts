// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMainBackend } from '@main/backend';
import { createStoryAttributeLibraryService } from '@main/services/story-attribute-library-service';
import { createPostgresTestDb } from '../db/postgres-test-db';

async function createBackendFixture() {
  const userDataPath = join(tmpdir(), `infinity-attribute-library-${crypto.randomUUID()}`);
  await mkdir(userDataPath, { recursive: true });
  const postgres = await createPostgresTestDb();
  const backend = await createMainBackend({ postgresPool: postgres.pool, userDataPath });

  return {
    backend,
    cleanup: async () => {
      await backend.dispose();
      await postgres.cleanup();
      await rm(userDataPath, { force: true, recursive: true });
    },
  };
}

describe('story attribute library service', () => {
  it('creates templates, rejects duplicate keys and maps the DTO', async () => {
    const fixture = await createBackendFixture();
    const service = createStoryAttributeLibraryService(fixture.backend.repositories);

    try {
      const created = await service.createTemplate({
        kindId: 'character',
        key: 'fighting_style',
        label: 'Боевой стиль',
        description: '',
        fieldType: 'tag_list',
        valueFormat: 'compact_tags',
        genderScope: 'all',
        defaultVisibility: 'private',
        includeInContext: true,
        isRequired: false,
        isNsfw: true,
        promptHint: '',
        settings: { separator: '; ' },
      });

      expect(created).toMatchObject({
        key: 'fighting_style',
        defaultVisibility: 'private',
        isNsfw: true,
        settings: { separator: '; ' },
      });

      await expect(
        service.createTemplate({
          kindId: 'character',
          key: 'fighting_style',
          label: 'Дубликат',
          description: '',
          fieldType: 'tag_list',
          valueFormat: 'compact_tags',
          genderScope: 'all',
          defaultVisibility: 'public',
          includeInContext: true,
          isRequired: false,
          isNsfw: false,
          promptHint: '',
          settings: {},
        }),
      ).rejects.toThrow(/уже существует/u);
    } finally {
      await fixture.cleanup();
    }
  });

  it('hides NSFW templates from the default listing and surfaces them on demand', async () => {
    const fixture = await createBackendFixture();
    const service = createStoryAttributeLibraryService(fixture.backend.repositories);

    try {
      const safe = await service.listTemplates({ kindId: 'character', includeNsfw: false });
      const withNsfw = await service.listTemplates({ kindId: 'character', includeNsfw: true });

      expect(safe.some((template) => template.isNsfw)).toBe(false);
      expect(safe.map((template) => template.key)).toContain('appearance');
      expect(withNsfw.some((template) => template.isNsfw)).toBe(true);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects deleting an unknown template', async () => {
    const fixture = await createBackendFixture();
    const service = createStoryAttributeLibraryService(fixture.backend.repositories);

    try {
      await expect(service.deleteTemplate({ id: 'missing-template' })).rejects.toThrow(
        /недоступен/u,
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('forwards the assembled transcript to the configured assistant', async () => {
    const fixture = await createBackendFixture();
    const seen: { messages: readonly { role: string; content: string }[] }[] = [];
    const service = createStoryAttributeLibraryService(fixture.backend.repositories, {
      assistant: {
        complete: async (request) => {
          seen.push(request);

          return { content: `turns:${request.messages.length}` };
        },
      },
    });

    try {
      const result = await service.assist({
        messages: [
          { role: 'system', content: 'system prompt' },
          { role: 'user', content: 'нужен атрибут «боевой стиль»' },
        ],
      });

      expect(result).toEqual({ content: 'turns:2' });
      expect(seen).toHaveLength(1);
      expect(seen[0]?.messages.map((message) => message.role)).toEqual(['system', 'user']);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects assist when no assistant is wired', async () => {
    const fixture = await createBackendFixture();
    const service = createStoryAttributeLibraryService(fixture.backend.repositories);

    try {
      await expect(
        service.assist({ messages: [{ role: 'user', content: 'hi' }] }),
      ).rejects.toThrow(/не подключен/u);
    } finally {
      await fixture.cleanup();
    }
  });

  it('lists the 4 seeded system groups and creates custom ones idempotently by label', async () => {
    const fixture = await createBackendFixture();
    const service = createStoryAttributeLibraryService(fixture.backend.repositories);

    try {
      // Миграция 0041 сидирует 4 системные character-категории ГЛОБАЛЬНО (не per-project, в
      // отличие от story_profile_field_groups) — новая тестовая схема уже их содержит.
      const seeded = await service.listGroups({ kindId: 'character' });

      expect(seeded.map((group) => group.label)).toEqual([
        'Облик',
        'Внутренний мир',
        'Связи и социальное',
        'Заметки',
      ]);
      expect(seeded.every((group) => group.isSystem)).toBe(true);

      const created = await service.createGroup({ kindId: 'character', label: '  Снаряжение  ' });

      expect(created).toMatchObject({
        kindId: 'character',
        label: 'Снаряжение',
        // Инкремент sortOrder относительно максимума существующих (сидов): 40 (Заметки) + 10.
        sortOrder: 50,
        isSystem: false,
      });
      expect(created.key).toMatch(/^[a-z][a-z0-9_]*$/u);

      // Идемпотентное создание по лейблу (без учёта регистра/пробелов вокруг): повторное
      // «создание» той же по смыслу категории возвращает существующую, а не плодит дубль.
      const repeatedByLabel = await service.createGroup({ kindId: 'character', label: 'снаряжение' });

      expect(repeatedByLabel.key).toBe(created.key);
      await expect(service.listGroups({ kindId: 'character' })).resolves.toHaveLength(5);

      // Другой вид (location) не видит категории character — справочник per-kind (может быть
      // пустым: миграция 0041 сидирует только character).
      await expect(service.listGroups({ kindId: 'location' })).resolves.toEqual([]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('renames a custom library group but refuses system groups and label duplicates', async () => {
    const fixture = await createBackendFixture();
    const service = createStoryAttributeLibraryService(fixture.backend.repositories);

    try {
      const systemGroup = (await service.listGroups({ kindId: 'character' })).find(
        (group) => group.key === 'appearance',
      );

      expect(systemGroup).toBeDefined();

      const customGroup = await service.createGroup({ kindId: 'character', label: 'Снаряжение' });
      const otherCustomGroup = await service.createGroup({ kindId: 'character', label: 'Магия' });

      const renamed = await service.renameGroup({
        groupId: customGroup.id,
        label: '  Инвентарь  ',
      });

      expect(renamed).toMatchObject({ id: customGroup.id, key: customGroup.key, label: 'Инвентарь' });

      // Системную категорию переименовать нельзя.
      await expect(
        service.renameGroup({ groupId: systemGroup!.id, label: 'Внешность' }),
      ).rejects.toThrow('Системную категорию нельзя переименовать.');

      // Дубль label (без учёта регистра) среди категорий того же вида — отказ.
      await expect(
        service.renameGroup({ groupId: otherCustomGroup.id, label: 'инвентарь' }),
      ).rejects.toThrow('Категория с таким названием уже есть.');

      // Несуществующая категория — отдельная ошибка «не найдена».
      await expect(
        service.renameGroup({ groupId: 'group-missing', label: 'Что угодно' }),
      ).rejects.toThrow('Категория не найдена.');
    } finally {
      await fixture.cleanup();
    }
  });

  it('deletes a custom library group transactionally, clearing settings.group on its templates', async () => {
    const fixture = await createBackendFixture();
    const service = createStoryAttributeLibraryService(fixture.backend.repositories);

    try {
      const systemGroup = (await service.listGroups({ kindId: 'character' })).find(
        (group) => group.key === 'notes',
      );

      expect(systemGroup).toBeDefined();

      const customGroup = await service.createGroup({ kindId: 'character', label: 'Снаряжение' });

      // Два шаблона ссылаются на удаляемую категорию, один — на другую (не должен тронуться).
      await service.createTemplate({
        kindId: 'character',
        key: 'weapon',
        label: 'Оружие',
        description: '',
        fieldType: 'tag_list',
        valueFormat: 'compact_tags',
        genderScope: 'all',
        defaultVisibility: 'public',
        includeInContext: true,
        isRequired: false,
        isNsfw: false,
        promptHint: '',
        settings: { separator: '; ', group: customGroup.key },
      });
      await service.createTemplate({
        kindId: 'character',
        key: 'armor',
        label: 'Броня',
        description: '',
        fieldType: 'tag_list',
        valueFormat: 'compact_tags',
        genderScope: 'all',
        defaultVisibility: 'public',
        includeInContext: true,
        isRequired: false,
        isNsfw: false,
        promptHint: '',
        settings: { separator: '; ', group: customGroup.key },
      });
      await service.createTemplate({
        kindId: 'character',
        key: 'motto',
        label: 'Девиз',
        description: '',
        fieldType: 'short_text',
        valueFormat: 'free_text',
        genderScope: 'all',
        defaultVisibility: 'public',
        includeInContext: true,
        isRequired: false,
        isNsfw: false,
        promptHint: '',
        settings: { group: systemGroup!.key },
      });

      const result = await service.deleteGroup({ groupId: customGroup.id });

      expect(result).toEqual({ id: customGroup.id, movedTemplateCount: 2 });

      const templatesAfterDelete = await service.listTemplates({
        kindId: 'character',
        includeNsfw: true,
      });
      const weapon = templatesAfterDelete.find((template) => template.key === 'weapon');
      const armor = templatesAfterDelete.find((template) => template.key === 'armor');
      const motto = templatesAfterDelete.find((template) => template.key === 'motto');

      expect(weapon?.settings).toEqual({ separator: '; ' });
      expect(armor?.settings).toEqual({ separator: '; ' });
      // Шаблон, ссылавшийся на другую (не удаляемую) категорию, не тронут.
      expect(motto?.settings).toEqual({ group: systemGroup!.key });

      await expect(
        service.listGroups({ kindId: 'character' }),
      ).resolves.not.toEqual(expect.arrayContaining([expect.objectContaining({ id: customGroup.id })]));

      // Системную категорию удалить нельзя.
      await expect(service.deleteGroup({ groupId: systemGroup!.id })).rejects.toThrow(
        'Системную категорию нельзя удалить.',
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('reorders library groups (including system ones), rejecting an incomplete id set', async () => {
    const fixture = await createBackendFixture();
    const service = createStoryAttributeLibraryService(fixture.backend.repositories);

    try {
      const seeded = await service.listGroups({ kindId: 'character' });
      const first = seeded.find((group) => group.key === 'appearance')!;
      const second = seeded.find((group) => group.key === 'inner')!;
      const remainingSeededIds = seeded
        .filter((group) => group.id !== first.id && group.id !== second.id)
        .map((group) => group.id);
      const third = await service.createGroup({ kindId: 'character', label: 'Снаряжение' });

      // Неполный набор id (не хватает social/notes/third) — отказ, порядок не применяется.
      await expect(
        service.reorderGroups({
          kindId: 'character',
          orderedGroupIds: [second.id, first.id],
        }),
      ).rejects.toThrow('Порядок должен включать все категории вида.');

      // Новый порядок — третья (пользовательская) категория в начало, инверсия первых двух системных.
      const reordered = await service.reorderGroups({
        kindId: 'character',
        orderedGroupIds: [third.id, second.id, first.id, ...remainingSeededIds],
      });

      expect(reordered.slice(0, 3).map((group) => group.id)).toEqual([third.id, second.id, first.id]);
      expect(reordered.slice(0, 3).map((group) => group.sortOrder)).toEqual([10, 20, 30]);
    } finally {
      await fixture.cleanup();
    }
  });
});
