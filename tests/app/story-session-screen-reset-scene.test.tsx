import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { StorySessionScreen } from '@features/story';
import { storyScenePreparationSessionQueryKey } from '@features/projects/story-scene-query-keys';
import {
  session,
  setupStorySessionScreenTestBridge,
  type Session,
} from './story-session-screen-test-utils';

// Откат живой сцены к подготовке (00plans/story-scene-reset-redesign-plan.md): кнопка тулбара →
// confirm-модалка → storyScenes:resetGenerated → draft-сессия пишется в кэш гейта
// (StoryProjectSessionGate по фазе сам отрисует экран подготовки), кэши хода выбрасываются.
// Рендерим экран со СВОИМ query-клиентом (в отличие от renderStory), чтобы проверять кэши.
function renderStoryWithClient(currentSession = session()) {
  const queryClient = createInfinityQueryClient();
  const view = render(
    <QueryClientProvider client={queryClient}>
      <StorySessionScreen
        projectId="project-1"
        session={currentSession}
        sessionId="scene-1"
      />
    </QueryClientProvider>,
  );

  return { queryClient, view };
}

function draftSession(): Session {
  return session({
    lastMessageAt: null,
    settings: {
      story: {
        sessionKind: 'scene',
        phase: 'draft',
        preparationRequired: true,
      },
    },
  });
}

describe('StorySessionScreen reset scene flow', () => {
  beforeEach(() => {
    setupStorySessionScreenTestBridge();
  });

  it('opens the confirm dialog from the toolbar and closes it on cancel without an RPC', async () => {
    renderStoryWithClient();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Откатить сцену к подготовке' }),
    );

    const dialog = await screen.findByRole('dialog', { name: 'Откатить сцену к подготовке?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Отмена' }));

    expect(
      screen.queryByRole('dialog', { name: 'Откатить сцену к подготовке?' }),
    ).not.toBeInTheDocument();
    expect(window.infinity.storyScenes.resetGenerated).not.toHaveBeenCalled();
  });

  it('resets the scene, seeds the preparation gate cache and drops turn caches on confirm', async () => {
    const resetSession = draftSession();
    vi.mocked(window.infinity.storyScenes.resetGenerated).mockResolvedValue(resetSession);

    const { queryClient } = renderStoryWithClient();
    const removeSpy = vi.spyOn(queryClient, 'removeQueries');

    fireEvent.click(
      await screen.findByRole('button', { name: 'Откатить сцену к подготовке' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Откатить сцену к подготовке?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Откатить' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.resetGenerated).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
      });
    });

    // После успеха модалка закрыта, а кэш гейта подготовки содержит draft-сессию — явная
    // навигация не нужна, StoryProjectSessionGate по фазе сам переключит экран.
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Откатить сцену к подготовке?' }),
      ).not.toBeInTheDocument();
    });
    expect(queryClient.getQueryData(storyScenePreparationSessionQueryKey('scene-1'))).toEqual(
      resetSession,
    );

    // Кэши хода очищенной сцены выброшены: транскрипт, контекст, сводки, ревью психики, пульт.
    const removedKeys = removeSpy.mock.calls.map(([filters]) => filters?.queryKey);
    expect(removedKeys).toEqual(
      expect.arrayContaining([
        ['story-session-message-pages', 'scene-1'],
        ['story-context-state', 'project-1', 'scene-1'],
        ['storySceneCheckpoints', 'project-1', 'scene-1'],
        ['storyRuntime', 'pendingSubjectiveProposals', 'project-1', 'scene-1'],
        ['story-scene-control-live', 'scene-1'],
        ['story-scene-control-memory', 'project-1', 'scene-1'],
      ]),
    );
  });

  it('keeps the dialog open and shows the server error when the reset RPC fails', async () => {
    vi.mocked(window.infinity.storyScenes.resetGenerated).mockRejectedValue(
      Object.assign(new Error('reset rejected'), {
        userFacing: {
          code: 'conflict',
          message: 'Идёт сбор итогов — завершите или отмените его на экране завершения.',
        },
      }),
    );

    const { queryClient } = renderStoryWithClient();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Откатить сцену к подготовке' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Откатить сцену к подготовке?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Откатить' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Идёт сбор итогов — завершите или отмените его на экране завершения.',
    );
    // Модалка не закрылась, кэш гейта подготовки не тронут.
    expect(
      screen.getByRole('dialog', { name: 'Откатить сцену к подготовке?' }),
    ).toBeInTheDocument();
    expect(
      queryClient.getQueryData(storyScenePreparationSessionQueryKey('scene-1')),
    ).toBeUndefined();
  });

  it('disables the toolbar action on a completed scene', async () => {
    renderStoryWithClient(
      session({
        status: 'completed',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
          },
        },
      }),
    );

    expect(
      await screen.findByRole('button', { name: 'Откатить сцену к подготовке' }),
    ).toBeDisabled();
  });

  it('disables the toolbar action while completion gathering is in progress', async () => {
    renderStoryWithClient(
      session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completing',
            preparationRequired: false,
          },
        },
      }),
    );

    expect(
      await screen.findByRole('button', { name: 'Откатить сцену к подготовке' }),
    ).toBeDisabled();
  });
});
