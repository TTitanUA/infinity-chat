import type { JSX } from 'react';
import {
  DeleteHubRelationDialog,
  StoryLayerToolsSidebar,
  StoryNodeInspector,
  StoryProjectHubExtractionDialogs,
  StoryReadinessAuditDialog,
  StoryRelationsToolsSidebar,
  type CharacterExtractionPipelineState,
  type ReadinessAuditState,
  type RelationDeleteTarget,
  type RelationExtractionPipelineState,
  type StoryHubLayer,
  type StoryLayerActionStatus,
  type StoryLayerSidebarMode,
} from './story-project-hub-ui';
import type {
  StoryCodexEntity,
  StoryCodexRelation,
  StoryMapNode,
} from './story-project-hub-map-model';
import {
  getStoryLayerCreateEntityLabel,
  getStoryLayerProfileFieldsLabel,
} from './story-project-hub-map-model';
import type { StoryHubRelationDeleteStatus } from './story-project-hub-relation-delete-actions';
import type { RelationToolId } from './story-project-hub-relation-tools';

type ExtractionDialogBinding<TState> = {
  readonly isBusy: boolean;
  readonly onCandidateSelectionChange: (candidateId: string, selected: boolean) => void;
  readonly onClose: () => void;
  readonly onContinue: () => void;
  readonly onCreateSelected: () => void;
  readonly onProfileSelectionChange: (candidateId: string, selected: boolean) => void;
  readonly state: TState | null;
};

type StoryProjectHubExtractionDialogBindings = {
  readonly canon: ExtractionDialogBinding<CharacterExtractionPipelineState>;
  readonly character: ExtractionDialogBinding<CharacterExtractionPipelineState>;
  readonly group: ExtractionDialogBinding<CharacterExtractionPipelineState>;
  readonly location: ExtractionDialogBinding<CharacterExtractionPipelineState>;
  readonly relation: ExtractionDialogBinding<RelationExtractionPipelineState>;
  readonly storyline: ExtractionDialogBinding<CharacterExtractionPipelineState>;
};

export function StoryProjectHubOverlays({
  activeLayer,
  activeRelations,
  canCreateEntity,
  canOpenProfileFields,
  entities,
  extractionDialogs,
  isCreatingEntity,
  isExtractingCanon,
  isExtractingCharacters,
  isExtractingGroups,
  isExtractingLocations,
  isExtractingRelations,
  isExtractingStorylines,
  isRunningReadinessAudit,
  layerActionStatus,
  layerSidebarMode,
  onCharacterOpen,
  onCloseLayerSidebar,
  onCloseRelationsSidebar,
  onCreateCanonFromDraft,
  onCreateCharactersFromDraft,
  onCreateEntity,
  onCreateGroupsFromDraft,
  onCreateLocationsFromDraft,
  onCreateRelationsFromDraft,
  onCreateStorylinesFromDraft,
  onDraftOpen,
  onGroupOpen,
  onLayerSidebarModeChange,
  onLocationOpen,
  onProfileFieldsOpen,
  onReadinessAuditClose,
  onRelationDeleteCancel,
  onRelationDeleteConfirm,
  onRelationDeleteRequest,
  onRelationOpen,
  onRunReadinessAudit,
  onSceneOpen,
  onSelectedNodeClose,
  onStorylineOpen,
  readinessAuditState,
  relationActionStatus,
  relationDeleteErrorMessage,
  relationDeleteStatus,
  relationDeleteTarget,
  relationsSidebarOpen,
  selectedNode,
}: {
  readonly activeLayer: StoryHubLayer;
  readonly activeRelations: readonly StoryCodexRelation[];
  readonly canCreateEntity: boolean;
  readonly canOpenProfileFields: boolean;
  readonly entities: readonly StoryCodexEntity[];
  readonly extractionDialogs: StoryProjectHubExtractionDialogBindings;
  readonly isCreatingEntity: boolean;
  readonly isExtractingCanon: boolean;
  readonly isExtractingCharacters: boolean;
  readonly isExtractingGroups: boolean;
  readonly isExtractingLocations: boolean;
  readonly isExtractingRelations: boolean;
  readonly isExtractingStorylines: boolean;
  readonly isRunningReadinessAudit: boolean;
  readonly layerActionStatus: StoryLayerActionStatus | null;
  readonly layerSidebarMode: StoryLayerSidebarMode | null;
  readonly onCharacterOpen: (characterId: string) => void;
  readonly onCloseLayerSidebar: () => void;
  readonly onCloseRelationsSidebar: () => void;
  readonly onCreateCanonFromDraft: () => void;
  readonly onCreateCharactersFromDraft: () => void;
  readonly onCreateEntity: () => void;
  readonly onCreateGroupsFromDraft: () => void;
  readonly onCreateLocationsFromDraft: () => void;
  readonly onCreateRelationsFromDraft: (toolId: RelationToolId) => void;
  readonly onCreateStorylinesFromDraft: () => void;
  readonly onDraftOpen: () => void;
  readonly onGroupOpen: (groupId: string) => void;
  readonly onLayerSidebarModeChange: (mode: StoryLayerSidebarMode) => void;
  readonly onLocationOpen: (locationId: string) => void;
  readonly onProfileFieldsOpen: () => void;
  readonly onReadinessAuditClose: () => void;
  readonly onRelationDeleteCancel: () => void;
  readonly onRelationDeleteConfirm: () => void;
  readonly onRelationDeleteRequest: (relationId: string) => void;
  readonly onRelationOpen: (relationId: string) => void;
  readonly onRunReadinessAudit: () => void;
  readonly onSceneOpen: (sceneId: string) => void;
  readonly onSelectedNodeClose: () => void;
  readonly onStorylineOpen: (storylineId: string) => void;
  readonly readinessAuditState: ReadinessAuditState | null;
  readonly relationActionStatus: StoryLayerActionStatus | null;
  readonly relationDeleteErrorMessage: string;
  readonly relationDeleteStatus: StoryHubRelationDeleteStatus;
  readonly relationDeleteTarget: RelationDeleteTarget | null;
  readonly relationsSidebarOpen: boolean;
  readonly selectedNode: StoryMapNode | null;
}): JSX.Element {
  return (
    <>
      {selectedNode ? (
        <StoryNodeInspector
          node={selectedNode}
          onCharacterOpen={onCharacterOpen}
          onClose={onSelectedNodeClose}
          onDraftOpen={onDraftOpen}
          onGroupOpen={onGroupOpen}
          onLocationOpen={onLocationOpen}
          onSceneOpen={onSceneOpen}
          onStorylineOpen={onStorylineOpen}
        />
      ) : null}
      {layerSidebarMode ? (
        <StoryLayerToolsSidebar
          actionStatus={layerActionStatus}
          canCreateEntity={canCreateEntity}
          canExtractCanon={activeLayer.id === 'canon'}
          canExtractCharacters={activeLayer.id === 'characters'}
          canExtractGroups={activeLayer.id === 'groups'}
          canExtractLocations={activeLayer.id === 'locations'}
          canExtractStorylines={activeLayer.id === 'storylines'}
          canOpenProfileFields={canOpenProfileFields}
          createEntityLabel={getStoryLayerCreateEntityLabel(activeLayer.id)}
          isCreatingEntity={isCreatingEntity}
          isExtractingCanon={isExtractingCanon}
          isExtractingCharacters={isExtractingCharacters}
          isExtractingGroups={isExtractingGroups}
          isExtractingLocations={isExtractingLocations}
          isExtractingStorylines={isExtractingStorylines}
          isRunningReadinessAudit={isRunningReadinessAudit}
          layer={activeLayer}
          mode={layerSidebarMode}
          onCreateCanonFromDraft={onCreateCanonFromDraft}
          onCreateCharactersFromDraft={onCreateCharactersFromDraft}
          onCreateEntity={onCreateEntity}
          onCreateGroupsFromDraft={onCreateGroupsFromDraft}
          onCreateLocationsFromDraft={onCreateLocationsFromDraft}
          onCreateStorylinesFromDraft={onCreateStorylinesFromDraft}
          onClose={onCloseLayerSidebar}
          onModeChange={onLayerSidebarModeChange}
          onProfileFieldsOpen={onProfileFieldsOpen}
          onRunReadinessAudit={onRunReadinessAudit}
          profileFieldsLabel={getStoryLayerProfileFieldsLabel(activeLayer.id)}
        />
      ) : null}
      {relationsSidebarOpen ? (
        <StoryRelationsToolsSidebar
          actionStatus={relationActionStatus}
          entities={entities}
          isExtractingRelations={isExtractingRelations}
          onClose={onCloseRelationsSidebar}
          onCreateRelationsFromDraft={onCreateRelationsFromDraft}
          onRelationDeleteRequest={onRelationDeleteRequest}
          onRelationOpen={onRelationOpen}
          relations={activeRelations}
        />
      ) : null}
      {relationDeleteTarget ? (
        <DeleteHubRelationDialog
          errorMessage={relationDeleteErrorMessage}
          isDeleting={relationDeleteStatus === 'deleting'}
          onCancel={onRelationDeleteCancel}
          onConfirm={onRelationDeleteConfirm}
          relationDetails={relationDeleteTarget.details}
          relationTitle={relationDeleteTarget.title}
        />
      ) : null}
      <StoryProjectHubExtractionDialogs {...extractionDialogs} />
      {readinessAuditState ? (
        <StoryReadinessAuditDialog onClose={onReadinessAuditClose} state={readinessAuditState} />
      ) : null}
    </>
  );
}
