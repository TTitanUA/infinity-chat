import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { StorySceneScreenContent } from '@features/story/story-scene-screen-content';
import type {
  CharacterEntity,
  LocationEntity,
  SceneRoleMode,
} from '@features/story/story-scene-screen-model';
import type { SceneProfileProposal, StorySceneForm } from '@features/story/story-scene-proposals';

const timestamp = '2026-06-08T12:00:00.000Z';

describe('story scene screen content', () => {
  it('renders load-state messages', () => {
    const { rerender } = renderContent({ loadStatus: 'loading' });

    expect(screen.getByText('Загружаем сцену...')).toBeInTheDocument();

    rerender(content({ loadStatus: 'template-required' }));
    expect(screen.getByText('Сначала выберите шаблон истории.')).toBeInTheDocument();

    rerender(content({ loadStatus: 'not-found' }));
    expect(screen.getByText('Сцена не найдена.')).toBeInTheDocument();

    rerender(content({ form: null, loadStatus: 'error' }));
    expect(screen.getByText('Не удалось открыть экран сцены.')).toBeInTheDocument();
  });

  it('renders launched scene state and emits open-scene callback', () => {
    const onOpenScene = vi.fn();

    renderContent({
      isEditable: false,
      loadStatus: 'loaded',
      onOpenScene,
      scenePhase: 'playing',
    });

    expect(screen.getByText('Сцена уже запущена')).toBeInTheDocument();
    expect(screen.getByText('Идет')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть сцену' }));

    expect(onOpenScene).toHaveBeenCalledWith('scene-1');
  });

  it('renders editable form and emits field, proposal and submit callbacks', () => {
    const onActorControllerChange = vi.fn();
    const onClearValidationError = vi.fn();
    const onFormSubmit = vi.fn();
    const onNpcAgentReferenceChange = vi.fn();
    const onParticipantReferenceChange = vi.fn();
    const onProposalChangeStatus = vi.fn();
    const onRoleModeChange = vi.fn();
    const onUpdateForm = vi.fn();
    const hero = character({ id: 'hero', label: 'Герой', refSlug: 'CH_HERO_1' });
    const mila = character({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' });

    renderContent({
      characters: [hero, mila],
      locations: [locationEntity({ label: 'Кухня', refSlug: 'LOC_KITCHEN_1' })],
      onActorControllerChange,
      onClearValidationError,
      onFormSubmit,
      onNpcAgentReferenceChange,
      onParticipantReferenceChange,
      onProposalChangeStatus,
      onRoleModeChange,
      onUpdateForm,
      proposal: proposal(),
      validationErrors: { location: 'locationRequired' },
    });

    expect(screen.getByRole('region', { name: 'Предложенные правки сцены' })).toBeInTheDocument();
    expect(screen.getByText('Кто на сцене')).toBeInTheDocument();
    expect(screen.getByText('Дополнительные AI-персонажи')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Участники с контроллером AI уже действуют как AI-персонажи сцены. Этот список добавляет персонажей в AI-состав сцены; отдельные модели для персонажей здесь не выбираются.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('AI-агенты NPC')).not.toBeInTheDocument();
    expect(screen.getByText('Укажите место сцены.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Название сцены'), {
      target: { value: 'Новая сцена' },
    });
    fireEvent.click(screen.getAllByRole('button', { name: 'Принять поле Название' })[0]!);
    fireEvent.click(screen.getByLabelText('Участник Мила (CH_MILA_1)'));
    const additionalAgents = screen.getByRole('group', {
      name: 'Дополнительные AI-персонажи',
    });
    fireEvent.click(within(additionalAgents).getByLabelText('AI-персонаж Мила (CH_MILA_1)'));
    fireEvent.change(screen.getByLabelText('Режим роли игрока'), {
      target: { value: 'director' satisfies SceneRoleMode },
    });

    const actorControllers = screen.getByRole('group', { name: 'Контроллеры участников' });
    fireEvent.click(within(actorControllers).getByLabelText('Игрок управляет Герой (CH_HERO_1)'));
    fireEvent.submit(screen.getByRole('form', { name: 'Форма сцены' }));

    expect(onUpdateForm).toHaveBeenCalledWith({ title: 'Новая сцена' });
    expect(onProposalChangeStatus).toHaveBeenCalledWith('title-0', true);
    expect(onParticipantReferenceChange).toHaveBeenCalledWith('CH_MILA_1', true);
    expect(onNpcAgentReferenceChange).toHaveBeenCalledWith('CH_MILA_1', true);
    expect(onRoleModeChange).toHaveBeenCalledWith('director');
    expect(onActorControllerChange).toHaveBeenCalledWith(hero, 'player');
    expect(onFormSubmit).toHaveBeenCalledTimes(1);
  });
});

function renderContent(overrides: Partial<ComponentProps<typeof StorySceneScreenContent>> = {}) {
  return render(content(overrides));
}

function content(overrides: Partial<ComponentProps<typeof StorySceneScreenContent>> = {}) {
  return (
    <StorySceneScreenContent
      agents={[]}
      characters={[character()]}
      form={sceneForm()}
      isEditable
      loadStatus="loaded"
      locations={[]}
      onActorControllerChange={() => undefined}
      onAllProposalChangesStatus={() => undefined}
      onClearValidationError={() => undefined}
      onFormSubmit={() => undefined}
      onNpcAgentReferenceChange={() => undefined}
      onOpenScene={() => undefined}
      onParticipantReferenceChange={() => undefined}
      onProposalChangeStatus={() => undefined}
      onRoleCharacterChange={() => undefined}
      onRoleModeChange={() => undefined}
      onUpdateForm={() => undefined}
      proposal={null}
      sceneId="scene-1"
      scenePhase="draft"
      validationErrors={{}}
      {...overrides}
    />
  );
}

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

function locationEntity(overrides: Partial<LocationEntity> = {}): LocationEntity {
  return {
    id: 'location-1',
    projectId: 'project-1',
    kindId: 'location',
    label: 'Кухня',
    summary: 'Тесное место для тихого конфликта.',
    visibility: 'assistant-visible',
    status: 'active',
    attributes: {},
    refSlug: 'LOC_KITCHEN_1',
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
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
        nextValue: 'Новая сцена',
        previousValue: 'Кухня утром',
      },
    ],
  };
}

function sceneForm(overrides: Partial<StorySceneForm> = {}): StorySceneForm {
  return {
    title: 'Кухня утром',
    location: 'Кухня',
    participantsText: 'CH_HERO_1',
    npcAgentsText: '',
    openingSituation: 'Чайник свистит.',
    possibleDevelopmentsText: '',
    playerRoleMode: 'observer',
    playerRoleEntityId: null,
    playerRoleLabel: 'Наблюдатель',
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
