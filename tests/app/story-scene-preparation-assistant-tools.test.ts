import { describe, expect, it } from 'vitest';
import { deriveStoryScenePreparationDraft } from '@features/projects/story-scene-preparation-model';
import {
  buildSceneAssistantPrompt,
  type StorySceneAssistantProfile,
} from '@features/story/story-scene-assistant-prompt';
import {
  applySceneProposalChange,
  createSceneProfileProposal,
} from '@features/story/story-scene-proposals';
import {
  parseSceneProfilePatchToolCall,
  SCENE_PROFILE_PATCH_TOOL_NAME,
} from '@features/story/story-scene-assistant-tools';
import type { IpcResponse } from '@shared/ipc';

type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];

function storyEntity(overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity {
  return {
    id: 'mila',
    projectId: 'project-1',
    kindId: 'character',
    refSlug: 'CH_MILA_1',
    label: 'Мила',
    summary: 'Соседка с утренним кофе.',
    visibility: 'assistant-visible',
    status: 'active',
    attributes: {},
    createdAt: '2026-05-18T07:00:00.000Z',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

describe('story scene assistant tools', () => {
  it('parses playerRoleRefSlug and keeps legacy playerRoleEntityId as a fallback alias', () => {
    const parsed = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Меняем сцену.',
        locationRefSlug: 'LC_TRAIN_1',
        participantRefSlugs: ['CH_PLAYER_1', 'CH_MILA_1'],
        npcAgentRefSlugs: ['CH_MILA_1'],
        playerRoleRefSlug: 'CH_MILA_1',
      }),
    );

    expect(parsed?.patch).toMatchObject({
      locationRefSlug: 'LC_TRAIN_1',
      npcAgentRefSlugs: ['CH_MILA_1'],
      participantRefSlugs: ['CH_PLAYER_1', 'CH_MILA_1'],
      playerRoleRefSlug: 'CH_MILA_1',
    });

    expect(
      parseSceneProfilePatchToolCall(
        JSON.stringify({
          tool: SCENE_PROFILE_PATCH_TOOL_NAME,
          playerRoleEntityId: 'legacy-character-id',
        }),
      )?.patch.playerRoleRefSlug,
    ).toBe('legacy-character-id');
  });

  it('parses playerActorRefSlug and aiActorRefSlugs compatibility aliases', () => {
    const parsed = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Контроллеры сцены.',
        playerActorRefSlug: ' CH_MAKSIM_1 ',
        aiActorRefSlugs: ['CH_ALINA_1', ' CH_ALINA_1 ', 42, true, 'CH_GUEST_1', ''],
      }),
    );

    expect(parsed?.patch).toMatchObject({
      playerActorRefSlug: 'CH_MAKSIM_1',
      playerRoleMode: 'character',
      playerRoleRefSlug: 'CH_MAKSIM_1',
      aiActorRefSlugs: ['CH_ALINA_1', 'CH_GUEST_1'],
    });
  });

  it('parses actorControllers aliases', () => {
    const parsed = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Контроллеры сцены.',
        actorControllers: [
          { refSlug: ' CH_MAKSIM_1 ', controller: 'player' },
          { refSlug: 'CH_ALINA_1', controller: 'ai-personal' },
          { refSlug: 'CH_ALINA_1', controller: 'player' },
          { refSlug: '', controller: 'ai-personal' },
          { refSlug: 'CH_BAD_1', controller: 'director' },
        ],
      }),
    );

    expect(parsed?.patch).toMatchObject({
      playerRoleMode: 'character',
      playerRoleRefSlug: 'CH_MAKSIM_1',
      actorControllers: [
        { refSlug: 'CH_MAKSIM_1', controller: 'player' },
        { refSlug: 'CH_ALINA_1', controller: 'ai-personal' },
      ],
    });
  });

  it('prompts the Scene assistant with actor controller aliases and slug-only examples', () => {
    const prompt = buildSceneAssistantPrompt(
      {
        id: 'project-1',
        title: 'История',
        type: 'interactive-story',
        createdAt: '2026-05-18T07:00:00.000Z',
        updatedAt: '2026-05-18T07:00:00.000Z',
        settings: {},
        storySetup: null,
      },
      {
        entityReferenceDirectory: 'Мила (CH_MILA_1) - character',
        location: 'Кухня',
        availableLocations: [
          {
            label: 'Поезд',
            refSlug: 'LC_TRAIN_1',
            summary: 'Вагон по пути в деревню.',
          },
        ],
        npcAgentsText: 'CH_MILA_1',
        openingSituation: 'Чайник свистит.',
        participantsText: 'CH_PLAYER_1\nCH_MILA_1',
        playerRoleInstructions: 'Игрок действует через Милу.',
        playerRoleLabel: 'Мила',
        playerRoleMode: 'character',
        playerRoleRefSlug: 'CH_MILA_1',
        possibleDevelopmentsText: '',
        projectTitle: 'История',
        sceneId: 'scene-1',
        softLengthNote: '',
        softLengthValue: '',
        title: 'Сцена 1',
      } satisfies StorySceneAssistantProfile,
    );

    expect(prompt).toContain('Мила (CH_MILA_1) - character');
    expect(prompt).toContain('"locationRefSlug":"LC_POEZD_1"');
    expect(prompt).toContain('"participantRefSlugs":["CH_MAKSIM_1","CH_ALINA_1"]');
    expect(prompt).toContain('"npcAgentRefSlugs":["CH_ALINA_1"]');
    expect(prompt).toContain('"playerActorRefSlug":"CH_MAKSIM_1"');
    expect(prompt).toContain('"aiActorRefSlugs":["CH_ALINA_1"]');
    expect(prompt).toContain('"actorControllers"');
    expect(prompt).toContain('"controller":"player"');
    expect(prompt).toContain('"controller":"ai-personal"');
    expect(prompt).toContain('заполни все поля карточки сцены');
    expect(prompt).toContain('"playerRoleRefSlug":"CH_MAKSIM_1"');
    expect(prompt).toContain('Не используй UUID');
    expect(prompt).toContain('внутренние id');
    expect(prompt).not.toContain('playerRoleEntityId');
    expect(prompt).not.toContain('id-1');
  });

  it('applies playerRoleRefSlug proposals as internal player role ids with friendly diff labels', () => {
    const toolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Меняем роль.',
        playerRoleMode: 'character',
        playerRoleRefSlug: 'CH_MILA_1',
      }),
    );

    expect(toolCall).not.toBeNull();

    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      openingSituation: 'Чайник свистит.',
      participantsText: 'CH_MILA_1',
      title: 'Сцена 1',
    };
    const proposal = createSceneProfileProposal(toolCall!, form, [storyEntity()]);

    expect(proposal?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: 'playerRoleEntityId',
          nextValue: 'mila',
          displayNextValue: 'Мила (CH_MILA_1)',
        }),
      ]),
    );

    const roleChange = proposal?.changes.find((change) => change.field === 'playerRoleEntityId');

    expect(roleChange).toBeDefined();
    expect(applySceneProposalChange(form, roleChange!)).toMatchObject({
      playerRoleEntityId: 'mila',
    });
  });

  it('applies actorControllers proposals through participant and player role fields', () => {
    const toolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Назначаем контроллеров.',
        actorControllers: [
          { refSlug: 'CH_MAKSIM_1', controller: 'player' },
          { refSlug: 'CH_ALINA_1', controller: 'ai-personal' },
        ],
      }),
    );

    expect(toolCall).not.toBeNull();

    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      openingSituation: 'Чайник свистит.',
      title: 'Сцена 1',
    };
    const proposal = createSceneProfileProposal(toolCall!, form, [
      storyEntity({ id: 'maksim', label: 'Максим', refSlug: 'CH_MAKSIM_1' }),
      storyEntity({ id: 'alina', label: 'Алина', refSlug: 'CH_ALINA_1' }),
    ]);

    expect(proposal?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          displayNextValue: 'Максим (CH_MAKSIM_1)\nАлина (CH_ALINA_1)',
          field: 'participantsText',
          nextValue: 'CH_MAKSIM_1\nCH_ALINA_1',
        }),
        expect.objectContaining({
          field: 'playerRoleMode',
          nextValue: 'character',
        }),
        expect.objectContaining({
          displayNextValue: 'Максим (CH_MAKSIM_1)',
          field: 'playerRoleEntityId',
          nextValue: 'maksim',
        }),
        expect.objectContaining({
          field: 'playerRoleLabel',
          nextValue: 'Максим',
        }),
        expect.objectContaining({
          field: 'playerRoleInstructions',
          nextValue: 'Игрок действует через выбранного персонажа сцены.',
        }),
      ]),
    );

    const nextForm = proposal!.changes.reduce(applySceneProposalChange, form);

    expect(nextForm).toMatchObject({
      participantsText: 'CH_MAKSIM_1\nCH_ALINA_1',
      playerRoleMode: 'character',
      playerRoleEntityId: 'maksim',
      playerRoleLabel: 'Максим',
      playerRoleInstructions: 'Игрок действует через выбранного персонажа сцены.',
    });
    expect(nextForm.npcAgentsText).toBe('');
  });

  it('applies playerActorRefSlug and aiActorRefSlugs through scene form fields', () => {
    const toolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Назначаем роли.',
        playerActorRefSlug: 'CH_MAKSIM_1',
        aiActorRefSlugs: ['CH_ALINA_1', 'CH_MAKSIM_1'],
      }),
    );

    expect(toolCall).not.toBeNull();

    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      openingSituation: 'Чайник свистит.',
      title: 'Сцена 1',
    };
    const proposal = createSceneProfileProposal(toolCall!, form, [
      storyEntity({ id: 'maksim', label: 'Максим', refSlug: 'CH_MAKSIM_1' }),
      storyEntity({ id: 'alina', label: 'Алина', refSlug: 'CH_ALINA_1' }),
    ]);
    const nextForm = proposal!.changes.reduce(applySceneProposalChange, form);

    expect(nextForm).toMatchObject({
      participantsText: 'CH_MAKSIM_1\nCH_ALINA_1',
      playerRoleMode: 'character',
      playerRoleEntityId: 'maksim',
      playerRoleLabel: 'Максим',
    });
    expect(nextForm.npcAgentsText).toBe('');
  });

  it('unions actorControllers refs with current participants unless participants are explicit', () => {
    const characters = [
      storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      storyEntity({ id: 'maksim', label: 'Максим', refSlug: 'CH_MAKSIM_1' }),
      storyEntity({ id: 'alina', label: 'Алина', refSlug: 'CH_ALINA_1' }),
    ];
    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      openingSituation: 'Чайник свистит.',
      participantsText: 'CH_MILA_1',
      title: 'Сцена 1',
    };
    const aliasToolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Добавляем контроллера.',
        actorControllers: [{ refSlug: 'CH_MAKSIM_1', controller: 'player' }],
      }),
    );
    const explicitToolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Явный список участников.',
        participantRefSlugs: ['CH_ALINA_1'],
        actorControllers: [{ refSlug: 'CH_MAKSIM_1', controller: 'player' }],
      }),
    );

    expect(aliasToolCall).not.toBeNull();
    expect(explicitToolCall).not.toBeNull();

    const aliasNextForm = createSceneProfileProposal(
      aliasToolCall!,
      form,
      characters,
    )!.changes.reduce(applySceneProposalChange, form);
    const explicitNextForm = createSceneProfileProposal(
      explicitToolCall!,
      form,
      characters,
    )!.changes.reduce(applySceneProposalChange, form);

    expect(aliasNextForm.participantsText).toBe('CH_MILA_1\nCH_MAKSIM_1');
    expect(explicitNextForm.participantsText).toBe('CH_ALINA_1');
  });

  it('treats actorControllers as authoritative over compatibility actor aliases', () => {
    const toolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Контроллеры сцены.',
        actorControllers: [{ refSlug: 'CH_ALINA_1', controller: 'ai-personal' }],
        playerActorRefSlug: 'CH_MAKSIM_1',
        playerRoleRefSlug: 'CH_MAKSIM_1',
        aiActorRefSlugs: ['CH_MILA_1'],
      }),
    );

    expect(toolCall?.patch).toMatchObject({
      actorControllers: [{ refSlug: 'CH_ALINA_1', controller: 'ai-personal' }],
    });
    expect(toolCall?.patch.playerActorRefSlug).toBeUndefined();
    expect(toolCall?.patch.playerRoleRefSlug).toBeUndefined();

    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      openingSituation: 'Чайник свистит.',
      title: 'Сцена 1',
    };
    const proposal = createSceneProfileProposal(toolCall!, form, [
      storyEntity({ id: 'maksim', label: 'Максим', refSlug: 'CH_MAKSIM_1' }),
      storyEntity({ id: 'alina', label: 'Алина', refSlug: 'CH_ALINA_1' }),
      storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
    ]);
    const nextForm = proposal!.changes.reduce(applySceneProposalChange, form);

    expect(nextForm.participantsText).toBe('CH_ALINA_1');
    expect(nextForm.playerRoleEntityId).toBeNull();
    expect(nextForm.playerRoleMode).toBe('observer');
  });

  it('applies location and participant ref slug proposals with friendly diff labels', () => {
    const toolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Создаем сцену.',
        locationRefSlug: 'LC_TRAIN_1',
        participantRefSlugs: ['CH_PLAYER_1', 'CH_MILA_1'],
        npcAgentRefSlugs: ['CH_MILA_1'],
      }),
    );

    expect(toolCall).not.toBeNull();

    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: '',
      openingSituation: 'Чайник свистит.',
      participantsText: 'CH_PLAYER_1',
      title: 'Сцена 1',
    };
    const proposal = createSceneProfileProposal(
      toolCall!,
      form,
      [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
      [
        storyEntity({
          id: 'location-train',
          kindId: 'location',
          label: 'Поезд',
          refSlug: 'LC_TRAIN_1',
        }),
      ],
    );

    expect(proposal?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          displayNextValue: 'Поезд (LC_TRAIN_1)',
          field: 'location',
          nextValue: 'Поезд',
        }),
        expect.objectContaining({
          displayNextValue: 'Игрок (CH_PLAYER_1)\nМила (CH_MILA_1)',
          field: 'participantsText',
          nextValue: 'CH_PLAYER_1\nCH_MILA_1',
        }),
        expect.objectContaining({
          displayNextValue: 'Мила (CH_MILA_1)',
          field: 'npcAgentsText',
          nextValue: 'CH_MILA_1',
        }),
      ]),
    );
  });

  it('keeps unknown playerRoleRefSlug proposals visible and invalid', () => {
    const toolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Меняем роль.',
        playerRoleMode: 'character',
        playerRoleRefSlug: 'CH_UNKNOWN_1',
      }),
    );

    expect(toolCall).not.toBeNull();

    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      openingSituation: 'Чайник свистит.',
      participantsText: 'CH_MILA_1',
      title: 'Сцена 1',
    };
    const proposal = createSceneProfileProposal(toolCall!, form, [storyEntity()]);
    const roleChange = proposal?.changes.find((change) => change.field === 'playerRoleEntityId');

    expect(roleChange).toMatchObject({
      displayNextValue: 'Неизвестная сущность',
      validationError: 'Неизвестная ссылка на сущность истории.',
    });
    expect(applySceneProposalChange(form, roleChange!)).toMatchObject({
      playerRoleEntityId: null,
    });
  });

  it('keeps unknown playerActorRefSlug and aiActorRefSlugs visible and invalid', () => {
    const toolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Назначаем неизвестного.',
        playerActorRefSlug: 'CH_UNKNOWN_1',
        aiActorRefSlugs: ['CH_MILA_1'],
      }),
    );

    expect(toolCall).not.toBeNull();

    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      openingSituation: 'Чайник свистит.',
      participantsText: 'CH_MILA_1',
      title: 'Сцена 1',
    };
    const proposal = createSceneProfileProposal(toolCall!, form, [storyEntity()]);
    const participantsChange = proposal?.changes.find(
      (change) => change.field === 'participantsText',
    );
    const roleChange = proposal?.changes.find((change) => change.field === 'playerRoleEntityId');

    expect(participantsChange).toMatchObject({
      displayNextValue: 'Мила (CH_MILA_1)\nНеизвестная сущность',
      nextValue: 'CH_MILA_1\nCH_UNKNOWN_1',
      validationError: 'Неизвестная ссылка на сущность истории.',
    });
    expect(roleChange).toMatchObject({
      displayNextValue: 'Неизвестная сущность',
      validationError: 'Неизвестная ссылка на сущность истории.',
    });
    expect(applySceneProposalChange(form, participantsChange!)).toMatchObject({
      participantsText: 'CH_MILA_1',
    });
    expect(applySceneProposalChange(form, roleChange!)).toMatchObject({
      playerRoleEntityId: null,
    });
  });

  it('keeps unknown participant and NPC ref slug proposals visible and invalid', () => {
    const toolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Меняем участников.',
        participantsText: 'CH_MILA_1\nCH_UNKNOWN_1',
        npcAgentsText: 'CH_GHOST_1',
      }),
    );

    expect(toolCall).not.toBeNull();

    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      openingSituation: 'Чайник свистит.',
      participantsText: 'CH_MILA_1',
      npcAgentsText: '',
      title: 'Сцена 1',
    };
    const proposal = createSceneProfileProposal(toolCall!, form, [storyEntity()]);
    const participantsChange = proposal?.changes.find(
      (change) => change.field === 'participantsText',
    );
    const npcAgentsChange = proposal?.changes.find((change) => change.field === 'npcAgentsText');

    expect(participantsChange).toMatchObject({
      displayNextValue: 'Мила (CH_MILA_1)\nНеизвестная сущность',
      nextValue: 'CH_MILA_1\nCH_UNKNOWN_1',
      validationError: 'Неизвестная ссылка на сущность истории.',
    });
    expect(npcAgentsChange).toMatchObject({
      displayNextValue: 'Неизвестная сущность',
      label: 'Дополнительные AI-персонажи',
      nextValue: 'CH_GHOST_1',
      validationError: 'Неизвестная ссылка на сущность истории.',
    });
    expect(applySceneProposalChange(form, participantsChange!)).toMatchObject({
      participantsText: 'CH_MILA_1',
    });
    expect(applySceneProposalChange(form, npcAgentsChange!)).toMatchObject({
      npcAgentsText: '',
    });
  });

  it('sanitizes unresolved internal ids in scene proposal diff display values', () => {
    const toolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Меняем участников.',
        participantsText: 'CH_MILA_1\nlegacy-internal-participant',
        npcAgentsText: 'legacy-internal-agent',
        playerRoleEntityId: 'legacy-character-id',
      }),
    );

    expect(toolCall).not.toBeNull();

    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      openingSituation: 'Чайник свистит.',
      participantsText: 'CH_MILA_1',
      npcAgentsText: '',
      playerRoleEntityId: 'stale-player-role-id',
      title: 'Сцена 1',
    };
    const proposal = createSceneProfileProposal(toolCall!, form, [storyEntity()]);
    const visibleValues = proposal?.changes.flatMap((change) => [
      change.displayPreviousValue ?? '',
      change.displayNextValue ?? '',
    ]);

    expect(visibleValues).toEqual(
      expect.arrayContaining(['Мила (CH_MILA_1)\nНеизвестная сущность', 'Неизвестная сущность']),
    );
    expect(visibleValues?.join('\n')).not.toContain('legacy-internal-participant');
    expect(visibleValues?.join('\n')).not.toContain('legacy-internal-agent');
    expect(visibleValues?.join('\n')).not.toContain('legacy-character-id');
    expect(visibleValues?.join('\n')).not.toContain('stale-player-role-id');
  });
});
