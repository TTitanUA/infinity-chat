import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import {
  characterAgent,
  mockBridge,
  renderStoryScene,
  session,
  storyEntity,
} from './story-scene-preparation-test-utils';

describe('StorySceneScreen actor controllers', () => {
  beforeEach(() => {
    mockBridge();
  });

  it('starts a scene after selecting an internal player character id', async () => {
    mockBridge({
      characterEntities: [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
      locationEntities: [
        storyEntity({
          id: 'location-kitchen',
          kindId: 'location',
          label: 'Кухня',
          refSlug: 'LC_KITCHEN_1',
        }),
      ],
      loadedSession: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
          },
        },
      }),
    });

    renderStoryScene();

    fireEvent.change(await screen.findByRole('combobox', { name: 'Место сцены' }), {
      target: { value: 'Кухня' },
    });
    expect(screen.queryByRole('textbox', { name: 'Участники сцены' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Участник Игрок (CH_PLAYER_1)'));
    fireEvent.click(screen.getByLabelText('Участник Мила (CH_MILA_1)'));
    fireEvent.click(screen.getByLabelText('AI-персонаж Мила (CH_MILA_1)'));
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.change(screen.getByLabelText('Режим роли игрока'), {
      target: { value: 'character' },
    });
    fireEvent.change(screen.getByLabelText('Персонаж игрока'), {
      target: { value: 'mila' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Запустить сцену' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          location: 'Кухня',
          npcAgents: [{ entityId: 'mila', enabled: true, agentMode: 'manual' }],
          participants: ['player', 'mila'],
          actors: [
            { controller: 'ai-personal', entityId: 'player', goals: [], instructions: '', roleLabel: '' },
            {
              controller: 'player',
              entityId: 'mila',
              goals: [],
              instructions: 'Игрок действует через выбранного персонажа сцены.',
              roleLabel: 'Мила',
            },
          ],
          playerRoleEntityId: 'mila',
          playerRoleLabel: 'Мила',
          playerRoleMode: 'character',
        }),
      });
    });
    expect(window.infinity.storyScenes.confirmPreparation).toHaveBeenCalledWith({
      sessionId: 'session-1',
    });
  });

  it('shows explicit actor controller controls and saves player assignment from them', async () => {
    mockBridge({
      characterEntities: [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
      loadedSession: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
          },
        },
      }),
    });

    renderStoryScene();

    fireEvent.click(await screen.findByLabelText('Участник Игрок (CH_PLAYER_1)'));
    fireEvent.click(screen.getByLabelText('Участник Мила (CH_MILA_1)'));
    expect(screen.getByLabelText('AI управляет Игрок (CH_PLAYER_1)')).toBeChecked();
    fireEvent.click(screen.getByLabelText('Игрок управляет Мила (CH_MILA_1)'));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить сцену' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenLastCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          participants: ['player', 'mila'],
          actors: [
            { controller: 'ai-personal', entityId: 'player', goals: [], instructions: '', roleLabel: '' },
            {
              controller: 'player',
              entityId: 'mila',
              goals: [],
              instructions: 'Игрок действует через выбранного персонажа сцены.',
              roleLabel: 'Мила',
            },
          ],
          playerRoleEntityId: 'mila',
          playerRoleInstructions: 'Игрок действует через выбранного персонажа сцены.',
          playerRoleLabel: 'Мила',
          playerRoleMode: 'character',
        }),
      });
    });

    vi.mocked(window.infinity.storyScenes.updatePreparation).mockClear();
    fireEvent.click(screen.getByLabelText('AI управляет Мила (CH_MILA_1)'));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить сцену' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenLastCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          actors: [
            { controller: 'ai-personal', entityId: 'player', goals: [], instructions: '', roleLabel: '' },
            { controller: 'ai-personal', entityId: 'mila', goals: [], instructions: '', roleLabel: '' },
          ],
          playerRoleEntityId: null,
          playerRoleInstructions:
            'Игрок направляет решения и внимание сцены, но не получает автоматический контроль над телом конкретного персонажа.',
          playerRoleLabel: 'Наблюдатель сцены',
          playerRoleMode: 'observer',
        }),
      });
    });
  });

  it('starts a scene after enabling agents for ai-personal actors from controller assignments', async () => {
    mockBridge({
      characterEntities: [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
      characterAgents: [
        characterAgent({
          id: null,
          entityId: 'player',
          refSlug: 'CH_PLAYER_1',
          characterName: 'Игрок',
          displayName: 'Игрок',
          enabled: false,
        }),
        characterAgent({
          id: null,
          entityId: 'mila',
          refSlug: 'CH_MILA_1',
          characterName: 'Мила',
          displayName: 'Мила',
          enabled: false,
        }),
      ],
      loadedSession: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
          },
        },
      }),
    });

    renderStoryScene();

    fireEvent.change(await screen.findByRole('combobox', { name: 'Место сцены' }), {
      target: { value: 'Кухня' },
    });
    fireEvent.click(screen.getByLabelText('Участник Игрок (CH_PLAYER_1)'));
    fireEvent.click(screen.getByLabelText('Участник Мила (CH_MILA_1)'));
    fireEvent.click(screen.getByLabelText('Игрок управляет Мила (CH_MILA_1)'));
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Запустить сцену' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          actors: [
            { controller: 'ai-personal', entityId: 'player', goals: [], instructions: '', roleLabel: '' },
            {
              controller: 'player',
              entityId: 'mila',
              goals: [],
              instructions: 'Игрок действует через выбранного персонажа сцены.',
              roleLabel: 'Мила',
            },
          ],
          npcAgents: [],
          playerRoleEntityId: 'mila',
          playerRoleMode: 'character',
        }),
      });
    });
    expect(window.infinity.storyCharacterAgents.update).toHaveBeenCalledWith({
      projectId: 'project-1',
      entityId: 'player',
      config: expect.objectContaining({ enabled: true, displayName: 'Игрок' }),
    });
    expect(window.infinity.storyCharacterAgents.update).not.toHaveBeenCalledWith(
      expect.objectContaining({
        entityId: 'mila',
      }),
    );
    expect(window.infinity.storyScenes.confirmPreparation).toHaveBeenCalledWith({
      sessionId: 'session-1',
    });
  });

  it('shows character-agent status for AI-controlled participants', async () => {
    mockBridge({
      characterEntities: [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
        storyEntity({ id: 'ren', label: 'Рен', refSlug: 'CH_REN_1' }),
      ],
      characterAgents: [
        characterAgent({
          id: null,
          entityId: 'player',
          refSlug: 'CH_PLAYER_1',
          characterName: 'Игрок',
          displayName: 'Игрок',
          enabled: false,
        }),
        characterAgent({
          id: 'agent-mila',
          entityId: 'mila',
          refSlug: 'CH_MILA_1',
          characterName: 'Мила',
          displayName: 'Мила',
          enabled: true,
        }),
        characterAgent({
          id: 'agent-ren',
          entityId: 'ren',
          refSlug: 'CH_REN_1',
          characterName: 'Рен',
          displayName: 'Рен',
          enabled: false,
        }),
      ],
      loadedSession: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
          },
        },
      }),
    });

    renderStoryScene();

    fireEvent.click(await screen.findByLabelText('Участник Игрок (CH_PLAYER_1)'));
    fireEvent.click(screen.getByLabelText('Участник Мила (CH_MILA_1)'));
    fireEvent.click(screen.getByLabelText('Участник Рен (CH_REN_1)'));
    fireEvent.click(screen.getByLabelText('Игрок управляет Игрок (CH_PLAYER_1)'));

    const actorControllers = screen.getByRole('group', { name: 'Контроллеры участников' });

    expect(within(actorControllers).getByText('Игрок управляет')).toBeInTheDocument();
    expect(within(actorControllers).getAllByText('AI-персонаж сцены')).toHaveLength(2);
    expect(within(actorControllers).getByText('Агент включен')).toBeInTheDocument();
    expect(within(actorControllers).getByText('Агент выключен')).toBeInTheDocument();
    expect(within(actorControllers).getByText('AI не выбран')).toBeInTheDocument();
  });

  it('clears the player controller when removing that participant', async () => {
    mockBridge({
      characterEntities: [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
      loadedSession: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
          },
        },
      }),
    });

    renderStoryScene();

    fireEvent.click(await screen.findByLabelText('Участник Игрок (CH_PLAYER_1)'));
    fireEvent.click(screen.getByLabelText('Участник Мила (CH_MILA_1)'));
    fireEvent.click(screen.getByLabelText('Игрок управляет Мила (CH_MILA_1)'));
    fireEvent.click(screen.getByLabelText('Участник Мила (CH_MILA_1)'));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить сцену' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenLastCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          actors: [
            { controller: 'ai-personal', entityId: 'player', goals: [], instructions: '', roleLabel: '' },
          ],
          participants: ['player'],
          playerRoleEntityId: null,
          playerRoleMode: 'observer',
        }),
      });
    });
  });

  it('saves unchanged persisted internal player role ids', async () => {
    mockBridge({
      characterEntities: [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
      loadedSession: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: {
              confirmed: false,
              confirmedAt: null,
              location: 'Кухня',
              participants: ['player', 'mila'],
              npcAgents: [],
              openingSituation: 'Чайник свистит.',
              possibleDevelopments: [],
              playerRoleEntityId: 'mila',
              playerRoleInstructions: 'Игрок действует через Милу.',
              playerRoleLabel: 'Мила',
              playerRoleMode: 'character',
              softLengthTarget: { unit: 'turns', value: null, note: '' },
              references: {
                fileIds: [],
                memoryItemIds: [],
                storyEntityIds: [],
                storyEventIds: [],
              },
            },
          },
        },
      }),
    });

    renderStoryScene();

    fireEvent.click(await screen.findByRole('button', { name: 'Сохранить сцену' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          playerRoleEntityId: 'mila',
          playerRoleLabel: 'Мила',
          playerRoleMode: 'character',
        }),
      });
    });
  });

  it('renders story scene participant summary with ref slugs and without raw unknown ids', async () => {
    mockBridge({
      characterEntities: [storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' })],
      loadedSession: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: {
              confirmed: false,
              confirmedAt: null,
              location: 'Кухня',
              participants: ['mila', 'legacy-internal-participant'],
              npcAgents: [],
              openingSituation: 'Чайник свистит.',
              possibleDevelopments: [],
              softLengthTarget: { unit: 'turns', value: null, note: '' },
              references: {
                fileIds: [],
                memoryItemIds: [],
                storyEntityIds: [],
                storyEventIds: [],
              },
            },
          },
        },
      }),
    });

    renderStoryScene();

    expect(await screen.findByLabelText('Участники сцены')).toBeInTheDocument();
    const summary = screen.getByRole('complementary', { name: 'Сводка сцены' });

    expect(
      await within(summary).findByText('Мила (CH_MILA_1), Неизвестная сущность'),
    ).toBeInTheDocument();
    expect(within(summary).queryByText(/legacy-internal-participant/)).not.toBeInTheDocument();
  });
});
