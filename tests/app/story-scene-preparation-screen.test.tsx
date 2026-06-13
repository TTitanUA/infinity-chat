import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import {
  file,
  mockBridge,
  renderPreparation,
  renderStoryScene,
  session,
} from './story-scene-preparation-test-utils';

describe('StoryScenePreparationScreen', () => {
  beforeEach(() => {
    mockBridge();
  });

  it('deletes a draft story scene after confirmation and returns to the project hub', async () => {
    const onBackToProject = vi.fn();

    mockBridge({
      loadedSession: session({
        title: 'Сцена у реки',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
          },
        },
      }),
    });
    vi.mocked(window.infinity.sessions.delete).mockResolvedValueOnce({
      id: 'session-1',
      projectId: 'project-1',
    });

    renderStoryScene({ onBackToProject });

    expect(await screen.findByRole('heading', { name: 'Сцена у реки' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Удалить сцену' }));

    const dialog = await screen.findByRole('dialog', { name: 'Удалить сцену?' });

    expect(within(dialog).getByText(/Сцена у реки/u)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Удалить' }));

    await waitFor(() => {
      expect(window.infinity.sessions.delete).toHaveBeenCalledWith({ id: 'session-1' });
    });
    expect(onBackToProject).toHaveBeenCalledTimes(1);
  });

  it('clears generated scene data after confirmation and reopens scene editing', async () => {
    mockBridge({
      loadedSession: session({
        title: 'Поезд',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'ready',
            preparationRequired: false,
            readyAt: '2026-05-18T08:00:00.000Z',
            sceneSetup: {
              confirmed: true,
              confirmedAt: '2026-05-18T08:00:00.000Z',
              location: 'Поезд',
              participants: ['CH_PLAYER_1'],
              npcAgents: [],
              openingSituation: 'В купе душно.',
              possibleDevelopments: [],
              softLengthTarget: { unit: 'turns', value: 6, note: '' },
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
    vi.mocked(window.infinity.storyScenes.resetGenerated).mockResolvedValueOnce(
      session({
        title: 'Поезд',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: {
              confirmed: false,
              confirmedAt: null,
              location: 'Поезд',
              participants: ['CH_PLAYER_1'],
              npcAgents: [],
              openingSituation: 'В купе душно.',
              possibleDevelopments: [],
              softLengthTarget: { unit: 'turns', value: 6, note: '' },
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
    );

    renderStoryScene();

    expect(await screen.findByText('Сцена уже запущена')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Очистить сцену' }));

    const dialog = await screen.findByRole('dialog', { name: 'Очистить сцену?' });

    expect(within(dialog).getByText(/Поезд/u)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Очистить' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.resetGenerated).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
      });
    });
    expect(await screen.findByLabelText('Место сцены')).toHaveValue('Поезд');
    expect(screen.getByRole('button', { name: 'Запустить сцену' })).toBeEnabled();
  });

  it('renders participant selectors without exposing slug text entry on the story scene edit screen', async () => {
    mockBridge({
      characterEntities: [],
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

    expect(await screen.findByLabelText('Участники сцены')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Участники сцены' })).not.toBeInTheDocument();
    expect(screen.getAllByText('Сначала добавьте персонажей в проект.').length).toBeGreaterThan(0);
  });

  it('keeps dirty draft edits and file selections when the session query refetches old data', async () => {
    const oldServerSession = session({
      settings: {
        story: {
          sessionKind: 'scene',
          phase: 'draft',
          preparationRequired: true,
          sceneSetup: {
            confirmed: false,
            confirmedAt: null,
            location: 'Серверная кухня',
            participants: ['player'],
            npcAgents: [],
            openingSituation: 'Старое начало.',
            possibleDevelopments: [],
            softLengthTarget: { unit: 'turns', value: null, note: '' },
            references: {
              fileIds: ['file-1'],
              memoryItemIds: [],
              storyEntityIds: [],
              storyEventIds: [],
            },
          },
        },
      },
    });
    mockBridge({
      files: [
        file({ id: 'file-1', originalName: 'notes.md' }),
        file({ id: 'file-2', originalName: 'map.md' }),
      ],
      loadedSession: oldServerSession,
    });
    const { queryClient } = renderPreparation();

    expect(await screen.findByDisplayValue('Серверная кухня')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Локация'), {
      target: { value: 'Моя новая кухня' },
    });
    fireEvent.click(await screen.findByLabelText('Использовать файл map.md'));

    await act(async () => {
      queryClient.setQueryData(
        ['story-scene-preparation-session', 'session-1'],
        session({
          settings: {
            story: {
              sessionKind: 'scene',
              phase: 'draft',
              preparationRequired: true,
              sceneSetup: {
                confirmed: false,
                confirmedAt: null,
                location: 'Серверная столовая',
                participants: ['player'],
                npcAgents: [],
                openingSituation: 'Старое начало.',
                possibleDevelopments: [],
                softLengthTarget: { unit: 'turns', value: null, note: '' },
                references: {
                  fileIds: ['file-1'],
                  memoryItemIds: [],
                  storyEntityIds: [],
                  storyEventIds: [],
                },
              },
            },
          },
          updatedAt: '2026-05-18T09:00:00.000Z',
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByLabelText('Локация')).toHaveValue('Моя новая кухня');
    expect(screen.getByLabelText('Использовать файл notes.md')).toBeChecked();
    expect(screen.getByLabelText('Использовать файл map.md')).toBeChecked();
  });

  it('renders ready placeholder immediately for ready scenes', async () => {
    mockBridge({
      loadedSession: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'ready',
            preparationRequired: false,
            readyAt: '2026-05-18T08:00:00.000Z',
          },
        },
      }),
    });

    renderPreparation();

    expect(await screen.findByText('Сцена готова')).toBeInTheDocument();
    expect(screen.queryByLabelText('Локация')).not.toBeInTheDocument();
    expect(window.infinity.messages.listPage).not.toHaveBeenCalled();
    expect(window.infinity.storyCharacterAgents.list).not.toHaveBeenCalled();
  });

  it('renders non-editable placeholder for playing and completed scenes', async () => {
    for (const phase of ['playing', 'completed'] as const) {
      mockBridge({
        loadedSession: session({
          id: `session-${phase}`,
          settings: {
            story: {
              sessionKind: 'scene',
              phase,
              preparationRequired: false,
            },
          },
        }),
      });

      const view = renderPreparation({ sessionId: `session-${phase}` });

      expect(await screen.findByText('Сцена готова')).toBeInTheDocument();
      expect(screen.queryByLabelText('Локация')).not.toBeInTheDocument();

      view.unmount();
    }
  });

  it('uses the provided back callback for the top back button', async () => {
    const onBackToProject = vi.fn();

    renderPreparation({ onBackToProject });

    fireEvent.click(await screen.findByRole('button', { name: 'Вернуться к проекту' }));

    expect(onBackToProject).toHaveBeenCalledTimes(1);
  });
});
