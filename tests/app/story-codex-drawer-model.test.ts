import { describe, expect, it } from 'vitest';
import {
  buildStoryCodexEnableAgentInput,
  buildStoryCodexEntitySaveInput,
  buildStoryCodexEventSaveInput,
  buildStoryCodexRelationSaveInput,
  createStoryCodexEntityDraft,
  createStoryCodexEventDraft,
  createStoryCodexRelationDraft,
  createStoryCodexRelationEditDraft,
  describeStoryCodexVisibility,
  emptyStoryCodexEntityDraft,
  emptyStoryCodexEventDraft,
  firstPresentStoryCodexError,
  normalizeStoryCodexEventLinks,
  type StoryCodexCharacterEntity,
  type StoryCodexEvent,
  type StoryCodexRelation,
} from '@features/story/story-codex-drawer-model';

const timestamp = '2026-05-25T10:00:00.000Z';

function entity(overrides: Partial<StoryCodexCharacterEntity> = {}): StoryCodexCharacterEntity {
  return {
    attributes: {},
    createdAt: timestamp,
    id: 'character-anna',
    kindId: 'character',
    label: 'Анна',
    projectId: 'story-project-1',
    refSlug: 'CH_ANNA_1',
    status: 'active',
    summary: 'Соседка из квартиры напротив.',
    updatedAt: timestamp,
    visibility: 'assistant-visible',
    ...overrides,
  };
}

function event(overrides: Partial<StoryCodexEvent> = {}): StoryCodexEvent {
  return {
    attributes: {},
    createdAt: timestamp,
    entityLinks: [{ entityId: 'character-anna', eventId: 'event-1', role: 'participant' }],
    id: 'event-1',
    projectId: 'story-project-1',
    sceneKey: 'kitchen',
    sessionId: 'scene-1',
    sourceMessageId: null,
    status: 'canon',
    storyTime: 'утро',
    summary: 'Анна поставила чай на стол.',
    ...overrides,
  };
}

function relation(overrides: Partial<StoryCodexRelation> = {}): StoryCodexRelation {
  return {
    attributes: {},
    createdAt: timestamp,
    id: 'relation-1',
    projectId: 'story-project-1',
    relationType: 'neighbor',
    sourceEntityId: 'character-anna',
    status: 'active',
    strength: 1,
    targetEntityId: 'character-player',
    updatedAt: timestamp,
    visibility: 'assistant-visible',
    ...overrides,
  };
}

describe('story codex drawer model', () => {
  it('creates empty and edit drafts for codex rows', () => {
    const anna = entity();
    const player = entity({
      id: 'character-player',
      label: 'Игрок',
      refSlug: 'CH_PLAYER_1',
      summary: '',
    });

    expect(emptyStoryCodexEntityDraft).toEqual({
      id: null,
      label: '',
      summary: '',
      visibility: 'assistant-visible',
    });
    expect(emptyStoryCodexEventDraft).toMatchObject({
      entityLinks: [],
      id: null,
      status: 'canon',
    });
    expect(createStoryCodexEntityDraft(anna)).toEqual({
      id: 'character-anna',
      label: 'Анна',
      summary: 'Соседка из квартиры напротив.',
      visibility: 'assistant-visible',
    });
    expect(createStoryCodexEventDraft(event({ sceneKey: null, storyTime: null }))).toMatchObject({
      entityLinks: [{ entityId: 'character-anna', role: 'participant' }],
      sceneKey: '',
      storyTime: '',
    });
    expect(createStoryCodexRelationDraft([anna, player])).toEqual({
      id: null,
      relationType: '',
      sourceEntityId: 'character-anna',
      strength: '0',
      targetEntityId: 'character-player',
      visibility: 'assistant-visible',
    });
    expect(createStoryCodexRelationEditDraft(relation())).toMatchObject({
      id: 'relation-1',
      relationType: 'neighbor',
      strength: '1',
    });
  });

  it('builds entity and agent save inputs from drafts', () => {
    expect(
      buildStoryCodexEntitySaveInput('story-project-1', {
        id: null,
        label: ' Мира ',
        summary: ' Новая соседка. ',
        visibility: 'user-visible',
      }),
    ).toEqual({
      action: 'create',
      input: {
        attributes: { name: 'Мира' },
        kindId: 'character',
        label: 'Мира',
        projectId: 'story-project-1',
        summary: 'Новая соседка.',
        visibility: 'user-visible',
      },
    });
    expect(
      buildStoryCodexEntitySaveInput('story-project-1', {
        id: 'character-anna',
        label: ' Анна ',
        summary: ' Обновлено. ',
        visibility: 'private',
      }),
    ).toEqual({
      action: 'update',
      input: {
        id: 'character-anna',
        label: 'Анна',
        projectId: 'story-project-1',
        summary: 'Обновлено.',
        visibility: 'private',
      },
    });
    expect(
      buildStoryCodexEntitySaveInput('story-project-1', {
        id: null,
        label: '   ',
        summary: '',
        visibility: 'assistant-visible',
      }),
    ).toBeNull();
    expect(buildStoryCodexEnableAgentInput('story-project-1', entity())).toMatchObject({
      config: {
        displayName: 'Анна',
        enabled: true,
        privateNotes: '',
        publicPersona: 'Соседка из квартиры напротив.',
      },
      entityId: 'character-anna',
      projectId: 'story-project-1',
    });
  });

  it('builds event and relation save inputs with trimming, defaults and strength clamping', () => {
    expect(
      buildStoryCodexEventSaveInput('story-project-1', 'scene-1', {
        entityLinks: [
          { entityId: 'character-anna', role: ' witness ' },
          { entityId: 'character-player', role: '   ' },
        ],
        id: null,
        sceneKey: ' kitchen ',
        status: 'canon',
        storyTime: ' morning ',
        summary: ' Игрок заметил письмо. ',
      }),
    ).toEqual({
      action: 'create',
      input: {
        entityLinks: [
          { entityId: 'character-anna', role: 'witness' },
          { entityId: 'character-player', role: 'participant' },
        ],
        projectId: 'story-project-1',
        sceneKey: 'kitchen',
        sessionId: 'scene-1',
        status: 'canon',
        storyTime: 'morning',
        summary: 'Игрок заметил письмо.',
      },
    });
    expect(
      buildStoryCodexEventSaveInput('story-project-1', null, {
        entityLinks: [],
        id: 'event-1',
        sceneKey: '   ',
        status: 'alternate',
        storyTime: '   ',
        summary: ' Переписано. ',
      }),
    ).toEqual({
      action: 'update',
      input: {
        entityLinks: [],
        id: 'event-1',
        projectId: 'story-project-1',
        sceneKey: null,
        status: 'alternate',
        storyTime: null,
        summary: 'Переписано.',
      },
    });
    expect(
      buildStoryCodexRelationSaveInput('story-project-1', {
        id: null,
        relationType: ' trust ',
        sourceEntityId: 'character-anna',
        strength: '500',
        targetEntityId: 'character-player',
        visibility: 'assistant-visible',
      }),
    ).toEqual({
      action: 'create',
      input: {
        projectId: 'story-project-1',
        relationType: 'trust',
        sourceEntityId: 'character-anna',
        strength: 100,
        targetEntityId: 'character-player',
        visibility: 'assistant-visible',
      },
    });
    expect(
      buildStoryCodexRelationSaveInput('story-project-1', {
        id: 'relation-1',
        relationType: ' neighbor ',
        sourceEntityId: 'character-anna',
        strength: 'bad',
        targetEntityId: 'character-player',
        visibility: 'private',
      }),
    ).toEqual({
      action: 'update',
      input: {
        id: 'relation-1',
        projectId: 'story-project-1',
        relationType: 'neighbor',
        strength: 0,
        visibility: 'private',
      },
    });
  });

  it('normalizes display helpers without React state', () => {
    expect(
      normalizeStoryCodexEventLinks([
        { entityId: 'character-anna', role: ' observer ' },
        { entityId: 'character-player', role: '' },
      ]),
    ).toEqual([
      { entityId: 'character-anna', role: 'observer' },
      { entityId: 'character-player', role: 'participant' },
    ]);
    expect(describeStoryCodexVisibility('assistant-visible')).toBe('Видно ассистенту');
    expect(describeStoryCodexVisibility('user-visible')).toBe('Видно игроку');
    expect(describeStoryCodexVisibility('private')).toBe('Приватно');
    expect(firstPresentStoryCodexError([null, 'Не удалось сохранить персонажа.', null])).toBe(
      'Не удалось сохранить персонажа.',
    );
  });
});
