import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  applyLocationProposalChange,
  createActiveProfileFieldDefinitions,
  createAssistantProfile,
  createLocationAttributes,
  createLocationForm,
  createLocationProfileProposal,
  findLocationEntity,
  profileFieldDefinitions,
} from '@features/story/story-location-screen-model';

type LocationEntity = IpcResponse<'storyCodex:listEntities'>[number];
type ProfileFieldSchema = IpcResponse<'storyCodex:listProfileFields'>[number];

const timestamp = '2026-05-29T10:00:00.000Z';

describe('story location screen model', () => {
  it('normalizes location attributes into the editable form draft', () => {
    const form = createLocationForm(
      locationEntity({
        label: 'Старый дом',
        summary: 'Дом у лесной дороги.',
        visibility: 'user-visible',
        attributes: {
          name: 'Дом с мезонином',
          profileStatus: 'confirmed',
          visual: 'деревянный фасад; заросший сад',
          function: 'убежище',
          inhabitants: ['Анна', 'старый сторож'],
          rules: true,
          sourceNodeId: 'map-node-1',
        },
      }),
    );

    expect(form).toMatchObject({
      label: 'Старый дом',
      name: 'Дом с мезонином',
      summary: 'Дом у лесной дороги.',
      visibility: 'user-visible',
      attributes: {
        function: 'убежище',
        inhabitants: '',
        rules: 'true',
        visual: 'деревянный фасад; заросший сад',
      },
    });
    // Статусная модель сущностей снесена: легаси profileStatus из БД не попадает в драфт формы.
    expect(form.attributes).not.toHaveProperty('status');
    expect(form.attributes).not.toHaveProperty('profileStatus');
  });

  it('builds active assistant profile fields from enabled codex field schemas', () => {
    const activeDefinitions = createActiveProfileFieldDefinitions([
      profileField({
        key: 'visual',
        description: 'Видимые детали.',
        isEnabled: true,
        label: 'Visual custom',
        promptHint: 'compact SD prompt',
        sortOrder: 20,
        storagePath: 'attributes.visual',
      }),
      profileField({
        key: 'secrets',
        includeInContext: false,
        isEnabled: true,
        sortOrder: 10,
        storagePath: 'attributes.secrets',
      }),
      profileField({
        key: 'unknown_field',
        isEnabled: true,
        label: 'Unknown custom',
        sortOrder: 5,
        storagePath: 'attributes.unknown_field',
      }),
      profileField({
        key: 'rules',
        isEnabled: false,
        sortOrder: 1,
        storagePath: 'attributes.rules',
      }),
    ]);

    expect(activeDefinitions.map((field) => field.key)).toEqual([
      'unknown_field',
      'secrets',
      'visual',
    ]);
    expect(activeDefinitions[0]).toMatchObject({
      key: 'unknown_field',
      label: 'Unknown custom',
    });
    expect(activeDefinitions[1]).toMatchObject({
      includeInContext: false,
      key: 'secrets',
    });
    expect(activeDefinitions[2]).toMatchObject({
      description: 'Видимые детали.',
      key: 'visual',
      promptHint: 'compact SD prompt',
      rows: 3,
    });
  });

  it('builds assistant profile and omits fields excluded from context', () => {
    const form = createLocationForm(
      locationEntity({
        attributes: {
          name: 'Дом с мезонином',
          profileStatus: 'confirmed',
          secrets: 'под полом лежит письмо',
          visual: 'желтые окна',
        },
      }),
    );

    const profile = createAssistantProfile(form, 'map-node-1', 'LC_DOM_1', [
      { ...profileFieldDefinitions[1]!, includeInContext: true },
      { ...profileFieldDefinitions[8]!, includeInContext: false },
    ]);

    expect(profile).toMatchObject({
      displayName: 'Старый дом (LC_DOM_1)',
      id: 'map-node-1',
      name: 'Дом с мезонином',
      refSlug: 'LC_DOM_1',
      visibility: 'assistant-visible',
    });
    expect(profile).not.toHaveProperty('status');
    expect(profile.profile).toEqual({ visual: 'желтые окна' });
    expect(profile.fields).toEqual([
      expect.objectContaining({ key: 'visual', includeInContext: true }),
      expect.objectContaining({ key: 'secrets', includeInContext: false }),
    ]);
  });

  it('creates and applies profile proposal changes using editable fields only', () => {
    const form = createLocationForm(
      locationEntity({
        attributes: {
          name: 'Дом',
          profileStatus: 'draft',
          secrets: 'старый тайник',
          visual: 'темные окна',
        },
      }),
    );
    const proposal = createLocationProfileProposal(
      {
        patch: {
          name: 'Дом у дороги',
          profile: {
            secrets: 'не менять',
            visual: 'темные окна; красная дверь',
          },
          visibility: 'private',
        },
        summary: 'Уточнить локацию.',
      },
      form,
      [
        { ...profileFieldDefinitions[1]!, key: 'visual' },
        { ...profileFieldDefinitions[8]!, key: 'secrets' },
      ],
    );

    expect(proposal?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'name', nextValue: 'Дом у дороги' }),
        expect.objectContaining({ field: 'visibility', nextValue: 'private' }),
        expect.objectContaining({ field: 'visual', nextValue: 'темные окна; красная дверь' }),
        expect.objectContaining({ field: 'secrets', nextValue: 'не менять' }),
      ]),
    );

    const nextForm = proposal!.changes.reduce(applyLocationProposalChange, form);

    expect(nextForm).toMatchObject({
      name: 'Дом у дороги',
      label: 'Дом у дороги',
      visibility: 'private',
      attributes: {
        secrets: 'не менять',
        visual: 'темные окна; красная дверь',
      },
    });
  });

  it('builds save attributes and resolves legacy source node ids', () => {
    const form = createLocationForm(
      locationEntity({
        attributes: {
          sourceNodeId: 'map-node-1',
          visual: 'старое значение',
        },
      }),
    );

    expect(
      createLocationAttributes({
        draft: {
          ...form.attributes,
          secrets: '',
          visual: '  новые окна  ',
        },
        existingAttributes: {
          legacy: 'keep',
          secrets: 'remove me',
          // Легаси-ключ статусной модели: сериализация не должна переписывать его в сохранение.
          profileStatus: 'candidate',
        },
        name: 'Дом у дороги',
        sourceNodeId: 'map-node-1',
      }),
    ).toEqual({
      legacy: 'keep',
      name: 'Дом у дороги',
      sourceNodeId: 'map-node-1',
      storyLocationProfileVersion: 1,
      visual: 'новые окна',
    });
    expect(
      findLocationEntity(
        [
          locationEntity({ id: 'real-location', attributes: { sourceNodeId: 'map-node-1' } }),
          locationEntity({ id: 'other-location' }),
        ],
        'map-node-1',
      )?.id,
    ).toBe('real-location');
  });
});

function locationEntity(overrides: Partial<LocationEntity> = {}): LocationEntity {
  return {
    id: 'location-house',
    projectId: 'project-1',
    kindId: 'location',
    label: 'Старый дом',
    summary: 'Дом у дороги.',
    visibility: 'assistant-visible',
    status: 'active',
    attributes: {},
    refSlug: 'LC_DOM_1',
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function profileField(overrides: Partial<ProfileFieldSchema> = {}): ProfileFieldSchema {
  return {
    id: 'field-1',
    projectId: 'project-1',
    kindId: 'location',
    key: 'visual',
    label: 'visual',
    description: '',
    storagePath: 'attributes.visual',
    includeInContext: true,
    isEnabled: true,
    promptHint: '',
    sortOrder: 10,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
