import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createDefaultStoryExtractionRunConfig } from '@features/story/story-extraction-run-config';
import {
  CharacterExtractionDialog,
  StoryProjectHubExtractionDialogs,
  StoryReadinessAuditDialog,
  StoryRelationsToolsSidebar,
  createRelationDeleteTarget,
  getStoryHubExtractionDialogCopy,
  type CharacterExtractionPipelineState,
} from '@features/story/story-project-hub-ui';

const noopRunConfigProps = {
  onRunConfigChange: () => undefined,
  onStart: () => undefined,
  runConfig: createDefaultStoryExtractionRunConfig(),
};
import type {
  StoryCodexEntity,
  StoryCodexRelation,
} from '@features/story/story-project-hub-map-model';

const storyEntity = (overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity => ({
  attributes: {},
  createdAt: '2026-05-18T07:50:00.000Z',
  id: 'character-nika',
  kindId: 'character',
  label: 'Ника',
  projectId: 'project-1',
  refSlug: 'CH_NIKA_1',
  status: 'active',
  summary: 'Ищет тайный ход.',
  updatedAt: '2026-05-18T07:50:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const storyRelation = (overrides: Partial<StoryCodexRelation> = {}): StoryCodexRelation => ({
  attributes: {},
  createdAt: '2026-05-18T07:52:00.000Z',
  id: 'relation-1',
  projectId: 'project-1',
  relationType: 'место каникул',
  sourceEntityId: 'character-nika',
  status: 'active',
  strength: 45,
  targetEntityId: 'location-house',
  updatedAt: '2026-05-18T07:52:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

describe('story-project-hub-ui', () => {
  it('renders readiness audit results and closes the dialog', () => {
    const onClose = vi.fn();

    render(
      <StoryReadinessAuditDialog
        onClose={onClose}
        state={{
          content: 'Готовность к сценам: средняя.\nСильные стороны: есть героиня.',
          stage: 'done',
        }}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'Аудит готовности к сценам' });

    expect(within(dialog).getByText('Готовность к сценам: средняя.')).toBeInTheDocument();
    expect(within(dialog).getByText('Сильные стороны: есть героиня.')).toBeInTheDocument();

    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Закрыть' })[0]);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders relation tools and relation display helpers through the sidebar', () => {
    const nika = storyEntity();
    const house = storyEntity({
      id: 'location-house',
      kindId: 'location',
      label: 'Дом',
      refSlug: 'LOC_HOUSE_1',
    });
    const relation = storyRelation();
    const onCreateRelationsFromDraft = vi.fn();
    const onRelationDeleteRequest = vi.fn();
    const onRelationOpen = vi.fn();

    expect(createRelationDeleteTarget({ entities: [nika, house], relation })).toEqual({
      details: 'Ника (CH_NIKA_1) -> Дом (LOC_HOUSE_1)',
      id: 'relation-1',
      title: 'место каникул',
    });

    render(
      <StoryRelationsToolsSidebar
        actionStatus={{ message: 'Связи готовы.', tone: 'success' }}
        entities={[nika, house]}
        isExtractingRelations={false}
        onClose={() => undefined}
        onCreateRelationsFromDraft={onCreateRelationsFromDraft}
        onRelationDeleteRequest={onRelationDeleteRequest}
        onRelationOpen={onRelationOpen}
        relations={[relation]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Создать связи персонажей' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'место каникул Ника (CH_NIKA_1) -> Дом (LOC_HOUSE_1)' }),
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Вывести связь из игры место каникул: Ника (CH_NIKA_1) -> Дом (LOC_HOUSE_1)',
      }),
    );

    expect(onCreateRelationsFromDraft).toHaveBeenCalledWith('characters');
    expect(onRelationOpen).toHaveBeenCalledWith('relation-1');
    expect(onRelationDeleteRequest).toHaveBeenCalledWith('relation-1');
    expect(screen.getByText('Связи готовы.')).toBeInTheDocument();
  });

  it('renders character extraction candidate selection and forwards checkbox changes', () => {
    const onCandidateSelectionChange = vi.fn();
    const state = {
      candidates: [
        {
          evidence: 'Черновик явно описывает Нику.',
          id: 'candidate-nika',
          label: 'Ника',
          name: 'Ника',
        },
      ],
      selectedIds: ['candidate-nika'],
      stage: 'selecting',
    } satisfies CharacterExtractionPipelineState;

    render(
      <CharacterExtractionDialog
        isBusy={false}
        onCandidateSelectionChange={onCandidateSelectionChange}
        onClose={() => undefined}
        onContinue={() => undefined}
        onCreateSelected={() => undefined}
        onProfileSelectionChange={() => undefined}
        state={state}
        {...noopRunConfigProps}
      />,
    );

    const checkbox = screen.getByRole('checkbox', { name: 'Добавить Ника' });

    expect(checkbox).toBeChecked();

    fireEvent.click(checkbox);

    expect(onCandidateSelectionChange).toHaveBeenCalledWith('candidate-nika', false);
  });

  it('renders the configuring stage with sampling sliders, a custom instruction and a start button', () => {
    const onRunConfigChange = vi.fn();
    const onStart = vi.fn();

    render(
      <CharacterExtractionDialog
        isBusy={false}
        onCandidateSelectionChange={() => undefined}
        onClose={() => undefined}
        onContinue={() => undefined}
        onCreateSelected={() => undefined}
        onProfileSelectionChange={() => undefined}
        onRunConfigChange={onRunConfigChange}
        onStart={onStart}
        runConfig={createDefaultStoryExtractionRunConfig()}
        state={{ stage: 'configuring' }}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'Создание персонажей из черновика' });

    expect(within(dialog).getByText('Настройки извлечения')).toBeInTheDocument();
    expect(within(dialog).getByText('Температура')).toBeInTheDocument();

    const instruction = within(dialog).getByRole('textbox');
    fireEvent.change(instruction, { target: { value: 'Все персонажи — подростки.' } });
    expect(onRunConfigChange).toHaveBeenCalledWith({
      customInstruction: 'Все персонажи — подростки.',
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Начать извлечение' }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('keeps extraction dialog copy stable for every hub scope', () => {
    expect(getStoryHubExtractionDialogCopy('characters')).toEqual({
      entityNoun: 'персонажей',
      entityProfileNoun: 'персонажа',
      title: 'Создание персонажей из черновика',
      titleId: 'character-extraction-title',
    });
    expect(getStoryHubExtractionDialogCopy('locations')).toEqual({
      entityNoun: 'локации',
      entityProfileNoun: 'локации',
      title: 'Создание локаций из черновика',
      titleId: 'location-extraction-title',
    });
    expect(getStoryHubExtractionDialogCopy('groups')).toEqual({
      entityNoun: 'группы',
      entityProfileNoun: 'группы',
      title: 'Создание групп из черновика',
      titleId: 'group-extraction-title',
    });
    expect(getStoryHubExtractionDialogCopy('canon')).toEqual({
      entityNoun: 'факты канона',
      entityProfileNoun: 'факта канона',
      title: 'Создание фактов канона из черновика',
      titleId: 'canon-extraction-title',
    });
    expect(getStoryHubExtractionDialogCopy('storylines')).toEqual({
      entityNoun: 'линии истории',
      entityProfileNoun: 'линии истории',
      title: 'Создание линий истории из черновика',
      titleId: 'storyline-extraction-title',
    });
    expect(getStoryHubExtractionDialogCopy('relations')).toEqual({
      entityNoun: 'связей',
      entityProfileNoun: 'связи',
      title: 'Создание связей из черновика',
      titleId: 'relation-extraction-title',
    });
  });

  it('renders extraction dialog suite and forwards generic dialog actions', () => {
    const onClose = vi.fn();
    const onContinue = vi.fn();
    const onCreateSelected = vi.fn();
    const onCandidateSelectionChange = vi.fn();
    const onProfileSelectionChange = vi.fn();

    render(
      <StoryProjectHubExtractionDialogs
        canon={{
          isBusy: false,
          onCandidateSelectionChange: () => undefined,
          onClose: () => undefined,
          onContinue: () => undefined,
          onCreateSelected: () => undefined,
          onProfileSelectionChange: () => undefined,
          state: null,
          ...noopRunConfigProps,
        }}
        character={{
          isBusy: false,
          onCandidateSelectionChange: () => undefined,
          onClose: () => undefined,
          onContinue: () => undefined,
          onCreateSelected: () => undefined,
          onProfileSelectionChange: () => undefined,
          state: null,
          ...noopRunConfigProps,
        }}
        group={{
          isBusy: false,
          onCandidateSelectionChange: () => undefined,
          onClose: () => undefined,
          onContinue: () => undefined,
          onCreateSelected: () => undefined,
          onProfileSelectionChange: () => undefined,
          state: null,
          ...noopRunConfigProps,
        }}
        location={{
          isBusy: false,
          onCandidateSelectionChange,
          onClose,
          onContinue,
          onCreateSelected,
          onProfileSelectionChange,
          state: {
            candidates: [
              {
                evidence: 'Черновик описывает дом.',
                id: 'candidate-house',
                label: 'Дом',
                name: 'Дом',
              },
            ],
            selectedIds: ['candidate-house'],
            stage: 'selecting',
          },
          ...noopRunConfigProps,
        }}
        relation={{
          isBusy: false,
          onCandidateSelectionChange: () => undefined,
          onClose: () => undefined,
          onContinue: () => undefined,
          onCreateSelected: () => undefined,
          onProfileSelectionChange: () => undefined,
          state: null,
          ...noopRunConfigProps,
        }}
        storyline={{
          isBusy: false,
          onCandidateSelectionChange: () => undefined,
          onClose: () => undefined,
          onContinue: () => undefined,
          onCreateSelected: () => undefined,
          onProfileSelectionChange: () => undefined,
          state: null,
          ...noopRunConfigProps,
        }}
      />,
    );

    expect(
      screen.getByRole('dialog', { name: 'Создание локаций из черновика' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Создание персонажей из черновика' })).toBeNull();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Добавить Дом' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить с выбранными' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Закрыть' })[0]);

    expect(onCandidateSelectionChange).toHaveBeenCalledWith('candidate-house', false);
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onCreateSelected).not.toHaveBeenCalled();
    expect(onProfileSelectionChange).not.toHaveBeenCalled();
  });
});
