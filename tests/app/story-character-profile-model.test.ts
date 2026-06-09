import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  createActiveProfileFieldDefinitions,
  createCharacterAttributes,
  createCharacterForm,
  profileFieldDefinitions,
  type CharacterEntity,
  type ProfileFieldSchema,
} from '@features/story/story-character-profile-model';
import {
  applyCharacterProposalChange,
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
      extras: 'любит чай',
      importance: 5,
      legacy: 'kept',
      name: 'Анна',
      role: 'соседка',
      sourceNodeId: 'node-anna',
      storyCharacterProfileVersion: 2,
    });
  });

  it('creates active field definitions from schema and falls back to the default profile', () => {
    expect(
      createActiveProfileFieldDefinitions([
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
        profileFieldSchema({ key: 'unknown', storagePath: 'attributes.unknown' }),
      ]),
    ).toEqual([
      expect.objectContaining({
        aiEditable: false,
        description: 'Роль в этой истории.',
        includeInContext: false,
        key: 'role',
        promptHint: 'keep compact',
      }),
      expect.objectContaining({ key: 'extras', rows: 4 }),
    ]);

    expect(createActiveProfileFieldDefinitions([])).toBe(profileFieldDefinitions);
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
    storagePath: 'attributes.role',
    description: '',
    promptHint: '',
    includeInContext: true,
    aiEditable: true,
    required: false,
    visibility: 'public',
    sortOrder: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
