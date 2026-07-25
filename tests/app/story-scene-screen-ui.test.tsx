import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { storyScenePreparationSessionQueryKey } from '@features/projects/story-scene-query-keys';
import type { IpcResponse } from '@shared/ipc';
import type { StorySceneAgentClarityRow } from '@features/story/story-scene-agent-clarity-model';
import {
  ActorControllerControls,
  ResetSceneGeneratedDialog,
  SceneReferenceChecklist,
  SceneSummary,
  SceneValidationError,
  StorySceneScreenHeader,
} from '@features/story/story-scene-screen-ui';
import type { StorySceneForm } from '@features/story/story-scene-screen-content';
import {
  mockBridge,
  renderStoryScene,
  session as sceneSession,
} from './story-scene-preparation-test-utils';

type CharacterEntity = IpcResponse<'storyCodex:listEntities'>[number];

const timestamp = '2026-05-29T10:00:00.000Z';

describe('story scene screen UI', () => {
  it('renders scene header controls and emits action callbacks', () => {
    const onBack = vi.fn();
    const onDelete = vi.fn();
    const onOpenCopilot = vi.fn();
    const onResetGenerated = vi.fn();
    const onSave = vi.fn();
    const onStart = vi.fn();

    const { rerender } = render(
      <StorySceneScreenHeader
        canResetGenerated
        deleteStatus="idle"
        isEditable
        isReadyToStart
        loadStatus="loaded"
        onBack={onBack}
        onDelete={onDelete}
        onOpenCopilot={onOpenCopilot}
        onResetGenerated={onResetGenerated}
        onSave={onSave}
        onStart={onStart}
        projectTitle="Пансионат у моря"
        resetStatus="idle"
        saveErrorMessage=""
        saveStatus="saved"
        sessionLoaded
        title="Кухня утром"
      />,
    );

    expect(screen.getByRole('heading', { name: 'Кухня утром' })).toBeInTheDocument();
    expect(screen.getByText('Story scene')).toBeInTheDocument();
    expect(screen.getByText('Пансионат у моря')).toBeInTheDocument();
    expect(screen.getByText('Сохранено')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Назад к пульту' }));
    fireEvent.click(screen.getByRole('button', { name: 'Соавтор' }));
    fireEvent.click(screen.getByRole('button', { name: 'Очистить сцену' }));
    fireEvent.click(screen.getByRole('button', { name: 'Удалить сцену' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить сцену' }));
    fireEvent.click(screen.getByRole('button', { name: 'Запустить сцену' }));

    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onOpenCopilot).toHaveBeenCalledTimes(1);
    expect(onResetGenerated).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledTimes(1);

    rerender(
      <StorySceneScreenHeader
        canResetGenerated
        deleteStatus="deleting"
        isEditable={false}
        isReadyToStart={false}
        loadStatus="error"
        onBack={onBack}
        onDelete={onDelete}
        onOpenCopilot={onOpenCopilot}
        onResetGenerated={onResetGenerated}
        onSave={onSave}
        onStart={onStart}
        projectTitle={null}
        resetStatus="resetting"
        saveErrorMessage="Не удалось сохранить сцену."
        saveStatus="error"
        sessionLoaded={false}
        title="Сцена"
      />,
    );

    expect(screen.getByText('Редактор сцены')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Соавтор' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Очистить сцену' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Удалить сцену' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Сохранить сцену' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Запустить сцену' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Не сохранено');

    fireEvent.click(screen.getByRole('button', { name: 'Соавтор' }));
    fireEvent.click(screen.getByRole('button', { name: 'Очистить сцену' }));
    fireEvent.click(screen.getByRole('button', { name: 'Удалить сцену' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить сцену' }));
    fireEvent.click(screen.getByRole('button', { name: 'Запустить сцену' }));

    expect(onOpenCopilot).toHaveBeenCalledTimes(1);
    expect(onResetGenerated).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledTimes(1);

    rerender(
      <StorySceneScreenHeader
        canResetGenerated
        deleteStatus="idle"
        isEditable
        isReadyToStart
        loadStatus="loaded"
        onBack={onBack}
        onDelete={onDelete}
        onOpenCopilot={onOpenCopilot}
        onResetGenerated={onResetGenerated}
        onSave={onSave}
        onStart={onStart}
        projectTitle="Пансионат у моря"
        resetStatus="idle"
        saveErrorMessage=""
        saveStatus="saving"
        sessionLoaded
        title="Кухня утром"
      />,
    );

    expect(screen.getByRole('button', { name: 'Сохранить сцену' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Запустить сцену' })).toBeDisabled();
  });

  it('disables the start button when the readiness checklist is not satisfied yet', () => {
    render(
      <StorySceneScreenHeader
        canResetGenerated
        deleteStatus="idle"
        isEditable
        isReadyToStart={false}
        loadStatus="loaded"
        onBack={vi.fn()}
        onDelete={vi.fn()}
        onOpenCopilot={vi.fn()}
        onResetGenerated={vi.fn()}
        onSave={vi.fn()}
        onStart={vi.fn()}
        projectTitle="Пансионат у моря"
        resetStatus="idle"
        saveErrorMessage=""
        saveStatus="idle"
        sessionLoaded
        title="Кухня утром"
      />,
    );

    // Гейт кнопки запуска синхронизирован с чек-листом готовности: сохранение при этом доступно.
    expect(screen.getByRole('button', { name: 'Сохранить сцену' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Запустить сцену' })).toBeDisabled();
  });

  // Фазовый гейт отката (00plans/story-scene-reset-redesign-plan.md): контейнер запрещает
  // «Очистить сцену» для completed/completing — хедер обязан уважать флаг даже в остальном
  // «живом» состоянии (кнопка удаления рядом остаётся доступной).
  it('disables only the reset action when the phase gate is closed', () => {
    const onResetGenerated = vi.fn();

    render(
      <StorySceneScreenHeader
        canResetGenerated={false}
        deleteStatus="idle"
        isEditable
        isReadyToStart
        loadStatus="loaded"
        onBack={vi.fn()}
        onDelete={vi.fn()}
        onOpenCopilot={vi.fn()}
        onResetGenerated={onResetGenerated}
        onSave={vi.fn()}
        onStart={vi.fn()}
        projectTitle="Пансионат у моря"
        resetStatus="idle"
        saveErrorMessage=""
        saveStatus="idle"
        sessionLoaded
        title="Кухня утром"
      />,
    );

    const resetButton = screen.getByRole('button', { name: 'Очистить сцену' });
    expect(resetButton).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Удалить сцену' })).toBeEnabled();

    fireEvent.click(resetButton);
    expect(onResetGenerated).not.toHaveBeenCalled();
  });

  // Актуализированный текст диалога очистки: «вернётся в подготовку», откат применённой психики,
  // повторное подтверждение подготовки.
  it('renders the updated reset dialog copy and emits confirm/cancel callbacks', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();

    render(
      <ResetSceneGeneratedDialog
        errorMessage=""
        isResetting={false}
        onCancel={onCancel}
        onConfirm={onConfirm}
        sceneTitle="Кухня утром"
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'Очистить сцену?' });
    expect(dialog).toHaveTextContent(
      'Сцена „Кухня утром“ вернётся в подготовку: все ходы, память сцены, сводки и состояние будут удалены, применённая по ходам психика откатится.',
    );
    expect(dialog).toHaveTextContent('Подготовку нужно будет заново подтвердить.');
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Очистить' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Отмена' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('locks the reset dialog while resetting and surfaces the error as an alert', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();

    const { rerender } = render(
      <ResetSceneGeneratedDialog
        errorMessage=""
        isResetting
        onCancel={onCancel}
        onConfirm={onConfirm}
        sceneTitle="Кухня утром"
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'Очистить сцену?' });
    const confirmButton = within(dialog).getByRole('button', { name: 'Очищаю...' });
    const cancelButton = within(dialog).getByRole('button', { name: 'Отмена' });
    expect(confirmButton).toBeDisabled();
    expect(cancelButton).toBeDisabled();

    fireEvent.click(confirmButton);
    fireEvent.click(cancelButton);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();

    rerender(
      <ResetSceneGeneratedDialog
        errorMessage="Не удалось очистить сцену."
        isResetting={false}
        onCancel={onCancel}
        onConfirm={onConfirm}
        sceneTitle="Кухня утром"
      />,
    );

    expect(within(dialog).getByRole('alert')).toHaveTextContent('Не удалось очистить сцену.');
  });

  it('renders scene reference checklist and emits refSlug selection changes', () => {
    const onToggle = vi.fn();

    render(
      <SceneReferenceChecklist
        aria-label="Участники сцены"
        emptyLabel="Сначала добавьте персонажей."
        items={[
          character({ id: 'hero', label: 'Герой', refSlug: 'CH_HERO_1' }),
          character({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
        ]}
        labelPrefix="Участник"
        onToggle={onToggle}
        selectedText="CH_HERO_1"
      />,
    );

    const group = screen.getByRole('group', { name: 'Участники сцены' });
    expect(within(group).getByLabelText('Участник Герой (CH_HERO_1)')).toBeChecked();

    fireEvent.click(within(group).getByLabelText('Участник Мила (CH_MILA_1)'));

    expect(onToggle).toHaveBeenCalledWith('CH_MILA_1', true);
  });

  it('renders actor controller choices and emits the selected controller', () => {
    const onChange = vi.fn();
    const hero = character({ id: 'hero', label: 'Герой', refSlug: 'CH_HERO_1' });

    render(
      <ActorControllerControls
        characters={[hero]}
        onChange={onChange}
        playerRoleEntityId={null}
        playerRoleMode="director"
      />,
    );

    expect(screen.getByLabelText('AI управляет Герой (CH_HERO_1)')).toBeChecked();

    fireEvent.click(screen.getByLabelText('Игрок управляет Герой (CH_HERO_1)'));

    expect(onChange).toHaveBeenCalledWith(hero, 'player');
  });

  it('renders actor controller status descriptors without changing radio behavior', () => {
    const onChange = vi.fn();
    const hero = character({ id: 'hero', label: 'Герой', refSlug: 'CH_HERO_1' });
    const mila = character({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' });
    const ren = character({ id: 'ren', label: 'Рен', refSlug: 'CH_REN_1' });

    render(
      <ActorControllerControls
        agentRows={[
          agentRow(hero, {
            controllerLabel: 'Игрок управляет',
            controllerDescription: 'AI-проход для этого персонажа не выбран.',
            selectedForScene: false,
            tone: 'muted',
          }),
          agentRow(mila, {
            controllerLabel: 'AI-персонаж сцены',
            controllerDescription: 'Нарратор получит отдельный intent персонажа.',
            selectedForScene: true,
            tone: 'success',
          }),
          agentRow(ren, {
            controllerLabel: 'AI-персонаж сцены',
            controllerDescription: 'Нарратор получит отдельный intent персонажа.',
            selectedForScene: true,
            tone: 'warning',
          }),
        ]}
        characters={[hero, mila, ren]}
        onChange={onChange}
        playerRoleEntityId="hero"
        playerRoleMode="character"
      />,
    );

    expect(screen.getByText('Игрок управляет')).toBeInTheDocument();
    expect(screen.getAllByText('AI-персонаж сцены')).toHaveLength(2);
    expect(screen.getByText('AI-проход для этого персонажа не выбран.')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Игрок управляет Мила (CH_MILA_1)'));

    expect(onChange).toHaveBeenCalledWith(mila, 'player');
  });

  it('renders scene summary and validation errors', () => {
    render(
      <>
        <SceneSummary form={sceneForm()} phase="ready" roleModeLabel="Режиссер" />
        <SceneValidationError code="participantsRequired" />
      </>,
    );

    expect(screen.getByText('Готова')).toBeInTheDocument();
    expect(screen.getByText('Кухня')).toBeInTheDocument();
    expect(screen.getByText('4 ходов, камерная сцена')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Укажите хотя бы одного участника.');
  });
});

// Контейнерный маппинг фазы сцены на гейт отката (StorySceneScreen.canResetGenerated):
// completed/completing → кнопка запрещена (итоги применены / идёт сбор), draft/ready/playing —
// доступна. Плюс полный confirm-флоу старого экрана: RPC + кэш гейта + чистка кэшей хода.
describe('StorySceneScreen reset generated gate and flow', () => {
  function scenePhaseSession(phase: string) {
    return sceneSession({
      settings: {
        story: {
          sessionKind: 'scene',
          phase,
          preparationRequired: phase === 'draft',
        },
      },
    });
  }

  it('disables the reset action on completed and completing scenes', async () => {
    for (const phase of ['completed', 'completing']) {
      mockBridge({ loadedSession: scenePhaseSession(phase) });
      const view = renderStoryScene();

      // Дожидаемся конца загрузки (не-editable фазы показывают launched-состояние), иначе кнопка
      // «disabled из-за loading» дала бы ложноположительный результат.
      await screen.findByText('Сцена уже запущена');
      expect(screen.getByRole('button', { name: 'Очистить сцену' })).toBeDisabled();

      view.unmount();
    }
  });

  it('keeps the reset action available on draft, ready and playing scenes', async () => {
    const cases = [
      { phase: 'draft', marker: 'Стартовая ситуация' },
      { phase: 'ready', marker: 'Сцена готова к игре' },
      { phase: 'playing', marker: 'Сцена уже запущена' },
    ];

    for (const { phase, marker } of cases) {
      mockBridge({ loadedSession: scenePhaseSession(phase) });
      const view = renderStoryScene();

      if (phase === 'draft') {
        await screen.findByLabelText(marker);
      } else {
        await screen.findByText(marker);
      }
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Очистить сцену' })).toBeEnabled();
      });

      view.unmount();
    }
  });

  it('resets a playing scene, seeds the gate cache and drops turn caches on confirm', async () => {
    mockBridge({ loadedSession: scenePhaseSession('playing') });
    const queryClient = createInfinityQueryClient();
    const removeSpy = vi.spyOn(queryClient, 'removeQueries');

    renderStoryScene({}, { queryClient });

    await screen.findByText('Сцена уже запущена');
    fireEvent.click(screen.getByRole('button', { name: 'Очистить сцену' }));

    const dialog = await screen.findByRole('dialog', { name: 'Очистить сцену?' });
    expect(dialog).toHaveTextContent('вернётся в подготовку');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Очистить' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.resetGenerated).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
      });
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Очистить сцену?' })).not.toBeInTheDocument();
    });

    // Кэш гейта получил draft-сессию (StoryProjectSessionGate по фазе вернёт экран подготовки),
    // кэши хода очищенной сцены выброшены — как на экране живой сцены.
    expect(queryClient.getQueryData(storyScenePreparationSessionQueryKey('session-1'))).toEqual(
      scenePhaseSession('draft'),
    );
    const removedKeys = removeSpy.mock.calls.map(([filters]) => filters?.queryKey);
    expect(removedKeys).toEqual(
      expect.arrayContaining([
        ['story-session-message-pages', 'session-1'],
        ['story-context-state', 'project-1', 'session-1'],
        ['storySceneCheckpoints', 'project-1', 'session-1'],
        ['storyRuntime', 'pendingSubjectiveProposals', 'project-1', 'session-1'],
        ['story-scene-control-live', 'session-1'],
        ['story-scene-control-memory', 'project-1', 'session-1'],
      ]),
    );
  });
});

function character(overrides: Partial<CharacterEntity> = {}): CharacterEntity {
  return {
    id: 'character-1',
    projectId: 'project-1',
    kindId: 'character',
    label: 'Герой',
    summary: 'Главный участник сцены.',
    status: 'active',
    attributes: {},
    refSlug: 'CH_HERO_1',
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function agentRow(
  characterEntity: CharacterEntity,
  {
    controllerDescription,
    controllerLabel,
    selectedForScene,
    tone,
  }: {
    readonly controllerDescription: string;
    readonly controllerLabel: string;
    readonly selectedForScene: boolean;
    readonly tone: StorySceneAgentClarityRow['controller']['tone'];
  },
): StorySceneAgentClarityRow {
  return {
    character: characterEntity,
    controller: {
      description: controllerDescription,
      label: controllerLabel,
      tone,
    },
    isParticipant: true,
    selectedForScene,
  };
}

function sceneForm(overrides: Partial<StorySceneForm> = {}): StorySceneForm {
  return {
    title: 'Кухня утром',
    location: 'Кухня',
    participantsText: 'CH_HERO_1',
    openingSituation: 'Чайник свистит.',
    possibleDevelopmentsText: '',
    playerRoleMode: 'director',
    playerRoleEntityId: null,
    playerRoleLabel: 'Режиссер',
    playerRoleInstructions: '',
    softLengthValue: '4',
    softLengthNote: 'камерная сцена',
    referenceFileIds: [],
    referenceMemoryItemIds: [],
    referenceStoryEntityIds: [],
    referenceStoryEventIds: [],
    ...overrides,
  };
}
