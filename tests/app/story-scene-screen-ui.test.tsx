import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import type { IpcResponse } from '@shared/ipc';
import type { StorySceneAgentClarityRow } from '@features/story/story-scene-agent-clarity-model';
import {
  ActorControllerControls,
  SceneProfileProposalPreview,
  SceneReferenceChecklist,
  SceneSummary,
  SceneValidationError,
  StorySceneScreenHeader,
} from '@features/story/story-scene-screen-ui';
import type { SceneProfileProposal, StorySceneForm } from '@features/story/story-scene-proposals';

type CharacterEntity = IpcResponse<'storyCodex:listEntities'>[number];

const timestamp = '2026-05-29T10:00:00.000Z';

describe('story scene screen UI', () => {
  it('renders scene header controls and emits action callbacks', () => {
    const onAssistantToggle = vi.fn();
    const onBack = vi.fn();
    const onDelete = vi.fn();
    const onResetGenerated = vi.fn();
    const onSave = vi.fn();
    const onStart = vi.fn();

    const { rerender } = render(
      <StorySceneScreenHeader
        assistantOpen={false}
        deleteStatus="idle"
        isEditable
        isReadyToStart
        loadStatus="loaded"
        onAssistantToggle={onAssistantToggle}
        onBack={onBack}
        onDelete={onDelete}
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
    fireEvent.click(screen.getByRole('button', { name: 'AI ассистент' }));
    fireEvent.click(screen.getByRole('button', { name: 'Очистить сцену' }));
    fireEvent.click(screen.getByRole('button', { name: 'Удалить сцену' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить сцену' }));
    fireEvent.click(screen.getByRole('button', { name: 'Запустить сцену' }));

    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onAssistantToggle).toHaveBeenCalledTimes(1);
    expect(onResetGenerated).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledTimes(1);

    rerender(
      <StorySceneScreenHeader
        assistantOpen
        deleteStatus="deleting"
        isEditable={false}
        isReadyToStart={false}
        loadStatus="error"
        onAssistantToggle={onAssistantToggle}
        onBack={onBack}
        onDelete={onDelete}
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
    expect(screen.getByRole('button', { name: 'AI ассистент' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Очистить сцену' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Удалить сцену' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Сохранить сцену' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Запустить сцену' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Не сохранено');

    fireEvent.click(screen.getByRole('button', { name: 'AI ассистент' }));
    fireEvent.click(screen.getByRole('button', { name: 'Очистить сцену' }));
    fireEvent.click(screen.getByRole('button', { name: 'Удалить сцену' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить сцену' }));
    fireEvent.click(screen.getByRole('button', { name: 'Запустить сцену' }));

    expect(onAssistantToggle).toHaveBeenCalledTimes(1);
    expect(onResetGenerated).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledTimes(1);

    rerender(
      <StorySceneScreenHeader
        assistantOpen={false}
        deleteStatus="idle"
        isEditable
        isReadyToStart
        loadStatus="loaded"
        onAssistantToggle={onAssistantToggle}
        onBack={onBack}
        onDelete={onDelete}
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
        assistantOpen={false}
        deleteStatus="idle"
        isEditable
        isReadyToStart={false}
        loadStatus="loaded"
        onAssistantToggle={vi.fn()}
        onBack={vi.fn()}
        onDelete={vi.fn()}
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
            agentLabel: 'Агент включен',
            agentDescription: 'Готов к скрытому персональному проходу.',
            controllerLabel: 'Игрок управляет',
            controllerDescription: 'AI-проход для этого персонажа не выбран.',
            selectedForScene: false,
            tone: 'muted',
          }),
          agentRow(mila, {
            agentLabel: 'Агент включен',
            agentDescription: 'Готов к скрытому персональному проходу.',
            controllerLabel: 'AI-персонаж сцены',
            controllerDescription: 'Нарратор получит отдельный intent персонажа.',
            selectedForScene: true,
            tone: 'success',
          }),
          agentRow(ren, {
            agentLabel: 'Включится при запуске',
            agentDescription: 'Черновой агент будет включен перед стартом сцены.',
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
    expect(screen.getAllByText('Агент включен')).toHaveLength(2);
    expect(screen.getByText('Включится при запуске')).toBeInTheDocument();
    expect(screen.getByText('AI-проход для этого персонажа не выбран.')).toBeInTheDocument();
    expect(
      screen.getByText('Черновой агент будет включен перед стартом сцены.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Игрок управляет Мила (CH_MILA_1)'));

    expect(onChange).toHaveBeenCalledWith(mila, 'player');
  });

  it('renders proposal preview while disabling invalid accept actions', () => {
    const onAllChangesStatus = vi.fn();
    const onChangeStatus = vi.fn();

    render(
      <SceneProfileProposalPreview
        onAllChangesStatus={onAllChangesStatus}
        onChangeStatus={onChangeStatus}
        proposal={proposal()}
      />,
    );

    expect(screen.getByText('2 полей ожидают решения')).toBeInTheDocument();
    expect(screen.getByText('Неизвестная ссылка')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Принять все' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Принять поле Участники' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Отклонить поле Название' }));

    expect(onChangeStatus).toHaveBeenCalledWith('title-0', false);

    fireEvent.click(screen.getByRole('button', { name: 'Принять все' }));

    expect(onAllChangesStatus).toHaveBeenCalledWith(true);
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

function character(overrides: Partial<CharacterEntity> = {}): CharacterEntity {
  return {
    id: 'character-1',
    projectId: 'project-1',
    kindId: 'character',
    label: 'Герой',
    summary: 'Главный участник сцены.',
    visibility: 'assistant-visible',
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
    agentDescription,
    agentLabel,
    controllerDescription,
    controllerLabel,
    selectedForScene,
    tone,
  }: {
    readonly agentDescription: string;
    readonly agentLabel: string;
    readonly controllerDescription: string;
    readonly controllerLabel: string;
    readonly selectedForScene: boolean;
    readonly tone: StorySceneAgentClarityRow['agentStatus']['tone'];
  },
): StorySceneAgentClarityRow {
  return {
    agentStatus: {
      description: agentDescription,
      label: agentLabel,
      tone,
    },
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

function proposal(): SceneProfileProposal {
  return {
    summary: 'Уточнить сцену',
    changes: [
      {
        field: 'title',
        id: 'title-0',
        label: 'Название',
        nextValue: 'Новое название',
        previousValue: 'Старое название',
      },
      {
        field: 'participantsText',
        id: 'participants-1',
        label: 'Участники',
        nextValue: 'missing-ref',
        previousValue: '',
        validationError: 'Неизвестная ссылка',
      },
    ],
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
