import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import type { IpcResponse } from '@shared/ipc';
import type { StorySceneAgentClarityRow } from '@features/story/story-scene-agent-clarity-model';
import {
  ActorControllerControls,
  SceneReferenceChecklist,
  SceneSummary,
  SceneValidationError,
  StorySceneScreenHeader,
} from '@features/story/story-scene-screen-ui';
import type { StorySceneForm } from '@features/story/story-scene-screen-content';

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
