import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  createActiveProfileFieldDefinitions,
  createStorylineAttributes,
  createStorylineForm,
  findStorylineEntity,
  profileFieldDefinitions,
} from '@features/story/story-storyline-screen-model';

type StorylineEntity = IpcResponse<'storyCodex:listEntities'>[number];
type ProfileFieldSchema = IpcResponse<'storyCodex:listProfileFields'>[number];

const timestamp = '2026-06-08T10:00:00.000Z';

describe('story storyline screen model', () => {
  it('normalizes legacy storyline attributes into the editable form draft', () => {
    const form = createStorylineForm(
      storylineEntity({
        label: 'Примирение брата и сестры',
        summary: 'Долгая линия про доверие в семье.',
        visibility: 'user-visible',
        attributes: {
          conflict: 'обида после исчезновения письма',
          entryPoint: 'Анна находит старый ключ',
          name: 'Доверие семьи',
          profileStatus: 'Подтверждено',
          progression: ['ключ найден', 'брат отказывается говорить'],
          question: 'Поверят ли они друг другу?',
          relatedEntities: ['Анна', 'Макс'],
          resolutionHint: 'примирение; открытый разрыв',
          sourceNodeId: 'storyline-node-1',
          status: 'спорная',
        },
      }),
    );

    expect(form).toMatchObject({
      label: 'Примирение брата и сестры',
      name: 'Доверие семьи',
      summary: 'Долгая линия про доверие в семье.',
      visibility: 'user-visible',
      attributes: {
        beats: 'ключ найден; брат отказывается говорить',
        dramatic_question: 'Поверят ли они друг другу?',
        engine: 'обида после исчезновения письма',
        entry_point: 'Анна находит старый ключ',
        related_entities: 'Анна; Макс',
        resolution_options: 'примирение; открытый разрыв',
        state: 'спорная',
      },
    });
    // Статусная модель сущностей снесена: легаси profileStatus из БД не попадает в драфт формы.
    expect(form.attributes).not.toHaveProperty('status');
    expect(form.attributes).not.toHaveProperty('profileStatus');
  });

  it('builds active profile fields from enabled codex field schemas', () => {
    const activeDefinitions = createActiveProfileFieldDefinitions([
      profileField({
        key: 'unknown_field',
        isEnabled: true,
        label: 'Unknown custom',
        sortOrder: 5,
        storagePath: 'attributes.unknown_field',
      }),
      profileField({
        key: 'beats',
        includeInContext: false,
        isEnabled: true,
        sortOrder: 10,
        storagePath: 'attributes.beats',
      }),
      profileField({
        key: 'engine',
        description: 'Что толкает линию вперед.',
        isEnabled: true,
        label: 'Движок линии',
        promptHint: 'short dramatic engine',
        sortOrder: 20,
        storagePath: 'attributes.engine',
      }),
      profileField({
        key: 'state',
        isEnabled: false,
        sortOrder: 1,
        storagePath: 'attributes.state',
      }),
    ]);

    expect(activeDefinitions.map((field) => field.key)).toEqual([
      'unknown_field',
      'beats',
      'engine',
    ]);
    expect(activeDefinitions[0]).toMatchObject({
      key: 'unknown_field',
      label: 'Unknown custom',
    });
    expect(activeDefinitions[1]).toMatchObject({
      includeInContext: false,
      key: 'beats',
      rows: 3,
    });
    expect(activeDefinitions[2]).toMatchObject({
      description: 'Что толкает линию вперед.',
      key: 'engine',
      label: 'Движок линии',
      promptHint: 'short dramatic engine',
    });
    expect(createActiveProfileFieldDefinitions([])).toBe(profileFieldDefinitions);
  });

  it('builds save attributes while trimming profile fields and removing legacy keys', () => {
    const form = createStorylineForm(
      storylineEntity({
        attributes: {
          beats: 'старые биты',
          engine: 'старое давление',
          profileStatus: 'draft',
          sourceNodeId: 'storyline-node-1',
        },
      }),
    );

    expect(
      createStorylineAttributes({
        draft: {
          ...form.attributes,
          beats: '',
          engine: '  новое давление  ',
          extras: '',
        },
        existingAttributes: {
          beats: 'remove me',
          conflict: 'legacy conflict',
          extras: 'remove me',
          legacy: 'keep',
          // Легаси-ключ статусной модели: сериализация не должна переписывать его в сохранение.
          profileStatus: 'confirmed',
          progression: 'legacy progression',
          resolution_hint: 'legacy resolution',
          role: 'legacy role',
          status: 'legacy status',
        },
        name: 'Доверие семьи',
        sourceNodeId: 'storyline-node-1',
      }),
    ).toEqual({
      engine: 'новое давление',
      legacy: 'keep',
      name: 'Доверие семьи',
      sourceNodeId: 'storyline-node-1',
      state: 'черновик',
      storyLineProfileVersion: 2,
    });
  });

  it('resolves storyline entities by direct id or legacy source node id', () => {
    expect(
      findStorylineEntity(
        [
          storylineEntity({
            id: 'real-storyline',
            attributes: { sourceNodeId: 'storyline-node-1' },
          }),
          storylineEntity({ id: 'other-storyline' }),
        ],
        'storyline-node-1',
      )?.id,
    ).toBe('real-storyline');

    expect(
      findStorylineEntity([storylineEntity({ id: 'direct-storyline' })], 'direct-storyline')?.id,
    ).toBe('direct-storyline');
  });
});

function storylineEntity(overrides: Partial<StorylineEntity> = {}): StorylineEntity {
  return {
    id: 'storyline-siblings',
    projectId: 'project-1',
    kindId: 'quest',
    label: 'Примирение брата и сестры',
    summary: 'Долгая линия про доверие.',
    visibility: 'assistant-visible',
    status: 'active',
    attributes: {},
    refSlug: 'QL_SIBLINGS_1',
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function profileField(overrides: Partial<ProfileFieldSchema> = {}): ProfileFieldSchema {
  return {
    id: 'field-1',
    projectId: 'project-1',
    kindId: 'quest',
    key: 'engine',
    label: 'engine',
    description: '',
    storagePath: 'attributes.engine',
    includeInContext: true,
    isEnabled: true,
    promptHint: '',
    sortOrder: 10,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
