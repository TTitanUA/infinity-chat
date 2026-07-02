import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  applyGroupProposalChange,
  createActiveProfileFieldDefinitions,
  createAssistantProfile,
  createGroupAttributes,
  createGroupForm,
  createGroupProfileProposal,
  findGroupEntity,
  profileFieldDefinitions,
} from '@features/story/story-group-screen-model';

type GroupEntity = IpcResponse<'storyCodex:listEntities'>[number];
type ProfileFieldSchema = IpcResponse<'storyCodex:listProfileFields'>[number];

const timestamp = '2026-05-29T10:00:00.000Z';

describe('story group screen model', () => {
  it('normalizes group attributes into the editable form draft', () => {
    const form = createGroupForm(
      groupEntity({
        label: 'Соседи',
        summary: 'Люди вокруг старого дома.',
        visibility: 'user-visible',
        attributes: {
          name: 'Соседи у дороги',
          profileStatus: 'confirmed',
          type: 'community',
          members_summary: ['Анна', 'Марта'],
          rules: true,
          sourceNodeId: 'group-node-1',
        },
      }),
    );

    expect(form).toMatchObject({
      label: 'Соседи',
      name: 'Соседи у дороги',
      summary: 'Люди вокруг старого дома.',
      visibility: 'user-visible',
      attributes: {
        members_summary: 'Анна; Марта',
        rules: 'true',
        type: 'community',
      },
    });
    // Статусная модель сущностей снесена: легаси profileStatus из БД не попадает в драфт формы.
    expect(form.attributes).not.toHaveProperty('status');
    expect(form.attributes).not.toHaveProperty('profileStatus');
  });

  it('builds active assistant profile fields from enabled codex field schemas', () => {
    const activeDefinitions = createActiveProfileFieldDefinitions([
      profileField({
        key: 'role',
        description: 'Зачем группа нужна истории.',
        isEnabled: true,
        label: 'Role custom',
        promptHint: 'compact story function',
        sortOrder: 20,
        storagePath: 'attributes.role',
      }),
      profileField({
        key: 'conflicts',
        includeInContext: false,
        isEnabled: true,
        sortOrder: 10,
        storagePath: 'attributes.conflicts',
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
      'conflicts',
      'role',
    ]);
    expect(activeDefinitions[0]).toMatchObject({
      key: 'unknown_field',
      label: 'Unknown custom',
    });
    expect(activeDefinitions[1]).toMatchObject({
      includeInContext: false,
      key: 'conflicts',
      rows: 3,
    });
    expect(activeDefinitions[2]).toMatchObject({
      description: 'Зачем группа нужна истории.',
      key: 'role',
      promptHint: 'compact story function',
    });
  });

  it('builds assistant profile and omits fields excluded from context', () => {
    const form = createGroupForm(
      groupEntity({
        attributes: {
          name: 'Соседи у дороги',
          conflicts: 'боятся старого дома',
          profileStatus: 'confirmed',
          role: 'давление на героиню',
        },
      }),
    );

    const profile = createAssistantProfile(form, 'group-node-1', 'GR_NEIGHBORS_1', [
      { ...profileFieldDefinitions[2]!, includeInContext: true },
      { ...profileFieldDefinitions[5]!, includeInContext: false },
    ]);

    expect(profile).toMatchObject({
      displayName: 'Соседи (GR_NEIGHBORS_1)',
      id: 'group-node-1',
      name: 'Соседи у дороги',
      refSlug: 'GR_NEIGHBORS_1',
      visibility: 'assistant-visible',
    });
    expect(profile).not.toHaveProperty('status');
    expect(profile.profile).toEqual({ role: 'давление на героиню' });
    expect(profile.fields).toEqual([
      expect.objectContaining({ key: 'role', includeInContext: true }),
      expect.objectContaining({ key: 'conflicts', includeInContext: false }),
    ]);
  });

  it('creates and applies profile proposal changes using editable fields only', () => {
    const form = createGroupForm(
      groupEntity({
        attributes: {
          name: 'Соседи',
          conflicts: 'старый спор',
          profileStatus: 'draft',
          role: 'фон деревни',
        },
      }),
    );
    const proposal = createGroupProfileProposal(
      {
        patch: {
          name: 'Соседи у дороги',
          profile: {
            conflicts: 'не менять',
            role: 'давят на Анну',
          },
          visibility: 'private',
        },
        summary: 'Уточнить группу.',
      },
      form,
      [
        { ...profileFieldDefinitions[2]!, key: 'role' },
        { ...profileFieldDefinitions[5]!, key: 'conflicts' },
      ],
    );

    expect(proposal?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'name', nextValue: 'Соседи у дороги' }),
        expect.objectContaining({ field: 'visibility', nextValue: 'private' }),
        expect.objectContaining({ field: 'role', nextValue: 'давят на Анну' }),
        expect.objectContaining({ field: 'conflicts', nextValue: 'не менять' }),
      ]),
    );

    const nextForm = proposal!.changes.reduce(applyGroupProposalChange, form);

    expect(nextForm).toMatchObject({
      label: 'Соседи у дороги',
      name: 'Соседи у дороги',
      visibility: 'private',
      attributes: {
        conflicts: 'не менять',
        role: 'давят на Анну',
      },
    });
  });

  it('builds save attributes and resolves legacy source node ids', () => {
    const form = createGroupForm(
      groupEntity({
        attributes: {
          sourceNodeId: 'group-node-1',
          role: 'старое значение',
        },
      }),
    );

    expect(
      createGroupAttributes({
        draft: {
          ...form.attributes,
          conflicts: '',
          role: '  держат слухи деревни  ',
        },
        existingAttributes: {
          legacy: 'keep',
          conflicts: 'remove me',
          // Легаси-ключ статусной модели: сериализация не должна переписывать его в сохранение.
          profileStatus: 'candidate',
        },
        name: 'Соседи у дороги',
        sourceNodeId: 'group-node-1',
      }),
    ).toEqual({
      legacy: 'keep',
      name: 'Соседи у дороги',
      role: 'держат слухи деревни',
      sourceNodeId: 'group-node-1',
      storyGroupProfileVersion: 1,
    });
    expect(
      findGroupEntity(
        [
          groupEntity({ id: 'real-group', attributes: { sourceNodeId: 'group-node-1' } }),
          groupEntity({ id: 'other-group' }),
        ],
        'group-node-1',
      )?.id,
    ).toBe('real-group');
  });
});

function groupEntity(overrides: Partial<GroupEntity> = {}): GroupEntity {
  return {
    id: 'group-neighbors',
    projectId: 'project-1',
    kindId: 'faction',
    label: 'Соседи',
    summary: 'Люди рядом со старым домом.',
    visibility: 'assistant-visible',
    status: 'active',
    attributes: {},
    refSlug: 'GR_NEIGHBORS_1',
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function profileField(overrides: Partial<ProfileFieldSchema> = {}): ProfileFieldSchema {
  return {
    id: 'field-1',
    projectId: 'project-1',
    kindId: 'faction',
    key: 'role',
    label: 'role',
    description: '',
    storagePath: 'attributes.role',
    includeInContext: true,
    isEnabled: true,
    promptHint: '',
    sortOrder: 10,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
