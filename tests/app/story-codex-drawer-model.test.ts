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
  describeStoryCodexEntityContext,
  describeStoryCodexEventContext,
  describeStoryCodexRelationContext,
  describeStoryCodexVisibility,
  emptyStoryCodexEntityDraft,
  emptyStoryCodexEventDraft,
  firstPresentStoryCodexError,
  getStoryCodexEventStatusOptionLabel,
  getStoryCodexVisibilityOptionLabel,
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

  it('describes whether entities enter narrator context', () => {
    expect(describeStoryCodexEntityContext(entity())).toEqual({
      description: 'Активная запись видна ассистенту и попадет в контекст нарратора.',
      label: 'В контексте нарратора',
      tone: 'success',
    });
    expect(describeStoryCodexEntityContext(entity({ visibility: 'user-visible' }))).toMatchObject({
      label: 'В контексте нарратора',
      tone: 'success',
    });
    expect(describeStoryCodexEntityContext(entity({ visibility: 'private' }))).toEqual({
      description: 'Приватная запись доступна для просмотра, но скрыта от нарратора.',
      label: 'Не входит в контекст',
      tone: 'muted',
    });
    expect(describeStoryCodexEntityContext(entity({ status: 'archived' }))).toEqual({
      description: 'Архивная запись не используется при сборке текущего контекста.',
      label: 'Не входит в контекст',
      tone: 'muted',
    });
  });

  it('describes whether events enter project or current-scene context', () => {
    expect(describeStoryCodexEventContext(event({ sessionId: null }), 'scene-1')).toEqual({
      description: 'Канонное событие без сцены входит в общий канон проекта.',
      label: 'В проектном каноне',
      tone: 'success',
    });
    expect(describeStoryCodexEventContext(event({ sessionId: 'scene-1' }), 'scene-1')).toEqual({
      description: 'Канонное событие текущей сцены доступно нарратору.',
      label: 'В контексте сцены',
      tone: 'success',
    });
    expect(describeStoryCodexEventContext(event({ status: 'draft' }), 'scene-1')).toEqual({
      description: 'Черновое событие остается в Codex, но не входит в канон.',
      label: 'Черновик',
      tone: 'warning',
    });
    expect(describeStoryCodexEventContext(event({ status: 'alternate' }), 'scene-1')).toMatchObject(
      {
        label: 'Не входит в контекст',
        tone: 'muted',
      },
    );
    expect(describeStoryCodexEventContext(event({ status: 'archived' }), 'scene-1')).toMatchObject({
      label: 'Не входит в контекст',
      tone: 'muted',
    });
    expect(describeStoryCodexEventContext(event({ sessionId: 'scene-2' }), 'scene-1')).toEqual({
      description: 'Событие относится к другой сцене и не добавляется в текущий контекст.',
      label: 'Другая сцена',
      tone: 'muted',
    });
  });

  it('describes relation context only when relation and both endpoints are included', () => {
    const anna = entity();
    const player = entity({
      id: 'character-player',
      label: 'Игрок',
      refSlug: 'CH_PLAYER_1',
      summary: '',
    });
    const entitiesById = new Map([
      [anna.id, anna],
      [player.id, player],
    ]);

    expect(describeStoryCodexRelationContext(relation(), entitiesById)).toEqual({
      description: 'Активная связь между видимыми записями попадает в контекст нарратора.',
      label: 'В контексте нарратора',
      tone: 'success',
    });
    expect(
      describeStoryCodexRelationContext(relation({ visibility: 'private' }), entitiesById),
    ).toEqual({
      description: 'Приватная или архивная связь остается в Codex, но скрыта от нарратора.',
      label: 'Не входит в контекст',
      tone: 'muted',
    });
    expect(
      describeStoryCodexRelationContext(
        relation(),
        new Map([
          [anna.id, anna],
          [player.id, entity({ ...player, visibility: 'private' })],
        ]),
      ),
    ).toEqual({
      description: 'Одна из связанных записей не входит в контекст нарратора.',
      label: 'Не входит в контекст',
      tone: 'muted',
    });
  });

  it('keeps raw option values at the start and explains context effects', () => {
    expect(getStoryCodexVisibilityOptionLabel('assistant-visible')).toBe(
      'assistant-visible - narrator sees this',
    );
    expect(getStoryCodexVisibilityOptionLabel('user-visible')).toBe(
      'user-visible - narrator and player see this',
    );
    expect(getStoryCodexVisibilityOptionLabel('private')).toBe('private - hidden from narrator');
    expect(getStoryCodexEventStatusOptionLabel('canon')).toBe('canon - enters Story canon');
    expect(getStoryCodexEventStatusOptionLabel('draft')).toBe('draft - saved outside canon');
    expect(getStoryCodexEventStatusOptionLabel('alternate')).toBe(
      'alternate - kept as non-canon branch',
    );
    expect(getStoryCodexEventStatusOptionLabel('archived')).toBe(
      'archived - hidden from narrator context',
    );
  });
});
