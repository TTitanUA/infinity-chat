import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  clearStorySceneValidationError,
  createAssistantProfile,
  createSceneAssistantChatKey,
  createSceneForm,
  describeParticipantText,
  describeScenePhase,
  getSelectedParticipantCharacters,
  getStoryScenePhase,
  isSceneReferenceSelected,
  isStorySceneSession,
  updateSceneReferenceText,
} from '@features/story/story-scene-screen-model';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type Session = NonNullable<IpcResponse<'sessions:get'>>;
type StoryEntity = IpcResponse<'storyCodex:listEntities'>[number];

const timestamp = '2026-05-28T10:00:00.000Z';

describe('story scene screen model', () => {
  it('creates an editable scene form from a persisted draft setup', () => {
    const form = createSceneForm(
      session({
        title: 'Утро на кухне',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: {
              confirmed: false,
              confirmedAt: null,
              location: 'Кухня',
              participants: ['hero', 'mila'],
              npcAgents: [{ entityId: 'mila', enabled: true, agentMode: 'manual' }],
              openingSituation: 'Чайник уже свистит.',
              possibleDevelopments: ['звонок', 'письмо'],
              playerRoleEntityId: 'hero',
              playerRoleInstructions: 'Игрок действует через героя.',
              playerRoleLabel: 'Герой',
              playerRoleMode: 'character',
              softLengthTarget: { unit: 'turns', value: 6, note: 'спокойный темп' },
              references: {
                fileIds: ['file-1'],
                memoryItemIds: [],
                storyEntityIds: [],
                storyEventIds: [],
              },
            },
          },
        },
      }),
      [
        storyEntity({ id: 'hero', label: 'Герой', refSlug: 'CH_HERO_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
    );

    expect(form).toMatchObject({
      title: 'Утро на кухне',
      location: 'Кухня',
      participantsText: 'CH_HERO_1\nCH_MILA_1',
      npcAgentsText: 'CH_MILA_1',
      openingSituation: 'Чайник уже свистит.',
      possibleDevelopmentsText: 'звонок\nписьмо',
      playerRoleEntityId: 'hero',
      playerRoleMode: 'character',
      softLengthValue: '6',
      softLengthNote: 'спокойный темп',
      referenceFileIds: ['file-1'],
    });
  });

  it('builds assistant profile with entity directories and selected player refSlug', () => {
    const characters = [
      storyEntity({ id: 'hero', label: 'Герой', refSlug: 'CH_HERO_1' }),
      storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
    ];
    const locations = [
      storyEntity({
        id: 'kitchen',
        kindId: 'location',
        label: 'Кухня',
        refSlug: 'LC_KITCHEN_1',
      }),
    ];

    const profile = createAssistantProfile({
      characters,
      form: {
        ...createSceneForm(null),
        location: 'Кухня',
        openingSituation: 'Чайник уже свистит.',
        participantsText: 'CH_HERO_1\nCH_MILA_1',
        playerRoleEntityId: 'hero',
        playerRoleInstructions: 'Игрок действует через героя.',
        playerRoleLabel: 'Герой',
        playerRoleMode: 'character',
        title: 'Утро на кухне',
      },
      locations,
      project: project(),
      sceneId: 'scene-1',
    });

    expect(profile).toMatchObject({
      location: 'Кухня',
      playerRoleRefSlug: 'CH_HERO_1',
      projectTitle: 'Тихий город',
      sceneId: 'scene-1',
      title: 'Утро на кухне',
      availableCharacters: [
        { label: 'Герой', refSlug: 'CH_HERO_1' },
        { label: 'Мила', refSlug: 'CH_MILA_1' },
      ],
      availableLocations: [{ label: 'Кухня', refSlug: 'LC_KITCHEN_1' }],
    });
    expect(profile.entityReferenceDirectory).toContain('Герой (CH_HERO_1) - character');
    expect(profile.entityReferenceDirectory).toContain('Кухня (LC_KITCHEN_1) - location');
  });

  it('updates and resolves scene participant references by refSlug, id and label', () => {
    const characters = [
      storyEntity({ id: 'hero', label: 'Герой', refSlug: 'CH_HERO_1' }),
      storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
    ];

    expect(updateSceneReferenceText('CH_HERO_1\nCH_MILA_1', 'CH_MILA_1', false)).toBe('CH_HERO_1');
    expect(updateSceneReferenceText('CH_HERO_1', 'CH_MILA_1', true)).toBe('CH_HERO_1\nCH_MILA_1');
    expect(isSceneReferenceSelected('hero\nМила', characters[0]!)).toBe(true);
    expect(isSceneReferenceSelected('hero\nМила', characters[1]!)).toBe(true);
    expect(getSelectedParticipantCharacters('CH_MILA_1\nhero\nCH_MILA_1', characters)).toEqual([
      characters[1],
      characters[0],
    ]);
    expect(describeParticipantText('CH_MILA_1\nmissing-id', characters)).toBe(
      'Мила (CH_MILA_1), Неизвестная сущность',
    );
  });

  it('reads scene phase and session kind defensively', () => {
    expect(
      getStoryScenePhase(
        session({ settings: { story: { sessionKind: 'scene', phase: 'ready' } } }),
      ),
    ).toBe('ready');
    expect(getStoryScenePhase(session({ settings: {} }))).toBe('draft');
    expect(isStorySceneSession(session())).toBe(true);
    expect(isStorySceneSession(session({ settings: { story: { sessionKind: 'chat' } } }))).toBe(
      false,
    );
    expect(describeScenePhase('completed')).toBe('Завершена');
    expect(describeScenePhase('playing')).toBe('Идет');
    expect(describeScenePhase('ready')).toBe('Готова');
    expect(describeScenePhase('unknown')).toBe('Черновик');
    expect(createSceneAssistantChatKey(' Scene 1 / Draft ')).toBe('story-scene-scene-1-draft');
  });

  it('clears one validation error while preserving unchanged error state', () => {
    const errors = {
      location: 'locationRequired',
      participantsText: 'participantsRequired',
    } as const;
    const clearedErrors = clearStorySceneValidationError(errors, 'location');

    expect(clearedErrors).toEqual({
      participantsText: 'participantsRequired',
    });
    expect(clearedErrors).not.toBe(errors);
    expect(clearStorySceneValidationError(errors, 'npcAgentsText')).toBe(errors);
  });
});

function project(overrides: Partial<StoryProject> = {}): StoryProject {
  return {
    id: 'project-1',
    type: 'interactive-story',
    title: 'Тихий город',
    language: 'ru',
    nsfw: false,
    tags: [],
    status: 'active',
    providerId: null,
    chatModelId: null,
    embeddingModelId: null,
    rerankerModelId: null,
    settings: {},
    storySetup: {
      draftMarkdown: '',
      setupPhase: 'ready',
      templateId: 'slice-of-life',
    },
    createdAt: timestamp,
    updatedAt: timestamp,
    lastOpenedAt: null,
    ...overrides,
  };
}

function session(overrides: Partial<Session> = {}): Session {
  return {
    id: 'scene-1',
    projectId: 'project-1',
    title: 'Сцена',
    status: 'active',
    settings: {
      story: {
        sessionKind: 'scene',
        phase: 'draft',
        preparationRequired: true,
      },
    },
    createdAt: timestamp,
    updatedAt: timestamp,
    lastMessageAt: null,
    ...overrides,
  };
}

function storyEntity(overrides: Partial<StoryEntity> = {}): StoryEntity {
  return {
    id: 'hero',
    projectId: 'project-1',
    kindId: 'character',
    label: 'Герой',
    summary: 'Главный участник сцены.',
    visibility: 'assistant-visible',
    status: 'active',
    attributes: {},
    refSlug: 'CH_HERO_1',
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
