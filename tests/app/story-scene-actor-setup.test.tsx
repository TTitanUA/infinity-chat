import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import '@shared/i18n';
import {
  mockBridge,
  renderStoryScene,
  session,
  storyEntity,
} from './story-scene-preparation-test-utils';

describe('StorySceneScreen per-character setup dialog', () => {
  beforeEach(() => {
    mockBridge();
  });

  it('saves per-character goals, position and conditions from the setup dialog', async () => {
    mockBridge({
      characterEntities: [storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' })],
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

    fireEvent.click(await screen.findByLabelText('Участник Мила (CH_MILA_1)'));
    fireEvent.click(screen.getByLabelText('Настроить Мила (CH_MILA_1)'));

    fireEvent.change(screen.getByLabelText('Цели на сцену Мила (CH_MILA_1)'), {
      target: { value: 'разговорить героя' },
    });
    fireEvent.change(screen.getByLabelText('Где находится Мила (CH_MILA_1)'), {
      target: { value: 'у окна' },
    });
    fireEvent.change(screen.getByLabelText('Поза Мила (CH_MILA_1)'), {
      target: { value: 'сидит' },
    });
    fireEvent.change(screen.getByLabelText('Состояние Мила (CH_MILA_1)'), {
      target: { value: 'встревожена\nв халате' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить сцену' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          actors: [
            expect.objectContaining({
              entityId: 'mila',
              goals: ['разговорить героя'],
              conditions: ['встревожена', 'в халате'],
              position: { where: 'у окна', pose: 'сидит' },
            }),
          ],
        }),
      });
    });
  });
});
