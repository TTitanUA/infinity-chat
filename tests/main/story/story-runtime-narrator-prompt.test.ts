// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type { ProjectRow, SessionRow } from '@main/db/schema';
import { buildStoryNarratorSystemPrompt } from '@main/story/story-runtime-narrator-prompt';
import type { StoryRuntimeEntityRef } from '@main/story/story-runtime-context';
import type { StoryCharacterAgentIntent } from '@shared/story-character-agents';
import type { StoryMechanicsState } from '@shared/story-state';
import type {
  StoryProjectSettings,
  StoryScenePreparation,
  StorySceneSessionSettings,
} from '@shared/story-settings';

describe('story runtime narrator prompt', () => {
  it('starts with story narration contract before project and scene setup', () => {
    const prompt = buildStoryNarratorSystemPrompt(promptFixture());

    expect(prompt).toMatch(
      /^Ты русский нарратор интерактивной истории о повседневной жизни \(slice-of-life\)\./,
    );
    expect(prompt).toContain('Контракт нарратива:');
    expect(prompt.indexOf('Контракт нарратива:')).toBeLessThan(
      prompt.indexOf('Story project setup:'),
    );
    expect(prompt.indexOf('Story project setup:')).toBeLessThan(prompt.indexOf('Scene setup:'));
    expect(prompt).toContain(
      'scenePriorityPolicy: Scene setup задает старт сцены и важнее общей памяти проекта при конфликте; но текущее состояние сцены и недавние ходы важнее стартовой заготовки, когда сцена уже продвинулась (актуальная локация, уже сыгранные события, полученные ответы).',
    );
    expect(prompt).toContain(
      '- Scene setup (location, openingSituation) задает только начало сцены; если сцена уже сдвинулась',
    );
    expect(prompt).not.toContain('assistant should');
  });

  it('uses current scene player role policy label and ref over legacy project player role', () => {
    const prompt = buildStoryNarratorSystemPrompt(promptFixture());

    expect(prompt).toContain('legacyProjectPlayerRole: LEGACY_PLAYER_ROLE');
    expect(prompt).toContain('playerRole.refSlug: CH_HERO_1');
    expect(prompt).toContain('playerRole.label: SCENE_ROLE_LABEL');
    expect(prompt).toContain(
      'playerRolePolicy: текущая роль игрока берется из sceneSetup.playerRole и переопределяет legacyProjectPlayerRole.',
    );
  });

  it('keeps choices debug and mechanics separate from visible prose', () => {
    const prompt = buildStoryNarratorSystemPrompt(promptFixture());

    expect(prompt).toContain('Варианты действий генерируются отдельным служебным запросом');
    expect(prompt).toContain(
      'не выводи варианты действий, состояние сцены, debug-поля или metadata',
    );
    expect(prompt).toContain(
      'sceneStatePolicy: это актуальная непрерывность сцены; при конфликте со стартовой Scene setup',
    );
    expect(prompt).toContain('scene.location: SCENE_LOCATION_MARKER (текущая локация');
    expect(prompt).toContain('держи механику и debug-данные как скрытые ограничения');
    expect(prompt).not.toContain('unless the player explicitly asks');
    expect(prompt).not.toContain('choices/scene-state/debug metadata');
    expect(prompt).not.toContain('keep choices out');
    expect(prompt).not.toContain('choices/mechanics/debug metadata');
    expect(prompt).not.toContain('assistant should');
  });

  it('names diagnostic failure modes as prompt quality policy', () => {
    const prompt = buildStoryNarratorSystemPrompt(promptFixture());

    expect(prompt.indexOf('Политика качества прозы:')).toBeGreaterThan(
      prompt.indexOf('Контракт нарратива:'),
    );
    expect(prompt.indexOf('Политика качества прозы:')).toBeLessThan(
      prompt.indexOf('Story project setup:'),
    );
    expect(prompt).toContain('начинай сразу со следующего события сцены');
    expect(prompt).toContain('не начинай с коротких подтверждений, согласий');
    expect(prompt).toContain('не упоминай модель, ИИ, ассистента');
    expect(prompt).toContain('не цитируй служебные инструкции, названия policy, diagnostics');
    expect(prompt).toContain('действие игрока - событие внутри сцены, а не запрос к ассистенту');
    expect(prompt).not.toContain('"Конечно"');
    expect(prompt).not.toContain('"Sure"');
    expect(prompt).not.toContain('"Of course"');
  });

  it('forbids repeated gestures and servicing every present character each turn', () => {
    const prompt = buildStoryNarratorSystemPrompt(promptFixture());

    expect(prompt).toContain('не повторяй жесты и действия, уже сыгранные в недавних ходах');
    expect(prompt).toContain('часть персонажей может оставаться на фоне');
  });

  it('includes the persistent scene direction tone and tempo', () => {
    const prompt = buildStoryNarratorSystemPrompt(promptFixture());

    expect(prompt).toContain('sceneDirection.tempo: размеренный');
    expect(prompt).toContain('sceneDirection.toneTags: SCENE_TONE_MARKER');
    expect(prompt).toContain('sceneDirection.notes: SCENE_DIRECTION_NOTE');
    expect(prompt).toContain('sceneDirectionPolicy: постоянная авторская режиссура тона и темпа');
  });

  it('includes story profile context for scene profile parameters', () => {
    const prompt = buildStoryNarratorSystemPrompt({
      ...promptFixture(),
      storyProfileContext: [
        'Контекст профилей истории:',
        'Используй эти значения профилей как устойчивые ограничения сцены.',
        'Схема:',
        '- attractiveness_level (Уровень выразительности): type=number; format=number; required=false; settings=min=1, max=10, step=1, unit=ур.',
        'Значения профилей сущностей сцены:',
        '- Hero (CH_HERO_1) [character]: attractiveness_level=7',
      ].join('\n'),
    } as Parameters<typeof buildStoryNarratorSystemPrompt>[0] & {
      readonly storyProfileContext: string;
    });

    expect(prompt).toContain('Контекст профилей истории:');
    expect(prompt).toContain('settings=min=1, max=10, step=1, unit=ур.');
    expect(prompt).toContain('Hero (CH_HERO_1) [character]: attractiveness_level=7');
  });
});

function promptFixture(): Parameters<typeof buildStoryNarratorSystemPrompt>[0] {
  const project = {
    id: 'project-1',
  } as ProjectRow;
  const session = {
    id: 'session-1',
  } as SessionRow;
  const projectSettings: StoryProjectSettings = {
    premise: 'PROJECT_PREMISE_MARKER',
    tone: 'PROJECT_TONE_MARKER',
    playerRole: 'LEGACY_PLAYER_ROLE',
    narration: 'second-person',
    responseMode: 'hybrid',
    choicesPerTurn: 3,
    showChoicesByDefault: true,
    mechanics: {
      profile: 'slice-of-life',
      stats: [
        {
          id: 'curiosity',
          label: 'Curiosity',
          value: 2,
          min: 0,
          max: 5,
        },
      ],
    },
  };
  const sceneSetup: StoryScenePreparation = {
    confirmed: true,
    confirmedAt: '2026-06-10T10:00:00.000Z',
    location: 'SCENE_LOCATION_MARKER',
    participants: ['hero-1', 'npc-1'],
    actors: [
      {
        entityId: 'hero-1',
        controller: 'player',
        roleLabel: 'SCENE_ROLE_LABEL',
        instructions: 'SCENE_ROLE_INSTRUCTIONS',
      },
      {
        entityId: 'npc-1',
        controller: 'ai-personal',
        roleLabel: 'NPC_LABEL',
        instructions: '',
      },
    ],
    npcAgents: [{ entityId: 'npc-1', enabled: true, agentMode: 'manual' }],
    openingSituation: 'SCENE_OPENING_MARKER',
    possibleDevelopments: ['SCENE_DEVELOPMENT_MARKER'],
    playerRoleMode: 'character',
    playerRoleEntityId: 'hero-1',
    playerRoleLabel: 'SCENE_ROLE_LABEL',
    playerRoleInstructions: 'SCENE_ROLE_INSTRUCTIONS',
    sceneDirection: {
      tempo: 'steady',
      toneTags: ['SCENE_TONE_MARKER'],
      notes: 'SCENE_DIRECTION_NOTE',
    },
    softLengthTarget: { unit: 'turns', value: 2, note: 'SOFT_LENGTH_NOTE' },
    references: {
      fileIds: ['file-1'],
      memoryItemIds: ['memory-1'],
      storyEntityIds: ['hero-1'],
      storyEventIds: ['event-1'],
    },
  };
  const sceneSettings: StorySceneSessionSettings = {
    sessionKind: 'scene',
    phase: 'playing',
    preparationRequired: false,
    sceneSetup,
  };
  const state: StoryMechanicsState = {
    version: 1,
    stats: [
      {
        id: 'curiosity',
        label: 'Curiosity',
        value: 3,
        min: 0,
        max: 5,
      },
    ],
    flags: { debugFlag: true },
    scene: {
      location: 'SCENE_LOCATION_MARKER',
      participants: ['hero-1', 'npc-1'],
      timeBlock: 'evening',
      toneTags: ['quiet'],
      objective: 'Keep the scene intimate.',
    },
  };
  const characterAgentIntents: StoryCharacterAgentIntent[] = [
    {
      entityId: 'npc-1',
      status: 'ok',
      publicIntent: 'NPC_INTENT_MARKER',
      speech: null,
      action: 'NPC_ACTION_MARKER',
      visibleEmotion: 'calm',
      publicConstraints: ['do not reveal private reasoning'],
      imageIntent: null,
      error: null,
    },
  ];
  const storyEntityRefs: StoryRuntimeEntityRef[] = [
    { id: 'hero-1', kindId: 'character', label: 'Hero', refSlug: 'CH_HERO_1' },
    { id: 'npc-1', kindId: 'character', label: 'NPC', refSlug: 'CH_NPC_1' },
  ];

  return {
    project,
    projectSettings,
    session,
    sceneSettings,
    sceneSetup,
    state,
    characterAgentIntents,
    storyEntityRefs,
  };
}
