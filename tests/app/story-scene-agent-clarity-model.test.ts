import { describe, expect, it } from 'vitest';
import { buildStorySceneAgentClarityRows } from '@features/story/story-scene-agent-clarity-model';
import type { IpcResponse } from '@shared/ipc';

type CharacterEntity = IpcResponse<'storyCodex:listEntities'>[number];
type CharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];

const timestamp = '2026-06-10T07:00:00.000Z';

describe('story scene agent clarity model', () => {
  it('describes scene controller and character-agent availability for every character state', () => {
    const rows = buildStorySceneAgentClarityRows({
      characters: [
        character({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        character({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
        character({ id: 'draft', label: 'Черновик', refSlug: 'CH_DRAFT_1' }),
        character({ id: 'saved', label: 'Сохраненный', refSlug: 'CH_SAVED_1' }),
        character({ id: 'guest', label: 'Гость', refSlug: 'CH_GUEST_1' }),
        character({ id: 'unused', label: 'Не выбран', refSlug: 'CH_UNUSED_1' }),
      ],
      characterAgents: [
        agent({ entityId: 'player', refSlug: 'CH_PLAYER_1', enabled: false, id: null }),
        agent({ entityId: 'mila', refSlug: 'CH_MILA_1', enabled: true, id: 'agent-mila' }),
        agent({ entityId: 'draft', refSlug: 'CH_DRAFT_1', enabled: false, id: null }),
        agent({ entityId: 'saved', refSlug: 'CH_SAVED_1', enabled: false, id: 'agent-saved' }),
        agent({ entityId: 'guest', refSlug: 'CH_GUEST_1', enabled: true, id: 'agent-guest' }),
        agent({ entityId: 'unused', refSlug: 'CH_UNUSED_1', enabled: false, id: null }),
      ],
      npcAgentsText: 'guest',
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
      agentStatus: {
        label: 'AI не выбран',
        description: 'Персонажем управляет игрок, отдельный AI ход не запускается.',
        tone: 'muted',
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
      agentStatus: {
        label: 'Агент включен',
        description: 'Агент уже включен и будет участвовать при старте сцены.',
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
      agentStatus: {
        label: 'Включится при запуске',
        description: 'Черновой агент выключен сейчас, но старт сцены включит его автоматически.',
        tone: 'warning',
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
      agentStatus: {
        label: 'Агент выключен',
        description: 'Сохраненный выключенный агент не включается автоматически при старте сцены.',
        tone: 'warning',
      },
    });
    expect(rowById(rows, 'guest')).toMatchObject({
      isParticipant: false,
      selectedForScene: true,
      controller: {
        label: 'Дополнительный AI-персонаж',
        description: 'Персонаж не участник сцены, но добавлен отдельным AI-персонажем.',
        tone: 'success',
      },
      agentStatus: {
        label: 'Агент включен',
        description: 'Агент уже включен и будет участвовать при старте сцены.',
        tone: 'success',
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
      agentStatus: {
        label: 'Доступен',
        description: 'Персонаж не выбран для AI хода в этой сцене.',
        tone: 'muted',
      },
    });

    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual([
        'agentStatus',
        'character',
        'controller',
        'isParticipant',
        'selectedForScene',
      ]);
      expect(Object.keys(row.controller).sort()).toEqual(['description', 'label', 'tone']);
      expect(Object.keys(row.agentStatus).sort()).toEqual(['description', 'label', 'tone']);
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
    visibility: 'assistant-visible',
    status: 'active',
    attributes: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function agent(overrides: Partial<CharacterAgent> = {}): CharacterAgent {
  return {
    id: 'agent-mila',
    projectId: 'project-1',
    entityId: 'mila',
    refSlug: 'CH_MILA_1',
    characterName: 'Мила',
    characterSummary: 'Удерживает человеческий тон.',
    enabled: true,
    displayName: 'Мила',
    publicPersona: 'Отвечает мягко.',
    goals: ['держать фокус'],
    boundaries: ['не ломать сцену'],
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
