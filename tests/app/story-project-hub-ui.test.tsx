import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  CharacterExtractionDialog,
  StoryReadinessAuditDialog,
  StoryRelationsToolsSidebar,
  createRelationDeleteTarget,
  type CharacterExtractionPipelineState,
} from '@features/story/story-project-hub-ui';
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
        name: 'Удалить связь место каникул: Ника (CH_NIKA_1) -> Дом (LOC_HOUSE_1)',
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
      />,
    );

    const checkbox = screen.getByRole('checkbox', { name: 'Добавить Ника' });

    expect(checkbox).toBeChecked();

    fireEvent.click(checkbox);

    expect(onCandidateSelectionChange).toHaveBeenCalledWith('candidate-nika', false);
  });
});
