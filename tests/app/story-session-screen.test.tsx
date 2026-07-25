import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { useUiStore } from '@app/state';
import type { IpcResponse } from '@shared/ipc';
import {
  completionReview,
  getStorySessionScreenStreamListener,
  message,
  page,
  renderStory,
  sceneCheckpoint,
  session,
  setupStorySessionScreenTestBridge,
  timestamp,
  type StoryContextState,
} from './story-session-screen-test-utils';

describe('StorySessionScreen', () => {
  beforeEach(() => {
    setupStorySessionScreenTestBridge();
  });

  it('loads persisted story messages without touching chat runtime', async () => {
    renderStory();

    expect(await screen.findByText('Я захожу на кухню.')).toBeInTheDocument();
    expect(screen.getByText('Анна ставит чашку на стол.')).toBeInTheDocument();
    expect(window.infinity.messages.listPage).toHaveBeenCalledWith({
      sessionId: 'scene-1',
      // Fix 5: первая страница транскрипта поднята до 100 сообщений (≈50 ходов) — стоп-гэп до Fix 4.
      limit: 100,
    });
    expect(window.infinity.chatRuntime.onStreamEvent).not.toHaveBeenCalled();
    expect(window.infinity.chatRuntime.sendMessage).not.toHaveBeenCalled();
  });

  it('returns to the project from the play screen back button', async () => {
    const onBackToProject = vi.fn();

    renderStory(session(), { onBackToProject });

    const backButton = await screen.findByRole('button', { name: 'Назад к проекту' });
    fireEvent.click(backButton);

    expect(onBackToProject).toHaveBeenCalledTimes(1);
  });

  it('omits the back button when no project navigation is provided', async () => {
    renderStory();

    await screen.findByText('Я захожу на кухню.');

    expect(screen.queryByRole('button', { name: 'Назад к проекту' })).not.toBeInTheDocument();
  });

  it('reopens the applied completion summary from a finished scene', async () => {
    const onOpenCompletionReviewPage = vi.fn();
    const completedSession = session({
      status: 'completed',
      settings: {
        story: {
          sessionKind: 'scene',
          phase: 'completed',
          preparationRequired: false,
          completionReview: completionReview({ status: 'applied', appliedAt: timestamp }),
        },
      },
    });

    renderStory(completedSession, { onOpenCompletionReviewPage });

    const summaryButton = await screen.findByRole('button', { name: 'Итог сцены' });
    fireEvent.click(summaryButton);

    expect(onOpenCompletionReviewPage).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Завершить сцену' })).not.toBeInTheDocument();
  });

  it('saves a persistent scene tone and tempo from the toolbar dialog', async () => {
    renderStory();

    const directionButton = await screen.findByRole('button', { name: 'Тон и темп: не задан' });
    fireEvent.click(directionButton);

    const dialog = await screen.findByRole('dialog', { name: 'Тон и темп сцены' });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Темп сцены' }), {
      target: { value: 'slow' },
    });

    const toneInput = within(dialog).getByRole('combobox', { name: 'Тон сцены' });
    fireEvent.change(toneInput, { target: { value: 'тёплый' } });
    fireEvent.keyDown(toneInput, { key: 'Enter' });
    fireEvent.change(toneInput, { target: { value: 'напряжённый' } });
    fireEvent.keyDown(toneInput, { key: 'Enter' });
    fireEvent.change(toneInput, { target: { value: 'тёплый' } });
    fireEvent.keyDown(toneInput, { key: 'Enter' });

    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Заметка о тоне и темпе' }), {
      target: { value: 'Держи подтекст.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Сохранить тон и темп' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updateSceneDirection).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        tempo: 'slow',
        toneTags: ['тёплый', 'напряжённый'],
        notes: 'Держи подтекст.',
        maxReactors: 3,
      });
    });

    expect(
      await screen.findByRole('button', {
        name: 'Тон и темп: Медленный · тон: тёплый, напряжённый · + заметка',
      }),
    ).toBeInTheDocument();
  });

  it('switches the project model from the toolbar', async () => {
    renderStory();

    const modelButton = await screen.findByRole('button', {
      name: 'Модель проекта: Модель A',
    });
    fireEvent.click(modelButton);

    const dialog = await screen.findByRole('dialog', { name: 'Модель проекта' });
    expect(within(dialog).getByRole('button', { name: 'Модель A' })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Модель B' }));

    await waitFor(() => {
      expect(window.infinity.projects.updateConfiguration).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'project-1',
          providerId: 'provider-1',
          chatModelId: 'model-chat-2',
        }),
      );
    });
  });

  it('hides the tone and tempo control on a finished scene', async () => {
    const completedSession = session({
      status: 'completed',
      settings: {
        story: {
          sessionKind: 'scene',
          phase: 'completed',
          preparationRequired: false,
        },
      },
    });

    renderStory(completedSession);

    const directionButton = await screen.findByRole('button', { name: 'Тон и темп: не задан' });
    expect(directionButton).toBeDisabled();
  });

  it('opens editable scene checkpoint summaries from the scene toolbar', async () => {
    vi.mocked(window.infinity.storySceneCheckpoints.list).mockResolvedValue([sceneCheckpoint()]);

    renderStory();

    const summariesButton = await screen.findByRole('button', { name: 'Сводки сцены: 1' });
    fireEvent.click(summariesButton);

    const dialog = await screen.findByRole('dialog', { name: 'Сводки сцены' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Текст сводки Ходы 1-2' }), {
      target: { value: 'Артем раздражен поездкой, Алина старается удержать мирный тон.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(window.infinity.storySceneCheckpoints.update).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        checkpointId: 'checkpoint-1',
        content: 'Артем раздражен поездкой, Алина старается удержать мирный тон.',
      });
    });
  });

  it('sends a custom player action through story runtime', async () => {
    renderStory();

    fireEvent.change(await screen.findByLabelText('Действие игрока'), {
      target: { value: 'Я спрашиваю, почему Анна не спит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить действие' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.sendTurn).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        content: 'Я спрашиваю, почему Анна не спит.',
      });
    });
  });

  it('clears the player action immediately after submitting a turn', async () => {
    let resolveSend!: (value: IpcResponse<'storyRuntime:sendTurn'>) => void;
    vi.mocked(window.infinity.storyRuntime.sendTurn).mockImplementationOnce(
      () =>
        new Promise<IpcResponse<'storyRuntime:sendTurn'>>((resolve) => {
          resolveSend = resolve;
        }),
    );

    renderStory();

    const composer = await screen.findByLabelText('Действие игрока');
    fireEvent.change(composer, {
      target: { value: 'Я спрашиваю, почему Анна не спит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить действие' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.sendTurn).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        content: 'Я спрашиваю, почему Анна не спит.',
      });
    });
    expect(composer).toHaveValue('');

    await act(async () => {
      resolveSend({
        runId: 'run-clear-composer',
        userMessage: message({
          id: 'user-clear-composer',
          role: 'user',
          content: 'Я спрашиваю, почему Анна не спит.',
          orderIndex: 2,
        }),
        assistantMessage: message({
          id: 'assistant-clear-composer',
          content: 'Нарратор отвечает после паузы.',
          orderIndex: 3,
        }),
      });
    });
  });

  it('merges story stream events into the transcript', async () => {
    renderStory();

    await screen.findByText('Анна ставит чашку на стол.');

    act(() => {
      getStorySessionScreenStreamListener()?.({
        type: 'delta',
        runId: 'run-1',
        projectId: 'project-1',
        sessionId: 'scene-1',
        assistantMessageId: 'assistant-1',
        delta: 'Новая',
        content: 'Новая проза.',
      });
    });

    expect(await screen.findByText('Новая проза.')).toBeInTheDocument();
  });

  it('shows narrator pending state before the first streamed text arrives', async () => {
    renderStory();

    await screen.findByText('Анна ставит чашку на стол.');

    act(() => {
      getStorySessionScreenStreamListener()?.({
        type: 'started',
        runId: 'run-pending',
        projectId: 'project-1',
        sessionId: 'scene-1',
        userMessage: message({
          id: 'user-pending',
          role: 'user',
          content: 'Я смотрю на Анну.',
          orderIndex: 2,
        }),
        assistantMessage: message({
          id: 'assistant-pending',
          role: 'assistant',
          status: 'streaming',
          content: '',
          orderIndex: 3,
        }),
      });
    });

    expect(await screen.findByText('Нарратор готовит ответ...')).toBeInTheDocument();
    expect(screen.getByText('Пишет ответ')).toBeInTheDocument();
  });

  it('generates choices separately and selects one as the next action', async () => {
    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Сгенерировать варианты' }));
    expect(
      await screen.findByRole('button', { name: 'Выбрать вариант: Постучать' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать вариант: Постучать' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.generateChoices).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        assistantMessageId: 'assistant-1',
      });
      expect(window.infinity.storyRuntime.sendTurn).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        content: 'Я тихо стучу в дверь.',
        selectedChoiceId: 'choice-1',
      });
    });
  });

  it('shows choice generation JSON errors without blocking freeform actions', async () => {
    vi.mocked(window.infinity.storyRuntime.generateChoices).mockRejectedValueOnce({
      userFacing: {
        code: 'invalid-json',
        message: 'Модель не вернула корректный JSON с вариантами действий.',
      },
    });

    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Сгенерировать варианты' }));

    expect(
      await screen.findByText('Модель не вернула корректный JSON с вариантами действий.'),
    ).toBeInTheDocument();
    expect(window.infinity.storyRuntime.sendTurn).not.toHaveBeenCalled();

    const composer = screen.getByLabelText('Действие игрока');
    expect(composer).toBeEnabled();

    fireEvent.change(composer, {
      target: { value: 'Я пробую действовать без готовых вариантов.' },
    });

    expect(screen.getByRole('button', { name: 'Отправить действие' })).toBeEnabled();
    expect(window.infinity.storyRuntime.sendTurn).not.toHaveBeenCalled();
  });

  it('retries a failed narrator turn and shows the replacement content', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([
        message({ id: 'user-1', role: 'user', content: 'Я захожу на кухню.', orderIndex: 0 }),
        message({
          id: 'assistant-failed',
          orderIndex: 1,
          status: 'error',
          content: 'Не удалось сгенерировать ответ нарратора.',
        }),
      ]),
    );

    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Повторить ход нарратора' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.regenerateAssistantMessage).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        assistantMessageId: 'assistant-failed',
      });
    });
    expect(await screen.findByText('Анна продолжает сцену без сбоя.')).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.queryByText('Не удалось сгенерировать ответ нарратора.'),
      ).not.toBeInTheDocument();
    });
  });

  it('shows retry errors while leaving the failed narrator turn visible', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([
        message({ id: 'user-1', role: 'user', content: 'Я захожу на кухню.', orderIndex: 0 }),
        message({
          id: 'assistant-failed',
          orderIndex: 1,
          status: 'error',
          content: 'Не удалось сгенерировать ответ нарратора.',
        }),
      ]),
    );
    vi.mocked(window.infinity.storyRuntime.regenerateAssistantMessage).mockRejectedValueOnce({
      userFacing: {
        code: 'retry-failed',
        message: 'Повторный ход тоже сорвался.',
      },
    });

    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Повторить ход нарратора' }));

    expect(await screen.findByText('Повторный ход тоже сорвался.')).toBeInTheDocument();
    expect(screen.getByText('Не удалось сгенерировать ответ нарратора.')).toBeInTheDocument();
  });

  it('regenerates the latest narrator turn with user instructions', async () => {
    renderStory();

    const assistantRows = await screen.findAllByRole('article');
    const latestAssistantRow = assistantRows.at(-1);

    expect(latestAssistantRow).toBeDefined();

    fireEvent.click(
      within(latestAssistantRow as HTMLElement).getByRole('button', {
        name: 'Перегенерировать ответ',
      }),
    );

    const dialog = await screen.findByRole('dialog', { name: 'Перегенерировать ответ' });

    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Указания' }), {
      target: { value: 'Сделай короче и добавь больше действия.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Перегенерировать' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.regenerateAssistantMessage).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        assistantMessageId: 'assistant-1',
        instructions: 'Сделай короче и добавь больше действия.',
      });
    });
    expect(await screen.findByText('Анна продолжает сцену без сбоя.')).toBeInTheDocument();
    expect(
      screen.queryByRole('dialog', { name: 'Перегенерировать ответ' }),
    ).not.toBeInTheDocument();
  });

  it('regenerates without instructions when the reason field is left empty', async () => {
    renderStory();

    const assistantRows = await screen.findAllByRole('article');
    const latestAssistantRow = assistantRows.at(-1);

    fireEvent.click(
      within(latestAssistantRow as HTMLElement).getByRole('button', {
        name: 'Перегенерировать ответ',
      }),
    );

    const dialog = await screen.findByRole('dialog', { name: 'Перегенерировать ответ' });
    const submit = within(dialog).getByRole('button', { name: 'Перегенерировать' });

    // Кнопка активна без причины — регенерация одним кликом.
    expect(submit).toBeEnabled();
    fireEvent.click(submit);

    await waitFor(() => {
      expect(window.infinity.storyRuntime.regenerateAssistantMessage).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        assistantMessageId: 'assistant-1',
      });
    });
  });

  it('edits the latest player turn and regenerates from the corrected action', async () => {
    renderStory();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Изменить ход и перегенерировать' }),
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Изменить ход и перегенерировать',
    });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Действие игрока' }), {
      target: { value: 'Я захожу на кухню и сажусь за стол.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Сохранить и перегенерировать' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.rollbackToMessage).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        targetUserMessageId: 'user-1',
        content: 'Я захожу на кухню и сажусь за стол.',
      });
    });
    expect(
      await screen.findByText('Нарратор отвечает на исправленный ход.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('dialog', { name: 'Изменить ход и перегенерировать' }),
    ).not.toBeInTheDocument();
  });

  it('stops an in-flight turn and returns the action to the composer', async () => {
    let rejectSend!: (reason: unknown) => void;
    vi.mocked(window.infinity.storyRuntime.sendTurn).mockImplementationOnce(
      () =>
        new Promise<IpcResponse<'storyRuntime:sendTurn'>>((_resolve, reject) => {
          rejectSend = reject;
        }),
    );

    renderStory();

    const composer = await screen.findByRole('textbox', { name: 'Действие игрока' });
    fireEvent.change(composer, { target: { value: 'Я открываю дверь.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить действие' }));

    // While the turn streams, «Отправить» becomes «Стоп».
    const stopButton = await screen.findByRole('button', { name: 'Остановить генерацию' });
    fireEvent.click(stopButton);

    await waitFor(() => {
      expect(window.infinity.storyRuntime.cancelTurn).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
      });
    });

    // Server rejects the aborted turn → the action returns to the composer, no error surfaced.
    act(() => {
      rejectSend(new Error('aborted'));
    });

    await waitFor(() => {
      expect((screen.getByRole('textbox', { name: 'Действие игрока' }) as HTMLTextAreaElement).value).toBe(
        'Я открываю дверь.',
      );
    });
    expect(screen.queryByText('Не удалось отправить действие.')).not.toBeInTheDocument();
  });

  it('only exposes choice generation on the latest completed narrator turn', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([
        message({ id: 'assistant-old', orderIndex: 0, content: 'Старый ответ.' }),
        message({
          id: 'assistant-latest',
          orderIndex: 1,
          content: 'Последний ответ.',
        }),
      ]),
    );

    renderStory();

    await screen.findByText('Последний ответ.');

    expect(screen.getAllByRole('button', { name: 'Сгенерировать варианты' })).toHaveLength(1);
  });

  it('hides choice generation after any later turn already exists', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([
        message({ id: 'assistant-latest', orderIndex: 1, content: 'Последний ответ.' }),
        message({
          id: 'user-later',
          role: 'user',
          orderIndex: 2,
          content: 'Я уже сделал следующий ход.',
        }),
      ]),
    );

    renderStory();

    await screen.findByText('Я уже сделал следующий ход.');

    expect(
      screen.queryByRole('button', { name: 'Сгенерировать варианты' }),
    ).not.toBeInTheDocument();
  });

  it('renders completed scenes as read-only', async () => {
    renderStory(
      session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
          },
        },
      }),
    );

    expect(await screen.findByText('Сцена завершена')).toBeInTheDocument();
    expect(screen.getByLabelText('Действие игрока')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Отправить действие' })).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: 'Сгенерировать варианты' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Завершить сцену' })).not.toBeInTheDocument();
  });

  it('reopens a pending completion review for completed read-only scenes', async () => {
    const onOpenCompletionReviewPage = vi.fn();

    renderStory(
      session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completionReview: completionReview(),
          },
        },
      }),
      { onOpenCompletionReviewPage },
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Открыть завершение' }));

    expect(onOpenCompletionReviewPage).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: 'Завершение сцены' })).not.toBeInTheDocument();
    expect(window.infinity.storyScenes.complete).not.toHaveBeenCalled();
  });

  it('navigates straight to the completion review page without any RPC when completing a playable scene', async () => {
    // Посекционный сбор завершения (00plans/story-completion-gathering-plan.md): «Завершить сцену»
    // больше не запускает монолитный storyScenes.complete — только навигация. Сбор запускается и
    // ведётся с самого экрана завершения.
    const onOpenCompletionReviewPage = vi.fn();

    renderStory(session(), { onOpenCompletionReviewPage });

    fireEvent.click(await screen.findByRole('button', { name: 'Завершить сцену' }));

    await waitFor(() => {
      expect(onOpenCompletionReviewPage).toHaveBeenCalledTimes(1);
    });
    expect(window.infinity.storyScenes.complete).not.toHaveBeenCalled();
    expect(window.infinity.storyScenes.applyCompletionReview).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Завершение сцены' })).not.toBeInTheDocument();
  });

  it('freezes the composer with a gathering banner while the scene is completing, and its button opens the completion screen', async () => {
    const onOpenCompletionReviewPage = vi.fn();

    renderStory(
      session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completing',
            preparationRequired: false,
          },
        },
      }),
      { onOpenCompletionReviewPage },
    );

    expect(await screen.findByText('Идёт сбор итогов')).toBeInTheDocument();
    expect(screen.getByText('Идёт сбор итогов сцены')).toBeInTheDocument();
    expect(screen.getByLabelText('Действие игрока')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Завершить сцену' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть экран завершения' }));
    expect(onOpenCompletionReviewPage).toHaveBeenCalledTimes(1);
    expect(window.infinity.storyScenes.complete).not.toHaveBeenCalled();
  });

  it('opens the story codex drawer from the header', async () => {
    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Открыть кодекс' }));

    expect(useUiStore.getState().activeOverlay).toBe('storyCodex');
  });

  it('shows character ref slugs in the scene player role selector while keeping internal option values', async () => {
    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: /Роль:/u }));

    const characterSelect = await screen.findByRole('combobox', { name: 'Персонаж игрока' });
    const annaOption = await within(characterSelect).findByRole('option', {
      name: 'Анна (CH_ANNA_1)',
    });

    expect(annaOption).toHaveValue('anna');
    expect(within(characterSelect).queryByRole('option', { name: 'Анна' })).not.toBeInTheDocument();
  });

  it('opens story context and trace diagnostics without touching chat context state', async () => {
    renderStory();

    const contextButton = await screen.findByRole('button', { name: /Контекст сцены: 2%/i });

    expect(window.infinity.storyRuntime.getContextState).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'scene-1',
    });
    expect(window.infinity.chatRuntime.getContextState).not.toHaveBeenCalled();

    fireEvent.click(contextButton);
    const contextDialog = await screen.findByRole('dialog', { name: 'Контекст сессии' });

    expect(within(contextDialog).getAllByText('Story canon').length).toBeGreaterThan(0);

    const assistantRow = (await screen.findAllByRole('article'))[1] as HTMLElement;
    fireEvent.click(within(assistantRow).getByRole('button', { name: 'Открыть трейс ответа' }));

    const traceDialog = await screen.findByRole('dialog', { name: 'Трейс ответа' });

    expect(await within(traceDialog).findByText('Story context assembly')).toBeInTheDocument();
    expect(window.infinity.messageTraces.get).toHaveBeenCalledWith({
      assistantMessageId: 'assistant-1',
      sessionId: 'scene-1',
    });
  });

  it('renders input/output sections for v2 pipeline trace nodes', async () => {
    renderStory();

    const assistantRow = (await screen.findAllByRole('article'))[1] as HTMLElement;
    fireEvent.click(within(assistantRow).getByRole('button', { name: 'Открыть трейс ответа' }));

    const traceDialog = await screen.findByRole('dialog', { name: 'Трейс ответа' });

    // The default-selected legacy node has no input/output payload and keeps the raw JSON dump.
    await within(traceDialog).findByText('Story context assembly');
    expect(within(traceDialog).queryByRole('heading', { name: 'Вход' })).not.toBeInTheDocument();

    fireEvent.click(within(traceDialog).getByRole('button', { name: /Писатель/u }));

    expect(await within(traceDialog).findByRole('heading', { name: 'Вход' })).toBeInTheDocument();
    expect(within(traceDialog).getByRole('heading', { name: 'Выход' })).toBeInTheDocument();
    expect(within(traceDialog).getByText(/WRITER_INSTRUCTION/u)).toBeInTheDocument();
    expect(within(traceDialog).getByText(/Финальная проза хода\./u)).toBeInTheDocument();
  });

  it('keeps the story context action disabled while context state is loading', async () => {
    vi.mocked(window.infinity.storyRuntime.getContextState).mockReturnValueOnce(
      new Promise<StoryContextState>(() => undefined),
    );

    renderStory();

    const contextButton = await screen.findByRole('button', {
      name: 'Контекст сцены: загрузка',
    });

    expect(contextButton).toBeDisabled();

    fireEvent.click(contextButton);

    expect(screen.queryByRole('dialog', { name: 'Контекст сессии' })).not.toBeInTheDocument();
  });
});
