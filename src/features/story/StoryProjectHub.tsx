import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { applyNodeChanges, type NodeChange, type ReactFlowInstance } from '@xyflow/react';
import {
  projectStoryCharacterPath,
  projectStoryDraftPath,
  projectStoryGroupPath,
  projectStoryLocationPath,
  projectStoryParametersPath,
  projectStoryProfileFieldsPath,
  projectStoryRelationPath,
  projectStoryScenePath,
  projectStoryStorylinePath,
} from '@app/routing/routePaths';
import type { IpcResponse } from '@shared/ipc';
import {
  startStoryHubExtractionCandidateExpansion,
  startStoryHubExtractionProfilePersistence,
} from './story-project-hub-extraction-actions';
import { createStoryProjectHubExtractionDialogBindings } from './story-project-hub-extraction-dialog-bindings';
import { createStoryHubAssistantActions } from './story-project-hub-assistant-actions';
import { storyHubLayers } from './story-project-hub-content';
import { StoryProjectHubCanvas } from './story-project-hub-canvas';
import { StoryProjectHubOverlays } from './story-project-hub-overlays';
import { StoryTemplateSelectionScreen } from './story-project-hub-template-screen';
import {
  countStoryNodesByLayer,
  createFlowEdgeLabels,
  createInitialStoryFlowNodes,
  createStoryCanvasLayoutFromFlowNodes,
  createStoryLayerFocusViewport,
  createStoryMapEdges,
  createStoryMapNodes,
  createStoryMapSignature,
  enforceStoryFlowGroupMinSizes,
  getStoryLayerProfileKindId,
  isStoryFlowGroupNode,
  shouldPersistStoryFlowNodeChanges,
  updateStoryFlowNodeData,
  type StoryFlowEdge,
  type StoryFlowGroupNode,
  type StoryFlowLayoutState,
  type StoryFlowNode,
  type StoryHubLayerId,
} from './story-project-hub-map-model';
import type { StoryMapLoadState } from './story-project-hub-map-state';
import { getStoryHubFlowEdgeClassName } from './story-project-hub-flow-renderers';
import { runStoryHubManualCreateFlow } from './story-project-hub-manual-create-actions';
import { getStoryHubLayerExtractionConfig } from './story-project-hub-layer-extraction-config';
import {
  createStoryHubLayerExtractionHandlers,
  type StoryHubLayerExtractionHandlers,
  type StoryHubLayerExtractionHandlersInput,
} from './story-project-hub-layer-extraction-handlers';
import { runStoryHubRelationCandidateExtractionFlow } from './story-project-hub-relation-candidate-extraction-actions';
import { runStoryHubRelationProfileExpansionFlow } from './story-project-hub-relation-profile-expansion-actions';
import { runStoryHubRelationProfilePersistenceFlow } from './story-project-hub-relation-profile-persistence-actions';
import { runStoryHubReadinessAuditFlow } from './story-project-hub-readiness-audit-actions';
import {
  cancelStoryHubRelationDelete,
  confirmStoryHubRelationDelete,
  requestStoryHubRelationDelete,
  type StoryHubRelationDeleteStatus,
} from './story-project-hub-relation-delete-actions';
import type { RelationToolId } from './story-project-hub-relation-tools';
import {
  createRelationDeleteTarget,
  type CharacterExtractionPipelineState,
  type ReadinessAuditState,
  type RelationExtractionPipelineState,
  type StoryLayerActionStatus,
  type StoryLayerSidebarMode,
} from './story-project-hub-ui';
import styles from './StoryProjectHub.module.css';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type StorySetup = NonNullable<StoryProject['storySetup']>;
type StoryLayerAssistantSession = IpcResponse<'sessions:list'>[number];

type StoryProjectHubProps = {
  readonly onProjectChanged: () => Promise<void> | void;
  readonly onProjectSettingsOpen: () => void;
  readonly project: StoryProject;
};

const emptyStorySetup: StorySetup = {
  draftMarkdown: '',
  setupPhase: 'template-pending',
  templateId: null,
};

type LocationExtractionPipelineState = CharacterExtractionPipelineState;
type GroupExtractionPipelineState = CharacterExtractionPipelineState;
type CanonExtractionPipelineState = CharacterExtractionPipelineState;
type StorylineExtractionPipelineState = CharacterExtractionPipelineState;

const characterExtractionConfig = getStoryHubLayerExtractionConfig('characters');
const locationExtractionConfig = getStoryHubLayerExtractionConfig('locations');
const groupExtractionConfig = getStoryHubLayerExtractionConfig('groups');
const canonExtractionConfig = getStoryHubLayerExtractionConfig('canon');
const storylineExtractionConfig = getStoryHubLayerExtractionConfig('storylines');

export function StoryProjectHub({
  onProjectChanged,
  onProjectSettingsOpen,
  project,
}: StoryProjectHubProps): JSX.Element {
  const navigate = useNavigate();
  const [activeLayerId, setActiveLayerId] = useState<StoryHubLayerId>('characters');
  const [isSelectingTemplate, setIsSelectingTemplate] = useState(false);
  const [layerSidebarMode, setLayerSidebarMode] = useState<StoryLayerSidebarMode | null>(null);
  const [mapLoadState, setMapLoadState] = useState<StoryMapLoadState>({
    entities: [],
    relations: [],
    sessions: [],
    status: 'loading',
  });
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
  const storySetup = project.storySetup ?? emptyStorySetup;
  const {
    createCreativeRuntimeSettings,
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
  const templatePending = storySetup.templateId === null;
  const storyMapNodes = useMemo(
    () =>
      createStoryMapNodes({
        entities: mapLoadState.entities,
        sessions: mapLoadState.sessions,
        storySetup,
      }),
    [mapLoadState.entities, mapLoadState.sessions, storySetup],
  );
  const storyMapEdges = useMemo(
    () => createStoryMapEdges({ nodes: storyMapNodes, relations: mapLoadState.relations }),
    [mapLoadState.relations, storyMapNodes],
  );
  const activeLayer =
    storyHubLayers.find((layer) => layer.id === activeLayerId) ?? storyHubLayers[0]!;
  const layerStats = useMemo(
    () =>
      storyHubLayers.map((layer) => ({
        count: countStoryNodesByLayer(layer.id, storyMapNodes),
        layer,
      })),
    [storyMapNodes],
  );
  const activeRelations = useMemo(
    () => mapLoadState.relations.filter((relation) => relation.status === 'active'),
    [mapLoadState.relations],
  );
  const relationDeleteTarget = useMemo(
    () =>
      relationDeleteTargetId === null
        ? null
        : createRelationDeleteTarget({
            entities: mapLoadState.entities,
            relation:
              activeRelations.find((relation) => relation.id === relationDeleteTargetId) ?? null,
          }),
    [activeRelations, mapLoadState.entities, relationDeleteTargetId],
  );
  const selectedNode = storyMapNodes.find((node) => node.id === selectedNodeId) ?? null;
  const storyMapSignature = useMemo(() => createStoryMapSignature(storyMapNodes), [storyMapNodes]);
  const storyCanvasLayout = storySetup.canvasLayout;
  const initialLayoutNodes = useMemo(
    () => createInitialStoryFlowNodes(storyMapNodes, storyCanvasLayout),
    [storyMapNodes, storyCanvasLayout],
  );
  const [layoutState, setLayoutState] = useState<StoryFlowLayoutState>(() => ({
    nodes: initialLayoutNodes,
    signature: storyMapSignature,
  }));
  const layoutNodes =
    layoutState.signature === storyMapSignature ? layoutState.nodes : initialLayoutNodes;
  const focusStoryLayerGroup = useCallback(
    (layerId: StoryHubLayerId): void => {
      const groupNode = layoutNodes.find(
        (node): node is StoryFlowGroupNode =>
          isStoryFlowGroupNode(node) && node.data.layerId === layerId,
      );

      if (!groupNode || !flowInstanceRef.current) {
        return;
      }

      const viewportSize = {
        height: mapStageRef.current?.clientHeight ?? 820,
        width: mapStageRef.current?.clientWidth ?? 1280,
      };

      void flowInstanceRef.current.setViewport({
        ...createStoryLayerFocusViewport({
          groupNode,
          viewportSize,
        }),
      });
    },
    [layoutNodes],
  );
  useEffect(() => {
    if (templatePending) {
      return;
    }

    let cancelled = false;

    async function loadStoryMap(): Promise<void> {
      setMapLoadState({ entities: [], relations: [], sessions: [], status: 'loading' });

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
          setMapLoadState({ entities: [], relations: [], sessions: [], status: 'error' });
        }
      }
    }

    void loadStoryMap();

    return () => {
      cancelled = true;
    };
  }, [project.id, templatePending]);
  const handleNodeSelect = useCallback(
    (nodeId: string): void => {
      const node = storyMapNodes.find((item) => item.id === nodeId);

      if (!node) {
        return;
      }

      setLayerSidebarMode(null);

      if (node.layerId !== activeLayerId) {
        setActiveLayerId(node.layerId);
        setSelectedNodeId(null);
        return;
      }

      setSelectedNodeId(nodeId);
    },
    [activeLayerId, storyMapNodes],
  );
  const handleLayerSelect = useCallback(
    (layerId: StoryHubLayerId): void => {
      setActiveLayerId(layerId);
      focusStoryLayerGroup(layerId);
      setSelectedNodeId(null);
      setLayerSidebarMode(null);
      setLayerActionStatus(null);
    },
    [focusStoryLayerGroup],
  );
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
  const handleNodesChange = useCallback(
    (changes: NodeChange<StoryFlowNode>[]): void => {
      let nextLayoutNodes: StoryFlowNode[] | null = null;

      setLayoutState((current) => {
        const currentNodes =
          current.signature === storyMapSignature
            ? current.nodes
            : createInitialStoryFlowNodes(storyMapNodes, storyCanvasLayout);
        const nodes = enforceStoryFlowGroupMinSizes(applyNodeChanges(changes, currentNodes));

        if (shouldPersistStoryFlowNodeChanges(changes)) {
          nextLayoutNodes = nodes;
        }

        return {
          nodes,
          signature: storyMapSignature,
        };
      });

      if (nextLayoutNodes !== null) {
        scheduleStoryCanvasLayoutSave(nextLayoutNodes);
      }
    },
    [scheduleStoryCanvasLayoutSave, storyCanvasLayout, storyMapNodes, storyMapSignature],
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

  async function handleSelectTemplate(): Promise<void> {
    if (isSelectingTemplate) {
      return;
    }

    setIsSelectingTemplate(true);
    setSelectionError(null);

    try {
      await window.infinity.projects.selectStoryTemplate({
        projectId: project.id,
        templateId: 'slice-of-life',
      });
      await onProjectChanged();
    } catch {
      setSelectionError('Не удалось выбрать шаблон истории.');
    } finally {
      setIsSelectingTemplate(false);
    }
  }

  function handleDraftOpen(): void {
    void navigate({ to: projectStoryDraftPath(project.id) });
  }

  function handleParametersOpen(): void {
    void navigate({ to: projectStoryParametersPath(project.id) });
  }

  function handleCharacterOpen(characterId: string): void {
    void navigate({ to: projectStoryCharacterPath(project.id, characterId) });
  }

  function handleLocationOpen(locationId: string): void {
    void navigate({ to: projectStoryLocationPath(project.id, locationId) });
  }

  function handleGroupOpen(groupId: string): void {
    void navigate({ to: projectStoryGroupPath(project.id, groupId) });
  }

  function handleRelationOpen(relationId: string): void {
    void navigate({ to: projectStoryRelationPath(project.id, relationId) });
  }

  function handleStorylineOpen(storylineId: string): void {
    void navigate({ to: projectStoryStorylinePath(project.id, storylineId) });
  }

  function handleSceneOpen(sceneId: string): void {
    void navigate({ to: projectStoryScenePath(project.id, sceneId) });
  }

  function handleRelationDeleteRequest(relationId: string): void {
    requestStoryHubRelationDelete({
      relationId,
      setRelationDeleteErrorMessage,
      setRelationDeleteStatus,
      setRelationDeleteTargetId,
    });
  }

  function handleRelationDeleteCancel(): void {
    cancelStoryHubRelationDelete({
      relationDeleteStatus,
      setRelationDeleteErrorMessage,
      setRelationDeleteStatus,
      setRelationDeleteTargetId,
    });
  }

  async function handleRelationDeleteConfirm(): Promise<void> {
    await confirmStoryHubRelationDelete({
      archiveRelation: (input) => window.infinity.storyCodex.archiveRelation(input),
      projectId: project.id,
      relationDeleteStatus,
      relationDeleteTarget,
      setActionStatus: setRelationActionStatus,
      setMapLoadState,
      setRelationDeleteErrorMessage,
      setRelationDeleteStatus,
      setRelationDeleteTargetId,
    });
  }

  function handleProfileFieldsOpen(layerId: StoryHubLayerId): void {
    const kindId = getStoryLayerProfileKindId(layerId);

    if (!kindId) {
      setLayerActionStatus({
        message: 'Для этого слоя пока нет единой схемы полей.',
        tone: 'warning',
      });
      return;
    }

    void navigate({ to: projectStoryProfileFieldsPath(project.id, kindId) });
  }

  async function handleCreateEntity(layerId: StoryHubLayerId): Promise<void> {
    await runStoryHubManualCreateFlow({
      createEntity: (input) => window.infinity.storyCodex.createEntity(input),
      createScene: (input) => window.infinity.storyScenes.create(input),
      entities: mapLoadState.entities,
      isCreatingEntity,
      layerId,
      openCreatedScene: (sceneId) => {
        void navigate({ to: projectStoryScenePath(project.id, sceneId) });
      },
      projectId: project.id,
      sessions: mapLoadState.sessions,
      setActionStatus: setLayerActionStatus,
      setIsCreatingEntity,
      setMapLoadState,
      setSelectedNodeId,
    });
  }

  const {
    continueExtraction: handleContinueCharacterExtraction,
    createFromDraft: handleCreateCharactersFromDraft,
    createSelectedProfiles: handleCreateSelectedCharacterProfiles,
  } = createLayerExtractionHandlers({
    config: characterExtractionConfig,
    entities: mapLoadState.entities,
    isBusy: isExtractingCharacters,
    messages: {
      actionFailure: 'Не удалось создать персонажей из черновика.',
      candidateSelectionEmpty: 'Выберите хотя бы одного кандидата.',
      draftEmpty: 'Сначала заполните черновик истории.',
      pipelineFailure: 'Не удалось найти персонажей в черновике.',
      profileSelectionEmpty: 'Выберите хотя бы одну карточку.',
    },
    pipeline: characterExtractionPipeline,
    setIsBusy: setIsExtractingCharacters,
    setPipeline: setCharacterExtractionPipeline,
  });
  const {
    continueExtraction: handleContinueLocationExtraction,
    createFromDraft: handleCreateLocationsFromDraft,
    createSelectedProfiles: handleCreateSelectedLocationProfiles,
  } = createLayerExtractionHandlers({
    config: locationExtractionConfig,
    entities: mapLoadState.entities,
    isBusy: isExtractingLocations,
    messages: {
      actionFailure: 'Не удалось создать локации из черновика.',
      candidateSelectionEmpty: 'Выберите хотя бы одну локацию.',
      draftEmpty: 'Сначала заполните черновик истории.',
      pipelineFailure: 'Не удалось найти локации в черновике.',
      profileSelectionEmpty: 'Выберите хотя бы одну карточку.',
    },
    pipeline: locationExtractionPipeline,
    setIsBusy: setIsExtractingLocations,
    setPipeline: setLocationExtractionPipeline,
  });
  const {
    continueExtraction: handleContinueGroupExtraction,
    createFromDraft: handleCreateGroupsFromDraft,
    createSelectedProfiles: handleCreateSelectedGroupProfiles,
  } = createLayerExtractionHandlers({
    config: groupExtractionConfig,
    entities: mapLoadState.entities,
    isBusy: isExtractingGroups,
    messages: {
      actionFailure: 'Не удалось создать группы из черновика.',
      candidateSelectionEmpty: 'Выберите хотя бы одну группу.',
      draftEmpty: 'Сначала заполните черновик истории.',
      pipelineFailure: 'Не удалось найти группы в черновике.',
      profileSelectionEmpty: 'Выберите хотя бы одну карточку.',
    },
    pipeline: groupExtractionPipeline,
    setIsBusy: setIsExtractingGroups,
    setPipeline: setGroupExtractionPipeline,
  });
  const {
    continueExtraction: handleContinueCanonExtraction,
    createFromDraft: handleCreateCanonFromDraft,
    createSelectedProfiles: handleCreateSelectedCanonProfiles,
  } = createLayerExtractionHandlers({
    config: canonExtractionConfig,
    entities: () => window.infinity.storyCodex.listEntities({ projectId: project.id }),
    isBusy: isExtractingCanon,
    messages: {
      actionFailure: 'Не удалось создать факты канона из черновика.',
      candidateSelectionEmpty: 'Выберите хотя бы один факт канона.',
      draftEmpty: 'Сначала заполните черновик истории.',
      pipelineFailure: 'Не удалось найти факты канона в черновике.',
      profileSelectionEmpty: 'Выберите хотя бы одну карточку.',
    },
    pipeline: canonExtractionPipeline,
    setIsBusy: setIsExtractingCanon,
    setPipeline: setCanonExtractionPipeline,
  });
  const {
    continueExtraction: handleContinueStorylineExtraction,
    createFromDraft: handleCreateStorylinesFromDraft,
    createSelectedProfiles: handleCreateSelectedStorylineProfiles,
  } = createLayerExtractionHandlers({
    config: storylineExtractionConfig,
    entities: () => window.infinity.storyCodex.listEntities({ projectId: project.id }),
    isBusy: isExtractingStorylines,
    messages: {
      actionFailure: 'Не удалось создать линии истории из черновика.',
      candidateSelectionEmpty: 'Выберите хотя бы одну линию истории.',
      draftEmpty: 'Сначала заполните черновик истории.',
      pipelineFailure: 'Не удалось найти линии истории в черновике.',
      profileSelectionEmpty: 'Выберите хотя бы одну карточку.',
    },
    pipeline: storylineExtractionPipeline,
    setIsBusy: setIsExtractingStorylines,
    setPipeline: setStorylineExtractionPipeline,
  });

  function createLayerExtractionHandlers({
    config,
    entities,
    isBusy,
    messages,
    pipeline,
    setIsBusy,
    setPipeline,
  }: Pick<
    StoryHubLayerExtractionHandlersInput<StoryLayerAssistantSession>,
    'config' | 'entities' | 'isBusy' | 'messages' | 'pipeline' | 'setIsBusy' | 'setPipeline'
  >): StoryHubLayerExtractionHandlers {
    return createStoryHubLayerExtractionHandlers<StoryLayerAssistantSession>({
      config,
      createCreativeRuntimeSettings,
      createEntity: window.infinity.storyCodex.createEntity,
      createLowPrecisionRuntimeSettings,
      draftMarkdown: storySetup.draftMarkdown,
      ensureAssistantSession: ensureStoryLayerAssistantSession,
      entities,
      getAssistantSettings: (input) => window.infinity.projectAiChats.getSettings(input),
      isBusy,
      listProfileFields: (input) => window.infinity.storyCodex.listProfileFields(input),
      listSessions: (input) => window.infinity.sessions.list(input),
      messages,
      pipeline,
      project,
      projectId: project.id,
      sendToolMessage: sendStoryHubToolMessage,
      setActionStatus: setLayerActionStatus,
      setIsBusy,
      setMapLoadState,
      setPipeline,
      updateSessionPrompt: updateStoryLayerAssistantSessionPrompt,
    });
  }

  async function handleRunStoryReadinessAudit(): Promise<void> {
    await runStoryHubReadinessAuditFlow({
      createLowPrecisionRuntimeSettings,
      createSession: (input) => window.infinity.sessions.create(input),
      getAssistantSettings: (input) => window.infinity.projectAiChats.getSettings(input),
      isBusy: isRunningReadinessAudit,
      listEntities: (input) => window.infinity.storyCodex.listEntities(input),
      listSessions: (input) => window.infinity.sessions.list(input),
      project,
      projectId: project.id,
      relations: mapLoadState.relations,
      sendToolMessage: sendStoryHubToolMessage,
      setActionStatus: setLayerActionStatus,
      setIsBusy: setIsRunningReadinessAudit,
      setReadinessAuditState,
      storySetup,
      updateSessionPrompt: updateStoryLayerAssistantSessionPrompt,
    });
  }

  async function handleCreateRelationsFromDraft(toolId: RelationToolId): Promise<void> {
    await runStoryHubRelationCandidateExtractionFlow({
      createLowPrecisionRuntimeSettings,
      draftMarkdown: storySetup.draftMarkdown,
      ensureAssistantSession: ensureStoryLayerAssistantSession,
      entities: mapLoadState.entities,
      getAssistantSettings: (input) => window.infinity.projectAiChats.getSettings(input),
      isBusy: isExtractingRelations,
      listSessions: (input) => window.infinity.sessions.list(input),
      project,
      projectId: project.id,
      relations: mapLoadState.relations,
      sendToolMessage: sendStoryHubToolMessage,
      setActionStatus: setRelationActionStatus,
      setIsBusy: setIsExtractingRelations,
      setPipeline: setRelationExtractionPipeline,
      toolId,
      updateSessionPrompt: updateStoryLayerAssistantSessionPrompt,
    });
  }

  async function handleContinueRelationExtraction(): Promise<void> {
    if (relationExtractionPipeline?.stage !== 'selecting') {
      return;
    }

    const selectedCandidates = startStoryHubExtractionCandidateExpansion(
      relationExtractionPipeline,
      'Выберите хотя бы одну связь.',
      setRelationExtractionPipeline,
      setIsExtractingRelations,
    );

    if (selectedCandidates === null) {
      return;
    }

    await runStoryHubRelationProfileExpansionFlow({
      createCreativeRuntimeSettings,
      createLowPrecisionRuntimeSettings,
      draftMarkdown: storySetup.draftMarkdown,
      ensureAssistantSession: ensureStoryLayerAssistantSession,
      entities: mapLoadState.entities,
      getAssistantSettings: (input) => window.infinity.projectAiChats.getSettings(input),
      listSessions: (input) => window.infinity.sessions.list(input),
      pipelineState: relationExtractionPipeline,
      project,
      projectId: project.id,
      selectedCandidates,
      sendToolMessage: sendStoryHubToolMessage,
      setIsBusy: setIsExtractingRelations,
      setPipeline: setRelationExtractionPipeline,
      updateSessionPrompt: updateStoryLayerAssistantSessionPrompt,
    });
  }

  async function handleCreateSelectedRelationProfiles(): Promise<void> {
    if (relationExtractionPipeline?.stage !== 'review') {
      return;
    }

    const selectedProfiles = startStoryHubExtractionProfilePersistence(
      relationExtractionPipeline,
      'Выберите хотя бы одну связь.',
      setRelationExtractionPipeline,
      setIsExtractingRelations,
    );

    if (selectedProfiles === null) {
      return;
    }

    await runStoryHubRelationProfilePersistenceFlow({
      createRelation: window.infinity.storyCodex.createRelation,
      profiles: selectedProfiles,
      projectId: project.id,
      setActionStatus: setRelationActionStatus,
      setIsBusy: setIsExtractingRelations,
      setMapLoadState,
      setPipeline: setRelationExtractionPipeline,
    });
  }

  function openRelationsSidebar(): void {
    setSelectedNodeId(null);
    setLayerSidebarMode(null);
    setRelationsSidebarOpen(true);
    setRelationActionStatus(null);
  }

  function openLayerSidebar(mode: StoryLayerSidebarMode): void {
    setSelectedNodeId(null);
    setRelationsSidebarOpen(false);
    setLayerSidebarMode(mode);
    setLayerActionStatus(null);
  }

  if (templatePending) {
    return (
      <StoryTemplateSelectionScreen
        isSelectingTemplate={isSelectingTemplate}
        onProjectSettingsOpen={onProjectSettingsOpen}
        onSelectTemplate={() => void handleSelectTemplate()}
        projectTitle={project.title}
        selectionError={selectionError}
      />
    );
  }

  const extractionDialogs = createStoryProjectHubExtractionDialogBindings({
    canon: {
      isBusy: isExtractingCanon,
      onContinue: () => void handleContinueCanonExtraction(),
      onCreateSelected: () => void handleCreateSelectedCanonProfiles(),
      setIsBusy: setIsExtractingCanon,
      setPipeline: setCanonExtractionPipeline,
      state: canonExtractionPipeline,
    },
    character: {
      isBusy: isExtractingCharacters,
      onContinue: () => void handleContinueCharacterExtraction(),
      onCreateSelected: () => void handleCreateSelectedCharacterProfiles(),
      setIsBusy: setIsExtractingCharacters,
      setPipeline: setCharacterExtractionPipeline,
      state: characterExtractionPipeline,
    },
    group: {
      isBusy: isExtractingGroups,
      onContinue: () => void handleContinueGroupExtraction(),
      onCreateSelected: () => void handleCreateSelectedGroupProfiles(),
      setIsBusy: setIsExtractingGroups,
      setPipeline: setGroupExtractionPipeline,
      state: groupExtractionPipeline,
    },
    location: {
      isBusy: isExtractingLocations,
      onContinue: () => void handleContinueLocationExtraction(),
      onCreateSelected: () => void handleCreateSelectedLocationProfiles(),
      setIsBusy: setIsExtractingLocations,
      setPipeline: setLocationExtractionPipeline,
      state: locationExtractionPipeline,
    },
    relation: {
      isBusy: isExtractingRelations,
      onContinue: () => void handleContinueRelationExtraction(),
      onCreateSelected: () => void handleCreateSelectedRelationProfiles(),
      setIsBusy: setIsExtractingRelations,
      setPipeline: setRelationExtractionPipeline,
      state: relationExtractionPipeline,
    },
    storyline: {
      isBusy: isExtractingStorylines,
      onContinue: () => void handleContinueStorylineExtraction(),
      onCreateSelected: () => void handleCreateSelectedStorylineProfiles(),
      setIsBusy: setIsExtractingStorylines,
      setPipeline: setStorylineExtractionPipeline,
      state: storylineExtractionPipeline,
    },
  });

  return (
    <div className={styles.canvasHub}>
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
        onDraftOpen={handleDraftOpen}
        onFlowInit={(instance) => {
          flowInstanceRef.current = instance;
        }}
        onLayerSelect={handleLayerSelect}
        onLayerSidebarOpen={openLayerSidebar}
        onNodeDeselect={() => setSelectedNodeId(null)}
        onNodesChange={handleNodesChange}
        onParametersOpen={handleParametersOpen}
        onProjectSettingsOpen={onProjectSettingsOpen}
        onRelationOpen={handleRelationOpen}
        onRelationsSidebarOpen={openRelationsSidebar}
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
        onCharacterOpen={handleCharacterOpen}
        onCloseLayerSidebar={() => setLayerSidebarMode(null)}
        onCloseRelationsSidebar={() => setRelationsSidebarOpen(false)}
        onCreateCanonFromDraft={() => void handleCreateCanonFromDraft()}
        onCreateCharactersFromDraft={() => void handleCreateCharactersFromDraft()}
        onCreateEntity={() => void handleCreateEntity(activeLayer.id)}
        onCreateGroupsFromDraft={() => void handleCreateGroupsFromDraft()}
        onCreateLocationsFromDraft={() => void handleCreateLocationsFromDraft()}
        onCreateRelationsFromDraft={(toolId) => void handleCreateRelationsFromDraft(toolId)}
        onCreateStorylinesFromDraft={() => void handleCreateStorylinesFromDraft()}
        onDraftOpen={handleDraftOpen}
        onGroupOpen={handleGroupOpen}
        onLayerSidebarModeChange={setLayerSidebarMode}
        onLocationOpen={handleLocationOpen}
        onProfileFieldsOpen={() => handleProfileFieldsOpen(activeLayer.id)}
        onReadinessAuditClose={() => setReadinessAuditState(null)}
        onRelationDeleteCancel={handleRelationDeleteCancel}
        onRelationDeleteConfirm={() => void handleRelationDeleteConfirm()}
        onRelationDeleteRequest={handleRelationDeleteRequest}
        onRelationOpen={handleRelationOpen}
        onRunReadinessAudit={() => void handleRunStoryReadinessAudit()}
        onSceneOpen={handleSceneOpen}
        onSelectedNodeClose={() => setSelectedNodeId(null)}
        onStorylineOpen={handleStorylineOpen}
        readinessAuditState={readinessAuditState}
        relationActionStatus={relationActionStatus}
        relationDeleteErrorMessage={relationDeleteErrorMessage}
        relationDeleteStatus={relationDeleteStatus}
        relationDeleteTarget={relationDeleteTarget}
        relationsSidebarOpen={relationsSidebarOpen}
        selectedNode={selectedNode}
      />
    </div>
  );
}
