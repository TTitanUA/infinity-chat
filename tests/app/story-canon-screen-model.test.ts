import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  createActiveProfileFieldDefinitions,
  createCanonAttributes,
  createCanonForm,
  findCanonEntity,
  profileFieldDefinitions,
} from '@features/story/story-canon-screen-model';

type CanonEntity = IpcResponse<'storyCodex:listEntities'>[number];
type ProfileFieldSchema = IpcResponse<'storyCodex:listProfileFields'>[number];

const timestamp = '2026-06-14T10:00:00.000Z';

describe('story canon screen model', () => {
  it('normalizes canon attributes into the editable form draft', () => {
    const form = createCanonForm(
      canonEntity({
        label: 'Цель обряда',
        summary: 'Ритуал закрепляет Алину в деревне.',
        visibility: 'user-visible',
        attributes: {
          contradictions: ['нет согласия Алины'],
          extras: 'тихий ритуал',
          fact: 'Цель обряда — привязать Алину к деревне.',
          implications: ['ограничивает отъезд'],
          name: 'Цель обряда',
          profileStatus: 'Подтверждено',
          scope: ['семья', 'деревня'],
          source: 'черновик',
          sourceNodeId: 'canon-node-1',
          status: 'секрет',
        },
      }),
    );

    expect(form).toMatchObject({
      label: 'Цель обряда',
      name: 'Цель обряда',
      summary: 'Ритуал закрепляет Алину в деревне.',
      visibility: 'user-visible',
      attributes: {
        contradictions: 'нет согласия Алины',
        extras: 'тихий ритуал',
        fact: 'Цель обряда — привязать Алину к деревне.',
        implications: 'ограничивает отъезд',
        scope: 'семья; деревня',
        source: 'черновик',
        status: 'секрет',
      },
    });
    // Статусная модель сущностей снесена: легаси profileStatus из БД не попадает в драфт формы.
    expect(form.attributes).not.toHaveProperty('profileStatus');
  });

  it('defaults the canon status to "принято" when missing', () => {
    const form = createCanonForm(canonEntity({ attributes: { name: 'Новый факт' } }));

    expect(form.attributes.status).toBe('принято');
    expect(form.attributes).not.toHaveProperty('profileStatus');
  });

  it('builds active profile fields from enabled codex field schemas and skips the name field', () => {
    const activeDefinitions = createActiveProfileFieldDefinitions([
      profileField({
        key: 'name',
        isEnabled: true,
        label: 'Название',
        sortOrder: 20,
        storagePath: 'attributes.name',
      }),
      profileField({
        key: 'unknown_field',
        isEnabled: true,
        label: 'Unknown custom',
        sortOrder: 5,
        storagePath: 'attributes.unknown_field',
      }),
      profileField({
        key: 'fact',
        isEnabled: true,
        label: '',
        sortOrder: 10,
        storagePath: 'attributes.fact',
      }),
      profileField({
        key: 'status',
        isEnabled: false,
        sortOrder: 1,
        storagePath: 'attributes.status',
      }),
    ]);

    expect(activeDefinitions.map((field) => field.key)).toEqual(['unknown_field', 'fact']);
    expect(activeDefinitions[1]).toMatchObject({
      key: 'fact',
      label: 'Факт',
      rows: 3,
    });
    expect(createActiveProfileFieldDefinitions([])).toBe(profileFieldDefinitions);
  });

  it('builds save attributes while trimming profile fields and preserving unknown keys', () => {
    const form = createCanonForm(
      canonEntity({
        attributes: {
          fact: 'старый факт',
          profileStatus: 'draft',
          sourceNodeId: 'canon-node-1',
        },
      }),
    );

    expect(
      createCanonAttributes({
        draft: {
          ...form.attributes,
          extras: '',
          fact: '  новый факт  ',
          scope: 'семья',
          status: 'секрет',
        },
        existingAttributes: {
          extras: 'remove me',
          fact: 'remove me',
          legacy: 'keep',
          // Легаси-ключ статусной модели: сериализация не должна переписывать его в сохранение.
          profileStatus: 'confirmed',
        },
        name: 'Цель обряда',
        sourceNodeId: 'canon-node-1',
      }),
    ).toEqual({
      fact: 'новый факт',
      legacy: 'keep',
      name: 'Цель обряда',
      scope: 'семья',
      sourceNodeId: 'canon-node-1',
      status: 'секрет',
      storyCanonProfileVersion: 1,
    });
  });

  it('resolves canon entities by direct id or legacy source node id', () => {
    expect(
      findCanonEntity(
        [
          canonEntity({ id: 'real-canon', attributes: { sourceNodeId: 'canon-node-1' } }),
          canonEntity({ id: 'other-canon' }),
        ],
        'canon-node-1',
      )?.id,
    ).toBe('real-canon');

    expect(findCanonEntity([canonEntity({ id: 'direct-canon' })], 'direct-canon')?.id).toBe(
      'direct-canon',
    );
  });
});

function canonEntity(overrides: Partial<CanonEntity> = {}): CanonEntity {
  return {
    id: 'canon-ritual',
    projectId: 'project-1',
    kindId: 'rule',
    label: 'Цель обряда',
    summary: 'Принятый факт истории.',
    visibility: 'assistant-visible',
    status: 'active',
    attributes: {},
    refSlug: 'RULE_RITUAL_1',
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function profileField(overrides: Partial<ProfileFieldSchema> = {}): ProfileFieldSchema {
  return {
    id: 'field-1',
    projectId: 'project-1',
    kindId: 'rule',
    key: 'fact',
    label: 'fact',
    description: '',
    storagePath: 'attributes.fact',
    includeInContext: true,
    isEnabled: true,
    promptHint: '',
    sortOrder: 10,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
