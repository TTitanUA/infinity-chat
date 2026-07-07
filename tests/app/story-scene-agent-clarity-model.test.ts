import { describe, expect, it } from 'vitest';
import { buildStorySceneAgentClarityRows } from '@features/story/story-scene-agent-clarity-model';
import type { IpcResponse } from '@shared/ipc';

type CharacterEntity = IpcResponse<'storyCodex:listEntities'>[number];

const timestamp = '2026-06-10T07:00:00.000Z';

describe('story scene agent clarity model', () => {
  it('describes the scene controller for every character state', () => {
    const rows = buildStorySceneAgentClarityRows({
      characters: [
        character({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        character({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
        character({ id: 'draft', label: 'Черновик', refSlug: 'CH_DRAFT_1' }),
        character({ id: 'saved', label: 'Сохраненный', refSlug: 'CH_SAVED_1' }),
        character({ id: 'guest', label: 'Гость', refSlug: 'CH_GUEST_1' }),
        character({ id: 'unused', label: 'Не выбран', refSlug: 'CH_UNUSED_1' }),
      ],
      participantsText: 'CH_PLAYER_1\nМила\ndraft\nCH_SAVED_1',
      playerRoleEntityId: 'CH_PLAYER_1',
      playerRoleMode: 'character',
    });

    expect(rows.map((row) => row.character.id)).toEqual([
      'player',
      'mila',
      'draft',
      'saved',
      'guest',
      'unused',
    ]);

    expect(rowById(rows, 'player')).toMatchObject({
      isParticipant: true,
      selectedForScene: false,
      controller: {
        label: 'Игрок управляет',
        description: 'Игрок управляет персонажем в сцене.',
        tone: 'success',
      },
    });
    expect(rowById(rows, 'mila')).toMatchObject({
      isParticipant: true,
      selectedForScene: true,
      controller: {
        label: 'AI-персонаж сцены',
        description: 'Персонаж участвует в сцене и выбран для личного AI хода.',
        tone: 'success',
      },
    });
    expect(rowById(rows, 'draft')).toMatchObject({
      isParticipant: true,
      selectedForScene: true,
      controller: {
        label: 'AI-персонаж сцены',
        description: 'Персонаж участвует в сцене и выбран для личного AI хода.',
        tone: 'success',
      },
    });
    expect(rowById(rows, 'saved')).toMatchObject({
      isParticipant: true,
      selectedForScene: true,
      controller: {
        label: 'AI-персонаж сцены',
        description: 'Персонаж участвует в сцене и выбран для личного AI хода.',
        tone: 'success',
      },
    });
    expect(rowById(rows, 'guest')).toMatchObject({
      isParticipant: false,
      selectedForScene: false,
      controller: {
        label: 'Не выбран',
        description: 'Персонаж доступен, но не участвует в этой сцене.',
        tone: 'muted',
      },
    });
    expect(rowById(rows, 'unused')).toMatchObject({
      isParticipant: false,
      selectedForScene: false,
      controller: {
        label: 'Не выбран',
        description: 'Персонаж доступен, но не участвует в этой сцене.',
        tone: 'muted',
      },
    });

    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual([
        'character',
        'controller',
        'isParticipant',
        'selectedForScene',
      ]);
      expect(Object.keys(row.controller).sort()).toEqual(['description', 'label', 'tone']);
    }
  });
});

function rowById(rows: ReturnType<typeof buildStorySceneAgentClarityRows>, id: string) {
  const row = rows.find((item) => item.character.id === id);

  if (row === undefined) {
    throw new Error(`Missing row for ${id}`);
  }

  return row;
}

function character(overrides: Partial<CharacterEntity> = {}): CharacterEntity {
  return {
    id: 'mila',
    projectId: 'project-1',
    kindId: 'character',
    refSlug: 'CH_MILA_1',
    label: 'Мила',
    summary: 'Удерживает человеческий тон.',
    status: 'active',
    attributes: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
