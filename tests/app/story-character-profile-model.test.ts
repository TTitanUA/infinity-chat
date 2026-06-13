import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  characterGenderOptions,
  createActiveProfileFieldDefinitions,
  createCharacterAttributes,
  createCharacterForm,
  filterProfileFieldDefinitionsByGender,
  profileFieldDefinitions,
  type CharacterEntity,
  type ProfileFieldSchema,
} from '@features/story/story-character-profile-model';
import {
  applyCharacterAgentProposalChange,
  applyCharacterProposalChange,
  createCharacterAgentProposal,
  createCharacterProfileProposal,
} from '@features/story/story-character-profile-proposal-model';

type CharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];

const timestamp = '2026-06-09T10:00:00.000Z';

describe('story character profile model', () => {
  it('normalizes legacy attributes and creates trimmed save attributes', () => {
    const form = createCharacterForm(
      characterEntity({
        label: 'Анна',
        summary: 'Соседка с ключом.',
        attributes: {
          publicDescription: '28 лет; высокая; серые глаза',
          motivation: 'Найти письмо',
          notes: 'Любит крепкий чай.',
          profileStatus: 'Подтверждено',
          importance: 9,
        },
      }),
      characterAgent({
        displayName: 'Анна-агент',
        enabled: true,
        goals: ['Проверить героя', 'Проверить героя', 'Сохранить тайну'],
      }),
    );

    expect(form.attributes).toMatchObject({
      age: '28 лет',
      appearance: 'высокая; серые глаза',
      gender: 'Оно',
      goals: 'Найти письмо',
      importance: '5',
      status: 'confirmed',
    });
    expect(form.agent.goalsText).toBe('Проверить героя\nПроверить героя\nСохранить тайну');

    expect(
      createCharacterAttributes({
        draft: {
          ...form.attributes,
          appearance: '28 лет; высокая; серые глаза; шрам',
          attractiveness_level: '  7  ',
          extras: '  любит чай  ',
          importance: '9',
          role: ' соседка ',
        },
        existingAttributes: { legacy: 'kept' },
        name: ' Анна ',
        sourceNodeId: 'node-anna',
      }),
    ).toMatchObject({
      appearance: 'высокая; серые глаза; шрам',
      attractiveness_level: '7',
      extras: 'любит чай',
      importance: 5,
      legacy: 'kept',
      name: 'Анна',
      role: 'соседка',
      sourceNodeId: 'node-anna',
      storyCharacterProfileVersion: 2,
    });
  });

  it('normalizes character gender to the supported enum labels', () => {
    expect(characterGenderOptions.map((option) => option.value)).toEqual([
      'Мужчина',
      'Женщина',
      'Оно',
    ]);
    expect(
      createCharacterForm(characterEntity({ attributes: { gender: 'мужской' } }), null),
    ).toHaveProperty('attributes.gender', 'Мужчина');
    expect(
      createCharacterForm(characterEntity({ attributes: { gender: 'женский' } }), null),
    ).toHaveProperty('attributes.gender', 'Женщина');
    expect(
      createCharacterForm(characterEntity({ attributes: { gender: 'не указан' } }), null),
    ).toHaveProperty('attributes.gender', 'Оно');
  });

  it('creates active field definitions from schema and falls back to the default profile', () => {
    expect(
      createActiveProfileFieldDefinitions([
        profileFieldSchema({ key: 'name', sortOrder: 5, storagePath: 'attributes.name' }),
        profileFieldSchema({
          fieldType: 'select',
          key: 'gender',
          label: 'Пол',
          settings: { options: ['женский', 'мужской', 'не указан'] },
          sortOrder: 15,
          storagePath: 'attributes.gender',
          valueFormat: 'enum_one',
        }),
        profileFieldSchema({ key: 'extras', sortOrder: 20, storagePath: 'attributes.extras' }),
        profileFieldSchema({
          aiEditable: false,
          description: 'Роль в этой истории.',
          includeInContext: false,
          key: 'role',
          promptHint: 'keep compact',
          sortOrder: 10,
          storagePath: 'attributes.role',
        }),
        profileFieldSchema({
          key: 'unknown',
          label: 'unknown',
          sortOrder: 30,
          storagePath: 'attributes.unknown',
        }),
      ]),
    ).toEqual([
      expect.objectContaining({
        aiEditable: false,
        description: 'Роль в этой истории.',
        includeInContext: false,
        key: 'role',
        promptHint: 'keep compact',
      }),
      expect.objectContaining({
        fieldType: 'select',
        key: 'gender',
        settings: { options: ['Мужчина', 'Женщина', 'Оно'] },
        valueFormat: 'enum_one',
      }),
      expect.objectContaining({ key: 'extras', rows: 4 }),
      expect.objectContaining({
        aiEditable: true,
        fieldType: 'short_text',
        includeInContext: true,
        key: 'unknown',
        label: 'unknown',
        settings: {},
        valueFormat: 'free_text',
      }),
    ]);

    expect(createActiveProfileFieldDefinitions([])).toBe(profileFieldDefinitions);
  });

  it('keeps narrative name out of editable profile fields', () => {
    const definitions = createActiveProfileFieldDefinitions([
      profileFieldSchema({
        key: 'name',
        label: 'Имя',
        sortOrder: 10,
        storagePath: 'attributes.name',
      }),
      profileFieldSchema({
        key: 'age',
        label: 'Возраст',
        sortOrder: 20,
        storagePath: 'attributes.age',
      }),
    ]);

    expect(definitions.map((field) => field.key)).toEqual(['age']);
  });

  it('filters character profile definitions by normalized gender scope', () => {
    const definitions = createActiveProfileFieldDefinitions([
      profileFieldSchema({
        key: 'gender',
        label: 'Пол',
        genderScope: 'all',
        sortOrder: 10,
        storagePath: 'attributes.gender',
      }),
      profileFieldSchema({
        key: 'beard_style',
        label: 'Борода',
        genderScope: 'male',
        sortOrder: 20,
        storagePath: 'attributes.beard_style',
      }),
      profileFieldSchema({
        key: 'pregnancy_notes',
        label: 'Беременность',
        genderScope: 'female',
        sortOrder: 30,
        storagePath: 'attributes.pregnancy_notes',
      }),
      profileFieldSchema({
        key: 'extras',
        label: 'Заметки',
        genderScope: 'all',
        sortOrder: 40,
        storagePath: 'attributes.extras',
      }),
    ]);

    expect(
      filterProfileFieldDefinitionsByGender(definitions, 'Мужчина').map((field) => field.key),
    ).toEqual(['gender', 'beard_style', 'extras']);
    expect(
      filterProfileFieldDefinitionsByGender(definitions, 'Женщина').map((field) => field.key),
    ).toEqual(['gender', 'pregnancy_notes', 'extras']);
    expect(
      filterProfileFieldDefinitionsByGender(definitions, 'Оно').map((field) => field.key),
    ).toEqual(['gender', 'extras']);
  });

  it('turns assistant profile patches into proposals without duplicating age', () => {
    const form = createCharacterForm(
      characterEntity({
        attributes: {
          appearance: 'темные волосы',
          name: 'Анна',
        },
      }),
      null,
    );

    const proposal = createCharacterProfileProposal(
      {
        patch: {
          profile: {
            appearance: '30 лет; темные волосы; шрам на щеке',
          },
        },
        summary: 'Уточнить возраст и внешность.',
      },
      form,
      profileFieldDefinitions,
    );

    expect(proposal?.changes).toEqual([
      expect.objectContaining({ field: 'age', nextValue: '30 лет' }),
      expect.objectContaining({
        field: 'appearance',
        nextValue: 'темные волосы; шрам на щеке',
      }),
    ]);

    const nextForm = proposal!.changes.reduce(applyCharacterProposalChange, form);

    expect(nextForm.attributes.age).toBe('30 лет');
    expect(nextForm.attributes.appearance).toBe('темные волосы; шрам на щеке');
  });

  it('turns assistant agent patches into separate proposals and applies them to agent draft', () => {
    const form = createCharacterForm(
      characterEntity({
        attributes: { name: 'Артем' },
        summary: 'Главный герой.',
      }),
      null,
    );

    const proposal = createCharacterAgentProposal(
      {
        patch: {
          boundaries: 'Не раскрывать тайну без сцены.',
          displayName: 'Артем',
          enabled: true,
          goals: 'Защищать сестру\nДержать внутренний конфликт активным',
          privateNotes: 'Не подсказывать игроку скрытый финал.',
          publicPersona: 'Сдержанный мальчик, который старается казаться взрослым.',
        },
        summary: 'Заполнить агента Артема.',
      },
      form,
    );

    expect(proposal?.changes).toEqual([
      expect.objectContaining({ field: 'enabled', nextValue: 'Включен' }),
      expect.objectContaining({ field: 'publicPersona' }),
      expect.objectContaining({ field: 'goalsText' }),
      expect.objectContaining({ field: 'boundariesText' }),
      expect.objectContaining({ field: 'privateNotes' }),
    ]);

    const nextForm = proposal!.changes.reduce(applyCharacterAgentProposalChange, form);

    expect(nextForm.agent).toMatchObject({
      boundariesText: 'Не раскрывать тайну без сцены.',
      displayName: 'Артем',
      enabled: true,
      goalsText: 'Защищать сестру\nДержать внутренний конфликт активным',
      privateNotes: 'Не подсказывать игроку скрытый финал.',
      publicPersona: 'Сдержанный мальчик, который старается казаться взрослым.',
    });
  });
});

function characterEntity(overrides: Partial<CharacterEntity> = {}): CharacterEntity {
  return {
    id: 'character-anna',
    projectId: 'project-1',
    kindId: 'character',
    label: 'Анна',
    summary: 'Соседка.',
    visibility: 'assistant-visible',
    attributes: {},
    refSlug: 'CH_ANNA_1',
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function characterAgent(overrides: Partial<CharacterAgent> = {}): CharacterAgent {
  return {
    id: 'agent-anna',
    projectId: 'project-1',
    entityId: 'character-anna',
    enabled: false,
    displayName: 'Анна',
    publicPersona: '',
    privateNotes: '',
    goals: [],
    boundaries: [],
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function profileFieldSchema(overrides: Partial<ProfileFieldSchema> = {}): ProfileFieldSchema {
  return {
    id: 'field-role',
    projectId: 'project-1',
    kindId: 'character',
    key: 'role',
    label: 'role',
    fieldType: 'short_text',
    valueFormat: 'free_text',
    storagePath: 'attributes.role',
    description: '',
    promptHint: '',
    settings: {},
    includeInContext: true,
    genderScope: 'all',
    aiEditable: true,
    isEnabled: true,
    isRequired: false,
    isSystem: false,
    sortOrder: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
