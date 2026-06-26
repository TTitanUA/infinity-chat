import type { JSX } from 'react';
import {
  DeleteHubRelationDialog,
  StoryLayerToolsSidebar,
  StoryNodeInspector,
  StoryProjectHubExtractionDialogs,
  StoryReadinessAuditDialog,
  StoryRelationsToolsSidebar,
  type ReadinessAuditState,
  type RelationDeleteTarget,
  type StoryHubLayer,
  type StoryLayerActionStatus,
  type StoryLayerSidebarMode,
} from './story-project-hub-ui';
import type { StoryProjectHubExtractionDialogBindings } from './story-project-hub-extraction-dialog-bindings';
import type {
  StoryCodexEntity,
  StoryCodexRelation,
  StoryHubMemoryItem,
  StoryMapNode,
} from './story-project-hub-map-model';
import {
  getStoryLayerCreateEntityLabel,
  getStoryLayerProfileFieldsLabel,
} from './story-project-hub-map-model';
import type { StoryHubRelationDeleteStatus } from './story-project-hub-relation-delete-actions';
import type { RelationToolId } from './story-project-hub-relation-tools';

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
  memoryActionPending,
  selectedMemoryItem,
  onCanonOpen,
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
  onExtractCharacterBeliefs,
  onDraftOpen,
  onGroupOpen,
  onLayerSidebarModeChange,
  onLocationOpen,
  onMemoryDelete,
  onMemoryUpdate,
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
  readonly memoryActionPending: boolean;
  readonly selectedMemoryItem: StoryHubMemoryItem | null;
  readonly onCanonOpen: (canonId: string) => void;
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
  readonly onExtractCharacterBeliefs: () => void;
  readonly onDraftOpen: () => void;
  readonly onGroupOpen: (groupId: string) => void;
  readonly onLayerSidebarModeChange: (mode: StoryLayerSidebarMode) => void;
  readonly onLocationOpen: (locationId: string) => void;
  readonly onMemoryDelete: (memoryItemId: string) => void;
  readonly onMemoryUpdate: (
    memoryItemId: string,
    patch: { readonly content?: string; readonly pinned?: boolean },
  ) => void;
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
          key={selectedNode.id}
          memoryActionPending={memoryActionPending}
          memoryItem={selectedMemoryItem}
          node={selectedNode}
          onCanonOpen={onCanonOpen}
          onCharacterOpen={onCharacterOpen}
          onClose={onSelectedNodeClose}
          onDraftOpen={onDraftOpen}
          onGroupOpen={onGroupOpen}
          onLocationOpen={onLocationOpen}
          onMemoryDelete={onMemoryDelete}
          onMemoryUpdate={onMemoryUpdate}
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
          onExtractCharacterBeliefs={onExtractCharacterBeliefs}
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
