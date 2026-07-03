import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { useNavigate } from '@tanstack/react-router';
import type { NodeChange, ReactFlowInstance } from '@xyflow/react';
import { projectSessionCompletionReviewPath } from '@app/routing/routePaths';
import type { IpcResponse } from '@shared/ipc';
import {
  createStoryProjectHubLayerFocusHandler,
  createStoryProjectHubLayerSelectHandler,
  createStoryProjectHubNodeSelectHandler,
  createStoryProjectHubNodesChangeHandler,
} from './story-project-hub-canvas-interactions';
import {
  applyStoryExtractionRunConfigPatch,
  createDefaultStoryExtractionRunConfig,
  type StoryExtractionRunConfig,
} from './story-extraction-run-config';
import { createStoryProjectHubExtractionDialogBindingsFromHandlerSets } from './story-project-hub-extraction-dialog-bindings';
import { createStoryHubAssistantActions } from './story-project-hub-assistant-actions';
import {
  createStoryProjectHubRouteActions,
  openStoryHubLayerSidebar,
  openStoryHubProfileFields,
  openStoryHubRelationsSidebar,
} from './story-project-hub-navigation-actions';
import { storyHubLayers } from './story-project-hub-content';
import { createStoryProjectHubDerivedState } from './story-project-hub-derived-state';
import { StoryArchivePanel } from './StoryArchivePanel';
import { useCopilotPanelController } from './copilot/copilot-panel-controller';
import { StoryProjectDashboard } from './StoryProjectDashboard';
import { StoryProjectHubCanvas } from './story-project-hub-canvas';
import { StoryProjectHubOverlays } from './story-project-hub-overlays';
import { StoryTemplateSelectionScreen } from './story-project-hub-template-screen';
import {
  resolveStoryWorldCardTarget,
  type StoryDashboardCardId,
  type StoryDashboardChecklistNavigation,
} from './story-project-dashboard-model';
import {
  createFlowEdgeLabels,
  createStoryCanvasLayoutFromFlowNodes,
  getStoryLayerProfileKindId,
  updateStoryFlowNodeData,
  type StoryFlowEdge,
  type StoryFlowLayoutState,
  type StoryFlowNode,
  type StoryHubLayerId,
} from './story-project-hub-map-model';
import { type StoryMapLoadState } from './story-project-hub-map-state';
import { getStoryHubFlowEdgeClassName } from './story-project-hub-flow-renderers';
import { createStoryHubLayerExtractionHandlerSet } from './story-project-hub-layer-extraction-handler-set';
import { createStoryHubRelationExtractionHandlers } from './story-project-hub-relation-extraction-handlers';
import { type StoryHubRelationDeleteStatus } from './story-project-hub-relation-delete-actions';
import { createStoryProjectHubScreenActionHandlers } from './story-project-hub-screen-action-handlers';
import {
  type CharacterExtractionPipelineState,
  type ReadinessAuditState,
  type RelationExtractionPipelineState,
  type StoryLayerActionStatus,
  type StoryLayerSidebarMode,
} from './story-project-hub-ui';
import styles from './StoryProjectHub.module.css';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type StoryLayerAssistantSession = IpcResponse<'sessions:list'>[number];

type StoryProjectHubProps = {
  readonly onProjectChanged: () => Promise<void> | void;
  readonly onProjectSettingsOpen: () => void;
  readonly project: StoryProject;
};

type LocationExtractionPipelineState = CharacterExtractionPipelineState;
type GroupExtractionPipelineState = CharacterExtractionPipelineState;
type CanonExtractionPipelineState = CharacterExtractionPipelineState;
type StorylineExtractionPipelineState = CharacterExtractionPipelineState;

type StoryHubExtractionScope =
  | 'canon'
  | 'characters'
  | 'groups'
  | 'locations'
  | 'relations'
  | 'storylines';

function createDefaultStoryHubRunConfigs(): Record<
  StoryHubExtractionScope,
  StoryExtractionRunConfig
> {
  return {
    canon: createDefaultStoryExtractionRunConfig(),
    characters: createDefaultStoryExtractionRunConfig(),
    groups: createDefaultStoryExtractionRunConfig(),
    locations: createDefaultStoryExtractionRunConfig(),
    relations: createDefaultStoryExtractionRunConfig(),
    storylines: createDefaultStoryExtractionRunConfig(),
  };
}

export function StoryProjectHub({
  onProjectChanged,
  onProjectSettingsOpen,
  project,
}: StoryProjectHubProps): JSX.Element {
  const navigate = useNavigate();
  const [activeLayerId, setActiveLayerId] = useState<StoryHubLayerId>('characters');
  // Ф2: дефолтный вид корня story-проекта — дашборд («Что дальше» + карточки деятельности); канвас
  // становится отдельным видом «Карта» по кнопке. Deep-links на конкретные слои/ноды продолжают
  // работать как раньше — они просто переключают hubView на 'map' перед фокусировкой.
  const [hubView, setHubView] = useState<'dashboard' | 'map'>('dashboard');
  const [isSelectingTemplate, setIsSelectingTemplate] = useState(false);
  const [layerSidebarMode, setLayerSidebarMode] = useState<StoryLayerSidebarMode | null>(null);
  const [mapLoadState, setMapLoadState] = useState<StoryMapLoadState>({
    entities: [],
    relations: [],
    sessions: [],
    status: 'loading',
  });
  const [archiveOpen, setArchiveOpen] = useState(false);
  const openCopilotPanel = useCopilotPanelController((state) => state.open);
  // Бамп для принудительной перезагрузки карты (после возврата сущности/связи из архива).
  const [mapReloadToken, setMapReloadToken] = useState(0);
  const [characterExtractionPipeline, setCharacterExtractionPipeline] =
    useState<CharacterExtractionPipelineState | null>(null);
  const [locationExtractionPipeline, setLocationExtractionPipeline] =
    useState<LocationExtractionPipelineState | null>(null);
  const [groupExtractionPipeline, setGroupExtractionPipeline] =
    useState<GroupExtractionPipelineState | null>(null);
  const [canonExtractionPipeline, setCanonExtractionPipeline] =
    useState<CanonExtractionPipelineState | null>(null);
  const [storylineExtractionPipeline, setStorylineExtractionPipeline] =
    useState<StorylineExtractionPipelineState | null>(null);
  const [relationExtractionPipeline, setRelationExtractionPipeline] =
    useState<RelationExtractionPipelineState | null>(null);
  const [extractionRunConfigs, setExtractionRunConfigs] = useState<
    Record<StoryHubExtractionScope, StoryExtractionRunConfig>
  >(createDefaultStoryHubRunConfigs);
  const [readinessAuditState, setReadinessAuditState] = useState<ReadinessAuditState | null>(null);
  const [isCreatingEntity, setIsCreatingEntity] = useState(false);
  const [isExtractingCharacters, setIsExtractingCharacters] = useState(false);
  const [isExtractingLocations, setIsExtractingLocations] = useState(false);
  const [isExtractingGroups, setIsExtractingGroups] = useState(false);
  const [isExtractingCanon, setIsExtractingCanon] = useState(false);
  const [isExtractingStorylines, setIsExtractingStorylines] = useState(false);
  const [isExtractingRelations, setIsExtractingRelations] = useState(false);
  const [isRunningReadinessAudit, setIsRunningReadinessAudit] = useState(false);
  const [layerActionStatus, setLayerActionStatus] = useState<StoryLayerActionStatus | null>(null);
  const [relationActionStatus, setRelationActionStatus] = useState<StoryLayerActionStatus | null>(
    null,
  );
  const [relationDeleteTargetId, setRelationDeleteTargetId] = useState<string | null>(null);
  const [relationDeleteStatus, setRelationDeleteStatus] =
    useState<StoryHubRelationDeleteStatus>('idle');
  const [relationDeleteErrorMessage, setRelationDeleteErrorMessage] = useState('');
  const [relationsSidebarOpen, setRelationsSidebarOpen] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const flowInstanceRef = useRef<ReactFlowInstance<StoryFlowNode, StoryFlowEdge> | null>(null);
  const layoutSaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mapStageRef = useRef<HTMLDivElement | null>(null);
  const {
    createLowPrecisionRuntimeSettings,
    ensureAssistantSession: ensureStoryLayerAssistantSession,
    sendToolMessage: sendStoryHubToolMessage,
    updateSessionPrompt: updateStoryLayerAssistantSessionPrompt,
  } = useMemo(
    () =>
      createStoryHubAssistantActions<
        StoryLayerAssistantSession,
        IpcResponse<'chatRuntime:sendMessage'>
      >({
        createSession: (input) => window.infinity.sessions.create(input),
        sendMessage: (input) => window.infinity.chatRuntime.sendMessage(input),
        updateSession: (input) => window.infinity.sessions.update(input),
      }),
    [],
  );
  const {
    activeLayer,
    activeRelations,
    initialLayoutNodes,
    layerStats,
    relationDeleteTarget,
    selectedNode,
    storyMapEdges,
    storyMapNodes,
    storyMapSignature,
    storySetup,
    templatePending,
  } = useMemo(
    () =>
      createStoryProjectHubDerivedState({
        activeLayerId,
        fallbackLayer: storyHubLayers[0]!,
        layerDefinitions: storyHubLayers,
        mapLoadState,
        projectStorySetup: project.storySetup,
        relationDeleteTargetId,
        selectedNodeId,
      }),
    [activeLayerId, mapLoadState, project.storySetup, relationDeleteTargetId, selectedNodeId],
  );
  const [layoutState, setLayoutState] = useState<StoryFlowLayoutState>(() => ({
    nodes: initialLayoutNodes,
    signature: storyMapSignature,
  }));
  const layoutNodes =
    layoutState.signature === storyMapSignature ? layoutState.nodes : initialLayoutNodes;
  const handleExtractionRunConfigChange = useCallback(
    (scope: StoryHubExtractionScope, patch: Partial<StoryExtractionRunConfig>): void => {
      setExtractionRunConfigs((current) => ({
        ...current,
        [scope]: applyStoryExtractionRunConfigPatch(current[scope], patch),
      }));
    },
    [],
  );
  const focusStoryLayerGroup = useCallback(
    (layerId: StoryHubLayerId): void => {
      createStoryProjectHubLayerFocusHandler({
        getFlowInstance: () => flowInstanceRef.current,
        getLayoutNodes: () => layoutNodes,
        getViewportSize: () => ({
          height: mapStageRef.current?.clientHeight ?? 820,
          width: mapStageRef.current?.clientWidth ?? 1280,
        }),
      })(layerId);
    },
    [layoutNodes],
  );
  useEffect(() => {
    if (templatePending) {
      return;
    }

    let cancelled = false;

    async function loadStoryMap(): Promise<void> {
      setMapLoadState({
        entities: [],
        relations: [],
        sessions: [],
        status: 'loading',
      });

      try {
        const [entities, relations, sessions] = await Promise.all([
          window.infinity.storyCodex.listEntities({ projectId: project.id }),
          window.infinity.storyCodex.listRelations({ projectId: project.id }),
          window.infinity.sessions.list({ projectId: project.id }),
        ]);

        if (!cancelled) {
          setMapLoadState({ entities, relations, sessions, status: 'loaded' });
        }
      } catch {
        if (!cancelled) {
          setMapLoadState({
            entities: [],
            relations: [],
            sessions: [],
            status: 'error',
          });
        }
      }
    }

    void loadStoryMap();

    return () => {
      cancelled = true;
    };
  }, [project.id, templatePending, mapReloadToken]);
  useEffect(
    () => () => {
      if (layoutSaveTimeoutRef.current !== null) {
        clearTimeout(layoutSaveTimeoutRef.current);
      }
    },
    [],
  );
  const scheduleStoryCanvasLayoutSave = useCallback(
    (nodes: readonly StoryFlowNode[]): void => {
      if (layoutSaveTimeoutRef.current !== null) {
        clearTimeout(layoutSaveTimeoutRef.current);
      }

      const canvasLayout = createStoryCanvasLayoutFromFlowNodes(nodes);

      layoutSaveTimeoutRef.current = setTimeout(() => {
        layoutSaveTimeoutRef.current = null;
        void window.infinity.projects
          .updateStoryCanvasLayout({
            projectId: project.id,
            canvasLayout,
          })
          .catch(() => undefined);
      }, 500);
    },
    [project.id],
  );
  const handleNodeSelect = useCallback(
    (nodeId: string): void => {
      createStoryProjectHubNodeSelectHandler({
        activeLayerId,
        setActiveLayerId,
        setLayerSidebarMode,
        setSelectedNodeId,
        storyMapNodes,
      })(nodeId);
    },
    [activeLayerId, storyMapNodes],
  );
  const handleLayerSelect = useCallback(
    (layerId: StoryHubLayerId): void => {
      createStoryProjectHubLayerSelectHandler({
        focusLayerGroup: focusStoryLayerGroup,
        setActiveLayerId,
        setLayerActionStatus,
        setLayerSidebarMode,
        setSelectedNodeId,
      })(layerId);
    },
    [focusStoryLayerGroup],
  );
  const handleNodesChange = useCallback(
    (changes: NodeChange<StoryFlowNode>[]): void => {
      createStoryProjectHubNodesChangeHandler({
        initialLayoutNodes,
        scheduleLayoutSave: scheduleStoryCanvasLayoutSave,
        setLayoutState,
        storyMapSignature,
      })(changes);
    },
    [initialLayoutNodes, scheduleStoryCanvasLayoutSave, storyMapSignature],
  );
  const flowNodes = useMemo(
    () =>
      updateStoryFlowNodeData({
        activeLayerId,
        handleNodeSelect,
        nodes: layoutNodes,
        selectedNodeId,
      }),
    [activeLayerId, handleNodeSelect, layoutNodes, selectedNodeId],
  );
  const flowEdges = useMemo(
    () =>
      storyMapEdges.map(
        (edge): StoryFlowEdge => ({
          id: edge.id,
          source: edge.from,
          target: edge.to,
          data: { label: edge.label, tone: edge.tone },
          className: getStoryHubFlowEdgeClassName(edge.tone),
          type: 'storyEdge',
        }),
      ),
    [storyMapEdges],
  );
  const flowEdgeLabels = useMemo(
    () => createFlowEdgeLabels({ edges: storyMapEdges, nodes: flowNodes }),
    [flowNodes, storyMapEdges],
  );
  const routeActions = useMemo(
    () =>
      createStoryProjectHubRouteActions({
        navigate,
        projectId: project.id,
      }),
    [navigate, project.id],
  );
  const openMapOnLayer = useCallback(
    (layerId: StoryHubLayerId): void => {
      setHubView('map');
      handleLayerSelect(layerId);
    },
    [handleLayerSelect],
  );
  const handleOpenDashboardCard = useCallback(
    (cardId: StoryDashboardCardId): void => {
      if (cardId === 'concept') {
        routeActions.openDraft();
        return;
      }

      if (cardId === 'world') {
        // Ф3c: «Мир» ведёт в кодекс-вики (дефолтная поверхность мира), не на канвас. Пустой
        // кодекс — единственный случай, когда карта полезнее: там кнопки создания/извлечения.
        const worldTarget = resolveStoryWorldCardTarget(mapLoadState.entities);

        if (worldTarget === null) {
          openMapOnLayer('characters');
          return;
        }

        if (worldTarget.kindId === 'character') {
          routeActions.openCharacter(worldTarget.entityId);
        } else if (worldTarget.kindId === 'faction') {
          routeActions.openGroup(worldTarget.entityId);
        } else {
          routeActions.openLocation(worldTarget.entityId);
        }

        return;
      }

      openMapOnLayer('scenes');
    },
    [mapLoadState.entities, openMapOnLayer, routeActions],
  );
  const handleNavigateChecklistTarget = useCallback(
    (navigationTarget: StoryDashboardChecklistNavigation): void => {
      if (navigationTarget.type === 'completion-review') {
        void navigate({
          to: projectSessionCompletionReviewPath(project.id, navigationTarget.sessionId),
        });
        return;
      }

      if (navigationTarget.type === 'scene') {
        routeActions.openScene(navigationTarget.sceneId);
        return;
      }

      if (navigationTarget.type === 'draft') {
        routeActions.openDraft();
        return;
      }

      if (navigationTarget.type === 'entity-unresolved') {
        // Сущность из чек-листа устарела (архивирована/удалена между загрузкой и кликом) — тихо
        // открываем карту вместо падения на несуществующий маршрут.
        setHubView('map');
        return;
      }

      // «Исправить» из чек-листа ведёт в классическую форму — там редактируются и системные поля
      // лида (возраст/пол), которых нет в инлайн-вики (Ф3c). Дефолтные *Open-экшены теперь ведут
      // на вики — здесь нужен явный побег в классику.
      const openByKind: Record<string, (id: string) => void> = {
        character: routeActions.openCharacterClassic,
        location: routeActions.openLocationClassic,
        faction: routeActions.openGroupClassic,
        rule: routeActions.openCanon,
        quest: routeActions.openStoryline,
      };

      (openByKind[navigationTarget.kindId] ?? (() => setHubView('map')))(navigationTarget.entityId);
    },
    [navigate, project.id, routeActions],
  );
  const screenActionHandlers =
    createStoryProjectHubScreenActionHandlers<StoryLayerAssistantSession>({
      archiveRelation: (input) => window.infinity.storyCodex.archiveRelation(input),
      createEntity: (input) => window.infinity.storyCodex.createEntity(input),
      createLowPrecisionRuntimeSettings,
      createScene: (input) => window.infinity.storyScenes.create(input),
      createSession: (input) => window.infinity.sessions.create(input),
      getAssistantSettings: (input) => window.infinity.projectAiChats.getSettings(input),
      isCreatingEntity,
      isRunningReadinessAudit,
      isSelectingTemplate,
      listEntities: (input) => window.infinity.storyCodex.listEntities(input),
      listSessions: (input) => window.infinity.sessions.list(input),
      mapLoadState,
      onProjectChanged,
      openCreatedScene: routeActions.openScene,
      project,
      relationDeleteStatus,
      relationDeleteTarget,
      selectStoryTemplate: (input) => window.infinity.projects.selectStoryTemplate(input),
      sendToolMessage: sendStoryHubToolMessage,
      setIsCreatingEntity,
      setIsRunningReadinessAudit,
      setIsSelectingTemplate,
      setLayerActionStatus,
      setMapLoadState,
      setReadinessAuditState,
      setRelationActionStatus,
      setRelationDeleteErrorMessage,
      setRelationDeleteStatus,
      setRelationDeleteTargetId,
      setSelectedNodeId,
      setSelectionError,
      storySetup,
      updateSessionPrompt: updateStoryLayerAssistantSessionPrompt,
    });

  const layerExtractionHandlers =
    createStoryHubLayerExtractionHandlerSet<StoryLayerAssistantSession>({
      canon: {
        isBusy: isExtractingCanon,
        pipeline: canonExtractionPipeline,
        runConfig: extractionRunConfigs.canon,
        setIsBusy: setIsExtractingCanon,
        setPipeline: setCanonExtractionPipeline,
      },
      character: {
        isBusy: isExtractingCharacters,
        pipeline: characterExtractionPipeline,
        runConfig: extractionRunConfigs.characters,
        setIsBusy: setIsExtractingCharacters,
        setPipeline: setCharacterExtractionPipeline,
      },
      createEntity: (input) => window.infinity.storyCodex.createEntity(input),
      enableCharacterAgent: async ({ entityId, displayName, goals, boundaries }) => {
        await window.infinity.storyCharacterAgents.update({
          projectId: project.id,
          entityId,
          config: {
            enabled: true,
            displayName,
            initiative: 'med',
            voice: 'natural',
            goals: [...goals],
            boundaries: [...boundaries],
          },
        });
      },
      createLowPrecisionRuntimeSettings,
      draftMarkdown: storySetup.draftMarkdown,
      ensureAssistantSession: ensureStoryLayerAssistantSession,
      entities: mapLoadState.entities,
      getAssistantSettings: (input) => window.infinity.projectAiChats.getSettings(input),
      group: {
        isBusy: isExtractingGroups,
        pipeline: groupExtractionPipeline,
        runConfig: extractionRunConfigs.groups,
        setIsBusy: setIsExtractingGroups,
        setPipeline: setGroupExtractionPipeline,
      },
      listEntities: () => window.infinity.storyCodex.listEntities({ projectId: project.id }),
      listProfileFields: (input) => window.infinity.storyCodex.listProfileFields(input),
      listSessions: (input) => window.infinity.sessions.list(input),
      location: {
        isBusy: isExtractingLocations,
        pipeline: locationExtractionPipeline,
        runConfig: extractionRunConfigs.locations,
        setIsBusy: setIsExtractingLocations,
        setPipeline: setLocationExtractionPipeline,
      },
      project,
      projectId: project.id,
      sendToolMessage: sendStoryHubToolMessage,
      setActionStatus: setLayerActionStatus,
      setMapLoadState,
      storyline: {
        isBusy: isExtractingStorylines,
        pipeline: storylineExtractionPipeline,
        runConfig: extractionRunConfigs.storylines,
        setIsBusy: setIsExtractingStorylines,
        setPipeline: setStorylineExtractionPipeline,
      },
      updateSessionPrompt: updateStoryLayerAssistantSessionPrompt,
    });

  const relationExtractionHandlers =
    createStoryHubRelationExtractionHandlers<StoryLayerAssistantSession>({
      authorPerspective: (input) => window.infinity.storyCodex.authorRelationPerspective(input),
      createLowPrecisionRuntimeSettings,
      createRelation: (input) => window.infinity.storyCodex.createRelation(input),
      draftMarkdown: storySetup.draftMarkdown,
      ensureAssistantSession: ensureStoryLayerAssistantSession,
      entities: mapLoadState.entities,
      getAssistantSettings: (input) => window.infinity.projectAiChats.getSettings(input),
      isBusy: isExtractingRelations,
      listSessions: (input) => window.infinity.sessions.list(input),
      pipeline: relationExtractionPipeline,
      project,
      projectId: project.id,
      relations: mapLoadState.relations,
      runConfig: extractionRunConfigs.relations,
      sendToolMessage: sendStoryHubToolMessage,
      setActionStatus: setRelationActionStatus,
      setIsBusy: setIsExtractingRelations,
      setMapLoadState,
      setPipeline: setRelationExtractionPipeline,
      updateSessionPrompt: updateStoryLayerAssistantSessionPrompt,
    });

  if (templatePending) {
    return (
      <StoryTemplateSelectionScreen
        isSelectingTemplate={isSelectingTemplate}
        onProjectSettingsOpen={onProjectSettingsOpen}
        onSelectTemplate={() => void screenActionHandlers.handleSelectTemplate()}
        projectTitle={project.title}
        selectionError={selectionError}
      />
    );
  }

  const extractionDialogs = createStoryProjectHubExtractionDialogBindingsFromHandlerSets({
    canon: {
      isBusy: isExtractingCanon,
      onRunConfigChange: (patch) => handleExtractionRunConfigChange('canon', patch),
      runConfig: extractionRunConfigs.canon,
      setIsBusy: setIsExtractingCanon,
      setPipeline: setCanonExtractionPipeline,
      state: canonExtractionPipeline,
    },
    character: {
      isBusy: isExtractingCharacters,
      onRunConfigChange: (patch) => handleExtractionRunConfigChange('characters', patch),
      runConfig: extractionRunConfigs.characters,
      setIsBusy: setIsExtractingCharacters,
      setPipeline: setCharacterExtractionPipeline,
      state: characterExtractionPipeline,
    },
    group: {
      isBusy: isExtractingGroups,
      onRunConfigChange: (patch) => handleExtractionRunConfigChange('groups', patch),
      runConfig: extractionRunConfigs.groups,
      setIsBusy: setIsExtractingGroups,
      setPipeline: setGroupExtractionPipeline,
      state: groupExtractionPipeline,
    },
    layerHandlers: layerExtractionHandlers,
    location: {
      isBusy: isExtractingLocations,
      onRunConfigChange: (patch) => handleExtractionRunConfigChange('locations', patch),
      runConfig: extractionRunConfigs.locations,
      setIsBusy: setIsExtractingLocations,
      setPipeline: setLocationExtractionPipeline,
      state: locationExtractionPipeline,
    },
    relation: {
      isBusy: isExtractingRelations,
      onRunConfigChange: (patch) => handleExtractionRunConfigChange('relations', patch),
      runConfig: extractionRunConfigs.relations,
      setIsBusy: setIsExtractingRelations,
      setPipeline: setRelationExtractionPipeline,
      state: relationExtractionPipeline,
    },
    relationHandlers: relationExtractionHandlers,
    storyline: {
      isBusy: isExtractingStorylines,
      onRunConfigChange: (patch) => handleExtractionRunConfigChange('storylines', patch),
      runConfig: extractionRunConfigs.storylines,
      setIsBusy: setIsExtractingStorylines,
      setPipeline: setStorylineExtractionPipeline,
      state: storylineExtractionPipeline,
    },
  });

  return (
    <div className={styles.canvasHub}>
      {hubView === 'dashboard' ? (
        <StoryProjectDashboard
          entities={mapLoadState.entities}
          layerStats={layerStats}
          onNavigateChecklistTarget={handleNavigateChecklistTarget}
          onOpenCard={handleOpenDashboardCard}
          onOpenMap={() => setHubView('map')}
          projectId={project.id}
          projectTitle={project.title}
          sessions={mapLoadState.sessions}
          storySetup={storySetup}
        />
      ) : null}
      {hubView === 'map' ? (
        <>
          <StoryProjectHubCanvas
            activeLayer={activeLayer}
            activeLayerId={activeLayerId}
            activeRelationsCount={activeRelations.length}
            flowEdgeLabels={flowEdgeLabels}
            flowEdges={flowEdges}
            flowNodes={flowNodes}
            isLayerAssistantOpen={layerSidebarMode === 'assistant'}
            isLayerToolsOpen={layerSidebarMode === 'tools'}
            isRelationsSidebarOpen={relationsSidebarOpen}
            layerStats={layerStats}
            mapStageRef={mapStageRef}
            onArchiveOpen={() => setArchiveOpen(true)}
            onDashboardOpen={() => setHubView('dashboard')}
            onDraftOpen={routeActions.openDraft}
            onFlowInit={(instance) => {
              flowInstanceRef.current = instance;
            }}
            onLayerSelect={handleLayerSelect}
            onLayerSidebarOpen={(mode) =>
              openStoryHubLayerSidebar({
                mode,
                setLayerActionStatus,
                setLayerSidebarMode,
                setRelationsSidebarOpen,
                setSelectedNodeId,
              })
            }
            onMemoryOpen={routeActions.openMemory}
            onNodeDeselect={() => setSelectedNodeId(null)}
            onNodesChange={handleNodesChange}
            onParametersOpen={routeActions.openParameters}
            onProjectSettingsOpen={onProjectSettingsOpen}
            onRelationOpen={routeActions.openRelation}
            onRelationsSidebarOpen={() =>
              openStoryHubRelationsSidebar({
                setLayerSidebarMode,
                setRelationActionStatus,
                setRelationsSidebarOpen,
                setSelectedNodeId,
              })
            }
            projectTitle={project.title}
          />
          <StoryProjectHubOverlays
            activeLayer={activeLayer}
            activeRelations={activeRelations}
            canCreateEntity={
              activeLayer.id === 'scenes' || getStoryLayerProfileKindId(activeLayer.id) !== null
            }
            canOpenProfileFields={getStoryLayerProfileKindId(activeLayer.id) !== null}
            entities={mapLoadState.entities}
            extractionDialogs={extractionDialogs}
            isCreatingEntity={isCreatingEntity}
            isExtractingCanon={isExtractingCanon}
            isExtractingCharacters={isExtractingCharacters}
            isExtractingGroups={isExtractingGroups}
            isExtractingLocations={isExtractingLocations}
            isExtractingRelations={isExtractingRelations}
            isExtractingStorylines={isExtractingStorylines}
            isRunningReadinessAudit={isRunningReadinessAudit}
            layerActionStatus={layerActionStatus}
            layerSidebarMode={layerSidebarMode}
            onCanonOpen={routeActions.openCanon}
            onCharacterOpen={routeActions.openCharacter}
            onCloseLayerSidebar={() => setLayerSidebarMode(null)}
            onCloseRelationsSidebar={() => setRelationsSidebarOpen(false)}
            onCreateCanonFromDraft={() => layerExtractionHandlers.canon.openConfig()}
            onCreateCharactersFromDraft={() => layerExtractionHandlers.characters.openConfig()}
            onCreateEntity={() => void screenActionHandlers.handleCreateEntity(activeLayer.id)}
            onCreateGroupsFromDraft={() => layerExtractionHandlers.groups.openConfig()}
            onCreateLocationsFromDraft={() => layerExtractionHandlers.locations.openConfig()}
            onCreateRelationsFromDraft={(toolId) => relationExtractionHandlers.openConfig(toolId)}
            onCreateStorylinesFromDraft={() => layerExtractionHandlers.storylines.openConfig()}
            onExtractCharacterBeliefs={() =>
              openCopilotPanel({ prompt: 'Извлеки убеждения персонажей из черновика.' })
            }
            onGroupOpen={routeActions.openGroup}
            onLayerSidebarModeChange={setLayerSidebarMode}
            onLocationOpen={routeActions.openLocation}
            onProfileFieldsOpen={() =>
              openStoryHubProfileFields({
                layerId: activeLayer.id,
                navigate,
                projectId: project.id,
                setLayerActionStatus,
              })
            }
            onReadinessAuditClose={() => setReadinessAuditState(null)}
            onRelationDeleteCancel={screenActionHandlers.handleRelationDeleteCancel}
            onRelationDeleteConfirm={() => void screenActionHandlers.handleRelationDeleteConfirm()}
            onRelationDeleteRequest={screenActionHandlers.handleRelationDeleteRequest}
            onRelationOpen={routeActions.openRelation}
            onRunReadinessAudit={() => void screenActionHandlers.handleRunStoryReadinessAudit()}
            onSceneOpen={routeActions.openScene}
            onSelectedNodeClose={() => setSelectedNodeId(null)}
            onStorylineOpen={routeActions.openStoryline}
            readinessAuditState={readinessAuditState}
            relationActionStatus={relationActionStatus}
            relationDeleteErrorMessage={relationDeleteErrorMessage}
            relationDeleteStatus={relationDeleteStatus}
            relationDeleteTarget={relationDeleteTarget}
            relationsSidebarOpen={relationsSidebarOpen}
            selectedNode={selectedNode}
          />
        </>
      ) : null}
      {archiveOpen ? (
        <StoryArchivePanel
          onClose={() => setArchiveOpen(false)}
          onRestored={() => setMapReloadToken((token) => token + 1)}
          projectId={project.id}
        />
      ) : null}
    </div>
  );
}
