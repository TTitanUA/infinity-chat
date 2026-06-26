import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  applyCharacterProposalChange,
  createAssistantProfile,
  createCharacterForm,
  createCharacterProfileProposal,
  createRelationRows,
  profileFieldDefinitions,
} from '@features/story/story-character-screen-model';

type CharacterEntity = IpcResponse<'storyCodex:listEntities'>[number];
type CharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];
type StoryRelation = IpcResponse<'storyCodex:listRelations'>[number];

const timestamp = '2026-05-27T10:00:00.000Z';

describe('story character screen model', () => {
  it('normalizes legacy character attributes into the editable form draft', () => {
    const form = createCharacterForm(
      characterEntity({
        label: 'Анна',
        summary: 'Соседка с ключом от старого дома.',
        visibility: 'user-visible',
        attributes: {
          publicDescription: '28 лет; высокая; серые глаза',
          motivation: 'Найти письмо',
          relationshipNotes: 'Доверяет герою не полностью.',
          notes: 'Любит крепкий чай.',
          arc: 'Постепенно говорит правду.',
          secrets: 'Знает, кто спрятал письмо.',
          profileStatus: 'Подтверждено',
          importance: 9,
        },
      }),
      characterAgent({
        displayName: 'Анна-агент',
        enabled: true,
        goals: ['Проверить героя', 'Сохранить тайну'],
        boundaries: ['Не раскрывать письмо'],
      }),
    );

    expect(form).toMatchObject({
      label: 'Анна',
      name: 'Анна',
      summary: 'Соседка с ключом от старого дома.',
      visibility: 'user-visible',
      attributes: {
        age: '28 лет',
        appearance: 'высокая; серые глаза',
        extras: 'Любит крепкий чай.\nПостепенно говорит правду.\nЗнает, кто спрятал письмо.',
        goals: 'Найти письмо',
        importance: '5',
        relations_summary: 'Доверяет герою не полностью.',
        status: 'confirmed',
      },
      agent: {
        boundariesText: 'Не раскрывать письмо',
        displayName: 'Анна-агент',
        enabled: true,
        goalsText: 'Проверить героя\nСохранить тайну',
      },
    });
  });

  it('turns assistant profile patches into accept/reject changes without duplicating age in appearance', () => {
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
      expect.objectContaining({
        field: 'age',
        nextValue: '30 лет',
        previousValue: '',
      }),
      expect.objectContaining({
        field: 'appearance',
        nextValue: 'темные волосы; шрам на щеке',
        previousValue: 'темные волосы',
      }),
    ]);

    const nextForm = proposal!.changes.reduce(applyCharacterProposalChange, form);

    expect(nextForm.attributes.age).toBe('30 лет');
    expect(nextForm.attributes.appearance).toBe('темные волосы; шрам на щеке');
  });

  it('proposes per-field visibility changes (Ф6) and applies them to the visibility map', () => {
    const form = createCharacterForm(
      characterEntity({ attributes: { name: 'Анна', appearance: 'темные волосы' } }),
      null,
    );

    const proposal = createCharacterProfileProposal(
      {
        patch: { fieldVisibility: { appearance: 'private' } },
        summary: 'Скрыть внешность как секрет.',
      },
      form,
      profileFieldDefinitions,
    );

    expect(proposal?.changes).toEqual([
      expect.objectContaining({
        field: 'appearance',
        id: 'appearance:visibility',
        kind: 'visibility',
        nextValue: 'private',
        previousValue: 'public',
      }),
    ]);

    const nextForm = proposal!.changes.reduce(applyCharacterProposalChange, form);

    expect(nextForm.attributeVisibility.appearance).toBe('private');
    // Значение поля не тронуто — менялась только видимость.
    expect(nextForm.attributes.appearance).toBe('темные волосы');
  });

  it('drops a per-field visibility patch that matches the current resolved visibility', () => {
    const form = createCharacterForm(characterEntity({ attributes: { name: 'Анна' } }), null);

    // goals по умолчанию private → предложение private не создаёт изменения.
    const proposal = createCharacterProfileProposal(
      { patch: { fieldVisibility: { goals: 'private' } }, summary: 'Без изменений.' },
      form,
      profileFieldDefinitions,
    );

    expect(proposal).toBeNull();
  });

  it('uses narrative names in the character assistant profile identity', () => {
    const form = createCharacterForm(
      characterEntity({
        attributes: { name: 'Артем' },
        label: 'Протагонист',
        refSlug: 'CH_PROTAGONIST_1',
      }),
      null,
    );
    const profile = createAssistantProfile(
      form,
      'character-protagonist',
      'CH_PROTAGONIST_1',
      profileFieldDefinitions,
    );

    expect(profile.displayName).toBe('Артем (роль: Протагонист, ref: CH_PROTAGONIST_1)');
  });

  it('formats character relation rows with ref slugs and unknown placeholders', () => {
    expect(
      createRelationRows({
        characterId: 'character-anna',
        characters: [
          characterEntity({ id: 'character-anna', label: 'Анна', refSlug: 'CH_ANNA_1' }),
          characterEntity({ id: 'character-max', label: 'Макс', refSlug: 'CH_MAX_1' }),
        ],
        relations: [
          relation({
            id: 'relation-1',
            relationType: 'Друг',
            sourceEntityId: 'character-anna',
            targetEntityId: 'character-max',
          }),
          relation({
            id: 'relation-2',
            relationType: 'Должник',
            sourceEntityId: 'missing-character',
            targetEntityId: 'character-anna',
          }),
          relation({
            id: 'relation-3',
            sourceEntityId: 'other-character',
            targetEntityId: 'third-character',
          }),
        ],
      }),
    ).toEqual([
      {
        id: 'relation-1',
        label: 'Друг',
        meta: 'Анна (CH_ANNA_1) -> Макс (CH_MAX_1)',
      },
      {
        id: 'relation-2',
        label: 'Должник',
        meta: 'Неизвестная сущность -> Анна (CH_ANNA_1)',
      },
    ]);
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
    goals: [],
    boundaries: [],
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function relation(overrides: Partial<StoryRelation> = {}): StoryRelation {
  return {
    id: 'relation-1',
    projectId: 'project-1',
    sourceEntityId: 'character-anna',
    targetEntityId: 'character-max',
    relationType: 'Друг',
    summary: '',
    visibility: 'assistant-visible',
    attributes: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
