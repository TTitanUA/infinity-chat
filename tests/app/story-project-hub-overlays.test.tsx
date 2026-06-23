import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { StoryProjectHubOverlays } from '@features/story/story-project-hub-overlays';
import { storyHubLayers } from '@features/story/story-project-hub-content';
import type {
  StoryCodexEntity,
  StoryCodexRelation,
  StoryMapNode,
} from '@features/story/story-project-hub-map-model';

const characterNode: StoryMapNode = {
  detail: 'Ника скрывает ключ.',
  id: 'character-nika',
  layerId: 'characters',
  openLabel: 'Открыть экран персонажа',
  position: { x: 0, y: 0 },
  summary: 'Ищет тайный ход.',
  title: 'Ника',
  tone: 'character',
  typeLabel: 'персонаж',
};

const characterEntity: StoryCodexEntity = {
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
};

const locationEntity: StoryCodexEntity = {
  ...characterEntity,
  id: 'location-house',
  kindId: 'location',
  label: 'Дом',
  refSlug: 'LOC_HOUSE_1',
};

const relation: StoryCodexRelation = {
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
};

function emptyExtractionDialogs() {
  const noopSelection = () => undefined;
  const noop = () => undefined;

  return {
    canon: {
      isBusy: false,
      onCandidateSelectionChange: noopSelection,
      onClose: noop,
      onContinue: noop,
      onCreateSelected: noop,
      onProfileSelectionChange: noopSelection,
      state: null,
    },
    character: {
      isBusy: false,
      onCandidateSelectionChange: noopSelection,
      onClose: noop,
      onContinue: noop,
      onCreateSelected: noop,
      onProfileSelectionChange: noopSelection,
      state: null,
    },
    group: {
      isBusy: false,
      onCandidateSelectionChange: noopSelection,
      onClose: noop,
      onContinue: noop,
      onCreateSelected: noop,
      onProfileSelectionChange: noopSelection,
      state: null,
    },
    location: {
      isBusy: false,
      onCandidateSelectionChange: noopSelection,
      onClose: noop,
      onContinue: noop,
      onCreateSelected: noop,
      onProfileSelectionChange: noopSelection,
      state: null,
    },
    relation: {
      isBusy: false,
      onCandidateSelectionChange: noopSelection,
      onClose: noop,
      onContinue: noop,
      onCreateSelected: noop,
      onProfileSelectionChange: noopSelection,
      state: null,
    },
    storyline: {
      isBusy: false,
      onCandidateSelectionChange: noopSelection,
      onClose: noop,
      onContinue: noop,
      onCreateSelected: noop,
      onProfileSelectionChange: noopSelection,
      state: null,
    },
  };
}

describe('StoryProjectHubOverlays', () => {
  it('renders active overlays and forwards overlay actions', () => {
    const onCharacterOpen = vi.fn();
    const onCloseLayerSidebar = vi.fn();
    const onCreateCharactersFromDraft = vi.fn();
    const onRelationDeleteCancel = vi.fn();
    const onRelationDeleteConfirm = vi.fn();
    const onRelationDeleteRequest = vi.fn();
    const onRelationOpen = vi.fn();
    const onSelectedNodeClose = vi.fn();

    render(
      <StoryProjectHubOverlays
        activeLayer={storyHubLayers[0]!}
        activeRelations={[relation]}
        canCreateEntity
        canOpenProfileFields
        entities={[characterEntity, locationEntity]}
        extractionDialogs={emptyExtractionDialogs()}
        isCreatingEntity={false}
        isExtractingCanon={false}
        isExtractingCharacters={false}
        isExtractingGroups={false}
        isExtractingLocations={false}
        isExtractingRelations={false}
        isExtractingStorylines={false}
        isRunningReadinessAudit={false}
        layerActionStatus={null}
        layerSidebarMode="tools"
        onCanonOpen={() => undefined}
        onCharacterOpen={onCharacterOpen}
        onCloseLayerSidebar={onCloseLayerSidebar}
        onCloseRelationsSidebar={() => undefined}
        onCreateCanonFromDraft={() => undefined}
        onCreateCharactersFromDraft={onCreateCharactersFromDraft}
        onCreateEntity={() => undefined}
        onCreateGroupsFromDraft={() => undefined}
        onCreateLocationsFromDraft={() => undefined}
        onCreateRelationsFromDraft={() => undefined}
        onCreateStorylinesFromDraft={() => undefined}
        onDraftOpen={() => undefined}
        onGroupOpen={() => undefined}
        onLayerSidebarModeChange={() => undefined}
        onLocationOpen={() => undefined}
        onProfileFieldsOpen={() => undefined}
        onReadinessAuditClose={() => undefined}
        onRelationDeleteCancel={onRelationDeleteCancel}
        onRelationDeleteConfirm={onRelationDeleteConfirm}
        onRelationDeleteRequest={onRelationDeleteRequest}
        onRelationOpen={onRelationOpen}
        onRunReadinessAudit={() => undefined}
        onSceneOpen={() => undefined}
        onSelectedNodeClose={onSelectedNodeClose}
        onStorylineOpen={() => undefined}
        readinessAuditState={null}
        relationActionStatus={null}
        relationDeleteErrorMessage=""
        relationDeleteStatus="idle"
        relationDeleteTarget={{
          details: 'Ника (CH_NIKA_1) -> Дом (LOC_HOUSE_1)',
          id: 'relation-1',
          title: 'место каникул',
        }}
        relationsSidebarOpen
        selectedNode={characterNode}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Открыть экран персонажа' }));
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть быстрый просмотр' }));
    fireEvent.click(screen.getByRole('button', { name: 'Создать персонажей из черновика' }));
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть инструменты слоя' }));
    fireEvent.click(
      screen.getByRole('button', {
        name: 'место каникул Ника (CH_NIKA_1) -> Дом (LOC_HOUSE_1)',
      }),
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Вывести связь из игры место каникул: Ника (CH_NIKA_1) -> Дом (LOC_HOUSE_1)',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    fireEvent.click(screen.getByRole('button', { name: 'Вывести из игры' }));

    expect(onCharacterOpen).toHaveBeenCalledWith('character-nika');
    expect(onSelectedNodeClose).toHaveBeenCalledTimes(1);
    expect(onCreateCharactersFromDraft).toHaveBeenCalledTimes(1);
    expect(onCloseLayerSidebar).toHaveBeenCalledTimes(1);
    expect(onRelationOpen).toHaveBeenCalledWith('relation-1');
    expect(onRelationDeleteRequest).toHaveBeenCalledWith('relation-1');
    expect(onRelationDeleteCancel).toHaveBeenCalledTimes(1);
    expect(onRelationDeleteConfirm).toHaveBeenCalledTimes(1);
  });
});
