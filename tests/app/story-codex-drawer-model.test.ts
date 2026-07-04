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
  describeStoryCodexEventContext,
  describeStoryCodexRelationContext,
  emptyStoryCodexEntityDraft,
  emptyStoryCodexEventDraft,
  firstPresentStoryCodexError,
  getStoryCodexEventStatusOptionLabel,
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
    reachJson: { all: true, holders: [] },
    sourceEntityId: 'character-anna',
    status: 'active',
    targetEntityId: 'character-player',
    updatedAt: timestamp,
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
    });
    expect(createStoryCodexEventDraft(event({ sceneKey: null, storyTime: null }))).toMatchObject({
      entityLinks: [{ entityId: 'character-anna', role: 'participant' }],
      sceneKey: '',
      storyTime: '',
    });
    expect(createStoryCodexRelationDraft([anna, player])).toEqual({
      id: null,
      relationType: '',
      secret: false,
      sourceEntityId: 'character-anna',
      targetEntityId: 'character-player',
    });
    expect(createStoryCodexRelationEditDraft(relation())).toMatchObject({
      id: 'relation-1',
      relationType: 'neighbor',
      secret: false,
    });
    expect(
      createStoryCodexRelationEditDraft(relation({ reachJson: { all: false, holders: [] } })),
    ).toMatchObject({
      secret: true,
    });
  });

  it('createStoryCodexRelationDraft prefills source from defaultSourceEntityId (Ф-relations-wiki 2b: "+ Связь" on the wiki)', () => {
    const anna = entity();
    const player = entity({ id: 'character-player', label: 'Игрок', refSlug: 'CH_PLAYER_1' });
    const rita = entity({ id: 'character-rita', label: 'Рита', refSlug: 'CH_RITA_1' });

    // Дефолт — не первая по списку сущность, а вторая (player) — доказывает, что source реально
    // берётся из параметра, а не из characters[0] по старой логике.
    expect(createStoryCodexRelationDraft([anna, player, rita], 'character-player')).toEqual({
      id: null,
      relationType: '',
      secret: false,
      sourceEntityId: 'character-player',
      // target — первая сущность из списка, ОТЛИЧНАЯ от source (anna, не rita) — форма не должна
      // открыться с source === target.
      targetEntityId: 'character-anna',
    });
  });

  it('createStoryCodexRelationDraft falls back to the first entity when defaultSourceEntityId is absent from the list', () => {
    const anna = entity();
    const player = entity({ id: 'character-player', label: 'Игрок', refSlug: 'CH_PLAYER_1' });

    // ID сущности вики отсутствует в списке (гонка/чужой проект) — тот же фолбэк, что и без
    // дефолта вовсе: "первые два по списку", а не падение/пустая связь.
    expect(createStoryCodexRelationDraft([anna, player], 'unknown-entity-id')).toEqual({
      id: null,
      relationType: '',
      secret: false,
      sourceEntityId: 'character-anna',
      targetEntityId: 'character-player',
    });
  });

  it('createStoryCodexRelationDraft keeps the prior "first two by list order" behavior when defaultSourceEntityId is omitted', () => {
    const anna = entity();
    const player = entity({ id: 'character-player', label: 'Игрок', refSlug: 'CH_PLAYER_1' });

    // Вызов драйвера кодекса (StoryCodexDrawer) без предзаполнения — прежнее поведение не сломано.
    expect(createStoryCodexRelationDraft([anna, player])).toEqual({
      id: null,
      relationType: '',
      secret: false,
      sourceEntityId: 'character-anna',
      targetEntityId: 'character-player',
    });
  });

  it('createStoryCodexRelationDraft handles a single-entity list without crashing (source === target, same as before)', () => {
    const anna = entity();

    expect(createStoryCodexRelationDraft([anna], 'character-anna')).toEqual({
      id: null,
      relationType: '',
      secret: false,
      sourceEntityId: 'character-anna',
      targetEntityId: 'character-anna',
    });
  });

  it('builds entity and agent save inputs from drafts', () => {
    expect(
      buildStoryCodexEntitySaveInput('story-project-1', {
        id: null,
        label: ' Мира ',
        summary: ' Новая соседка. ',
      }),
    ).toEqual({
      action: 'create',
      input: {
        attributes: { name: 'Мира' },
        kindId: 'character',
        label: 'Мира',
        projectId: 'story-project-1',
        summary: 'Новая соседка.',
      },
    });
    expect(
      buildStoryCodexEntitySaveInput('story-project-1', {
        id: 'character-anna',
        label: ' Анна ',
        summary: ' Обновлено. ',
      }),
    ).toEqual({
      action: 'update',
      input: {
        id: 'character-anna',
        label: 'Анна',
        projectId: 'story-project-1',
        summary: 'Обновлено.',
      },
    });
    expect(
      buildStoryCodexEntitySaveInput('story-project-1', {
        id: null,
        label: '   ',
        summary: '',
      }),
    ).toBeNull();
    expect(buildStoryCodexEnableAgentInput('story-project-1', entity())).toMatchObject({
      config: {
        displayName: 'Анна',
        enabled: true,
      },
      entityId: 'character-anna',
      projectId: 'story-project-1',
    });
  });

  it('builds event and relation save inputs with trimming, defaults and reach mapping', () => {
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
        secret: false,
        sourceEntityId: 'character-anna',
        targetEntityId: 'character-player',
      }),
    ).toEqual({
      action: 'create',
      input: {
        projectId: 'story-project-1',
        reachJson: { all: true, holders: [] },
        relationType: 'trust',
        sourceEntityId: 'character-anna',
        targetEntityId: 'character-player',
      },
    });
    expect(
      buildStoryCodexRelationSaveInput('story-project-1', {
        id: 'relation-1',
        relationType: ' neighbor ',
        secret: true,
        sourceEntityId: 'character-anna',
        targetEntityId: 'character-player',
      }),
    ).toEqual({
      action: 'update',
      input: {
        id: 'relation-1',
        projectId: 'story-project-1',
        reachJson: { all: false, holders: [] },
        relationType: 'neighbor',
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
    expect(firstPresentStoryCodexError([null, 'Не удалось сохранить персонажа.', null])).toBe(
      'Не удалось сохранить персонажа.',
    );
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
      describeStoryCodexRelationContext(
        relation({ reachJson: { all: false, holders: [] } }),
        entitiesById,
      ),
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
          // Сущности больше не несут отдельного уровня приватности (снос entity-visibility) —
          // единственная причина «не входит в контекст нарратора» для endpoint'а теперь статус.
          [player.id, entity({ ...player, status: 'archived' })],
        ]),
      ),
    ).toEqual({
      description: 'Одна из связанных записей не входит в контекст нарратора.',
      label: 'Не входит в контекст',
      tone: 'muted',
    });
  });

  it('keeps raw option values at the start and explains context effects', () => {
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
