import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import '@shared/i18n';
import {
  characterAgent,
  mockBridge,
  renderPreparation,
  storyEntity,
  waitForPreparationReady,
} from './story-scene-preparation-test-utils';

describe('StoryScenePreparationScreen agents', () => {
  beforeEach(() => {
    mockBridge();
  });

  it('renders configured character agents as manual scene agent selectors', async () => {
    mockBridge({
      characterEntities: [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
        storyEntity({ id: 'guest', label: 'Гость', refSlug: 'CH_GUEST_1' }),
      ],
      characterAgents: [
        characterAgent({ entityId: 'mila', characterName: 'Мила', displayName: 'Мила' }),
        characterAgent({
          id: null,
          entityId: 'guest',
          refSlug: 'CH_GUEST_1',
          characterName: 'Гость',
          displayName: 'Гость',
          enabled: false,
        }),
      ],
    });

    renderPreparation();

    await waitForPreparationReady();
    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), {
      target: { value: 'CH_PLAYER_1, CH_MILA_1, CH_GUEST_1' },
    });
    expect(await screen.findByLabelText('Подключить агента Мила (CH_MILA_1)')).toBeVisible();
    fireEvent.click(screen.getByLabelText('Подключить агента Мила (CH_MILA_1)'));
    fireEvent.click(screen.getByLabelText('Подключить агента Гость (CH_GUEST_1)'));
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Начать сцену' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Подтвердить' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          npcAgents: [
            { entityId: 'mila', enabled: true, agentMode: 'manual' },
            { entityId: 'guest', enabled: true, agentMode: 'manual' },
          ],
        }),
      });
    });
    expect(window.infinity.storyCharacterAgents.update).toHaveBeenCalledWith({
      projectId: 'project-1',
      entityId: 'guest',
      config: {
        enabled: true,
        displayName: 'Гость',
        publicPersona: 'Теплая и немного неловкая.',
        privateNotes: '',
        goals: ['поддержать разговор'],
        boundaries: ['не давить на игрока'],
      },
    });
    expect(window.infinity.storyCharacterAgents.list).toHaveBeenCalledWith({
      projectId: 'project-1',
    });
  });

  it('enables character agents for ai-personal actors derived from participants', async () => {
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
    });

    renderPreparation();

    await waitForPreparationReady();
    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), {
      target: { value: 'CH_PLAYER_1, CH_MILA_1' },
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
          actors: [
            { controller: 'ai-personal', entityId: 'player', goals: [], instructions: '', roleLabel: '' },
            { controller: 'ai-personal', entityId: 'mila', goals: [], instructions: '', roleLabel: '' },
          ],
          npcAgents: [],
        }),
      });
    });
    expect(window.infinity.storyCharacterAgents.update).toHaveBeenCalledWith({
      projectId: 'project-1',
      entityId: 'player',
      config: expect.objectContaining({ enabled: true, displayName: 'Игрок' }),
    });
    expect(window.infinity.storyCharacterAgents.update).toHaveBeenCalledWith({
      projectId: 'project-1',
      entityId: 'mila',
      config: expect.objectContaining({ enabled: true, displayName: 'Мила' }),
    });
  });
});
