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
});
