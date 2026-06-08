import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import {
  deferred,
  mockBridge,
  renderPreparation,
  renderStoryScene,
  session,
  storyEntity,
  type StoryCodexEntity,
  waitForPreparationReady,
} from './story-scene-preparation-test-utils';

describe('StoryScenePreparationScreen references', () => {
  beforeEach(() => {
    mockBridge();
  });

  it('persists internal ids when scene text fields contain ref slugs', async () => {
    mockBridge({
      characterEntities: [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
    });

    renderPreparation();

    await waitForPreparationReady();
    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), {
      target: { value: 'CH_PLAYER_1\nCH_MILA_1' },
    });
    fireEvent.change(screen.getByLabelText('Агенты персонажей'), {
      target: { value: 'CH_MILA_1' },
    });
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Начать сцену' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Подтвердить' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          participants: ['player', 'mila'],
          npcAgents: [{ entityId: 'mila', enabled: true, agentMode: 'manual' }],
        }),
      });
    });
  });

  it('does not render raw internal ids and blocks start before entity references load', async () => {
    const pendingEntities = deferred<StoryCodexEntity[]>();

    mockBridge({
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
              npcAgents: [{ entityId: 'mila', enabled: true, agentMode: 'manual' }],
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
    vi.mocked(window.infinity.storyCodex.listEntities).mockImplementationOnce(
      async () => pendingEntities.promise,
    );

    renderPreparation();

    const participants = await screen.findByLabelText('Участники');
    const npcAgents = screen.getByRole('textbox', { name: 'Агенты персонажей' });

    expect(
      await screen.findByText('Справочник сущностей истории еще загружается.'),
    ).toBeInTheDocument();
    expect(participants).toBeDisabled();
    expect(participants).not.toHaveValue(expect.stringContaining('mila'));
    expect(npcAgents).toBeDisabled();
    expect(npcAgents).not.toHaveValue(expect.stringContaining('mila'));
    expect(screen.getByRole('button', { name: 'Начать сцену' })).toBeDisabled();
    expect(screen.queryByRole('dialog', { name: 'Начать сцену?' })).not.toBeInTheDocument();
    expect(window.infinity.storyScenes.updatePreparation).not.toHaveBeenCalled();

    await act(async () => {
      pendingEntities.resolve([
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ]);
      await pendingEntities.promise;
    });

    await waitFor(() => {
      expect(screen.getByLabelText('Участники')).toHaveValue('CH_PLAYER_1\nCH_MILA_1');
    });
    expect(screen.getByRole('button', { name: 'Начать сцену' })).toBeEnabled();
  });

  it('shows a specific directory unavailable message when entity references fail to load', async () => {
    mockBridge();
    vi.mocked(window.infinity.storyCodex.listEntities).mockRejectedValue(
      new Error('directory unavailable'),
    );

    renderPreparation();

    expect(
      await screen.findByText('Справочник сущностей истории недоступен.', {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Участники')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Начать сцену' })).toBeDisabled();
    expect(screen.queryByText('Неизвестная ссылка на сущность истории.')).not.toBeInTheDocument();
  });

  it('shows validation and does not persist unknown participant ref slugs', async () => {
    mockBridge({
      characterEntities: [storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' })],
    });

    renderPreparation();

    await waitForPreparationReady();
    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), {
      target: { value: 'CH_UNKNOWN_1' },
    });
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Начать сцену' }));

    expect(await screen.findByText('Неизвестная ссылка на сущность истории.')).toBeInTheDocument();
    expect(window.infinity.storyScenes.updatePreparation).not.toHaveBeenCalled();
    expect(window.infinity.storyScenes.confirmPreparation).not.toHaveBeenCalled();
  });

  it('shows visible validation for persisted unknown NPC references on the story scene edit screen', async () => {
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
              participants: ['mila'],
              npcAgents: [{ entityId: 'stale-internal-agent', enabled: true, agentMode: 'manual' }],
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

    fireEvent.click(await screen.findByRole('button', { name: 'Запустить сцену' }));

    expect(await screen.findByText('Неизвестная ссылка на сущность истории.')).toBeInTheDocument();
    expect(window.infinity.storyScenes.updatePreparation).not.toHaveBeenCalled();
  });
});
