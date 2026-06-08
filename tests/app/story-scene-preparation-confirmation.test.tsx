import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import {
  createPreparationRenderTree,
  file,
  mockBridge,
  renderPreparation,
  session,
  storyEntity,
  waitForPreparationReady,
} from './story-scene-preparation-test-utils';

describe('StoryScenePreparationScreen confirmation', () => {
  beforeEach(() => {
    mockBridge();
  });

  it('shows validation and does not persist when required fields are missing', async () => {
    renderPreparation();

    await waitForPreparationReady();
    fireEvent.click(await screen.findByRole('button', { name: 'Начать сцену' }));

    expect(await screen.findByText('Укажите локацию сцены.')).toBeInTheDocument();
    expect(screen.getByText('Добавьте хотя бы одного участника.')).toBeInTheDocument();
    expect(screen.getByText('Опишите стартовую ситуацию.')).toBeInTheDocument();
    expect(window.infinity.storyScenes.updatePreparation).not.toHaveBeenCalled();
    expect(window.infinity.storyScenes.confirmPreparation).not.toHaveBeenCalled();
  });

  it('clears stale validation errors when edited fields change', async () => {
    renderPreparation();

    await waitForPreparationReady();
    fireEvent.click(await screen.findByRole('button', { name: 'Начать сцену' }));

    expect(await screen.findByText('Укажите локацию сцены.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Локация'), { target: { value: 'Кухня' } });

    expect(screen.queryByText('Укажите локацию сцены.')).not.toBeInTheDocument();
    expect(screen.getByText('Добавьте хотя бы одного участника.')).toBeInTheDocument();
    expect(screen.getByText('Опишите стартовую ситуацию.')).toBeInTheDocument();
  });

  it('opens a confirmation modal and cancel does not call story scene persistence', async () => {
    renderPreparation();

    await waitForPreparationReady();
    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), { target: { value: 'CH_PLAYER_1' } });
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Начать сцену' }));

    const dialog = await screen.findByRole('dialog', { name: 'Начать сцену?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Отмена' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Начать сцену?' })).not.toBeInTheDocument();
    });
    expect(window.infinity.storyScenes.updatePreparation).not.toHaveBeenCalled();
    expect(window.infinity.storyScenes.confirmPreparation).not.toHaveBeenCalled();
  });

  it('shows confirmation mutation errors inside the open modal', async () => {
    mockBridge();
    vi.mocked(window.infinity.storyScenes.updatePreparation).mockRejectedValueOnce(
      new Error('service unavailable'),
    );

    renderPreparation();

    await waitForPreparationReady();
    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), { target: { value: 'CH_PLAYER_1' } });
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Начать сцену' }));

    const dialog = await screen.findByRole('dialog', { name: 'Начать сцену?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Подтвердить' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Не удалось подготовить сцену.',
    );
    expect(screen.getByRole('dialog', { name: 'Начать сцену?' })).toBeInTheDocument();
  });

  it('resets modal, validation, and mutation error state when navigating to another session', async () => {
    mockBridge({
      loadedSession: session({
        id: 'session-a',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
          },
        },
      }),
    });
    vi.mocked(window.infinity.sessions.get).mockImplementation(async ({ id }) =>
      session({
        id,
        title: id === 'session-b' ? 'Сцена B' : 'Сцена A',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup:
              id === 'session-b'
                ? {
                    confirmed: false,
                    confirmedAt: null,
                    location: 'Комната B',
                    participants: ['guest'],
                    npcAgents: [],
                    openingSituation: 'Новая сцена начинается.',
                    possibleDevelopments: [],
                    softLengthTarget: { unit: 'turns', value: null, note: '' },
                    references: {
                      fileIds: [],
                      memoryItemIds: [],
                      storyEntityIds: [],
                      storyEventIds: [],
                    },
                  }
                : undefined,
          },
        },
      }),
    );
    vi.mocked(window.infinity.storyScenes.updatePreparation).mockRejectedValueOnce(
      new Error('service unavailable'),
    );

    const view = renderPreparation({ sessionId: 'session-a' });

    await waitForPreparationReady();
    fireEvent.click(await screen.findByRole('button', { name: 'Начать сцену' }));
    expect(await screen.findByText('Укажите локацию сцены.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Локация'), { target: { value: 'Кухня A' } });
    fireEvent.change(screen.getByLabelText('Участники'), { target: { value: 'CH_PLAYER_1' } });
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Сцена A начинается.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Начать сцену' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Подтвердить' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось подготовить сцену.');

    view.rerender(createPreparationRenderTree(view.queryClient, { sessionId: 'session-b' }));

    expect(await screen.findByDisplayValue('Комната B')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Начать сцену?' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('Укажите локацию сцены.')).not.toBeInTheDocument();
  });

  it('uses the preparation snapshot that opened the confirmation modal', async () => {
    mockBridge();

    renderPreparation();

    await waitForPreparationReady();
    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), { target: { value: 'CH_PLAYER_1' } });
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Начать сцену' }));

    fireEvent.change(screen.getByLabelText('Локация'), { target: { value: 'Коридор' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Подтвердить' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({ location: 'Кухня' }),
      });
    });
  });

  it('confirms preparation, persists selected file references, and renders ready placeholder', async () => {
    mockBridge({
      characterEntities: [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
      files: [
        file({ id: 'file-1', originalName: 'notes.md' }),
        file({ id: 'file-2', originalName: 'photo.png' }),
      ],
    });

    renderPreparation();

    await waitForPreparationReady();
    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), {
      target: { value: 'CH_PLAYER_1, CH_MILA_1' },
    });
    fireEvent.change(screen.getByLabelText('Агенты персонажей'), {
      target: { value: 'CH_MILA_1' },
    });
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.change(screen.getByLabelText('Возможные развития'), {
      target: { value: 'звонок\nразговор' },
    });
    fireEvent.change(screen.getByLabelText('Мягкая длина сцены'), { target: { value: '8' } });
    fireEvent.click(await screen.findByLabelText('Использовать файл notes.md'));
    fireEvent.click(screen.getByRole('button', { name: 'Начать сцену' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Подтвердить' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          location: 'Кухня',
          participants: ['player', 'mila'],
          npcAgents: [{ entityId: 'mila', enabled: true, agentMode: 'manual' }],
          openingSituation: 'Чайник свистит.',
          possibleDevelopments: ['звонок', 'разговор'],
          softLengthTarget: { unit: 'turns', value: 8, note: '' },
          references: expect.objectContaining({ fileIds: ['file-1'] }),
        }),
      });
    });
    expect(window.infinity.storyScenes.confirmPreparation).toHaveBeenCalledWith({
      sessionId: 'session-1',
    });
    expect(await screen.findByText('Сцена готова')).toBeInTheDocument();
  });
});
