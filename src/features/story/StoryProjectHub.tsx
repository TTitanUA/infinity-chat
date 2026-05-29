import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type JSX,
} from 'react';
import { useNavigate } from '@tanstack/react-router';
import {
  Background,
  BaseEdge,
  Controls,
  Handle,
  NodeResizer,
  ReactFlow,
  Position,
  ViewportPortal,
  applyNodeChanges,
  getBezierPath,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeChange,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import {
  Bot,
  BookOpen,
  Brain,
  FileText,
  MapPin,
  Network,
  Plus,
  ScrollText,
  Settings,
  SlidersHorizontal,
  User,
  Users,
  WandSparkles,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  projectStoryCharacterPath,
  projectStoryDraftPath,
  projectStoryGroupPath,
  projectStoryLocationPath,
  projectStoryParametersPath,
  projectStoryProfileFieldsPath,
} from '@app/routing/routePaths';
import type { IpcResponse, JsonValue } from '@shared/ipc';
import type { StoryCanvasLayout } from '@shared/story-settings';
import {
  Badge,
  Button,
  IconButton,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  StatusChip,
} from '@shared/ui';
import { buildStoryAssistantRuntimeSettings } from './story-assistant-model-settings';
import styles from './StoryProjectHub.module.css';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type StorySetup = NonNullable<StoryProject['storySetup']>;
type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];
type StoryCodexRelation = IpcResponse<'storyCodex:listRelations'>[number];
type StoryLayerAssistantSession = IpcResponse<'sessions:list'>[number];
type StoryProfileField = IpcResponse<'storyCodex:listProfileFields'>[number];
type StoryMapLoadState = {
  readonly entities: readonly StoryCodexEntity[];
  readonly relations: readonly StoryCodexRelation[];
  readonly status: 'error' | 'loaded' | 'loading';
};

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

const sliceOfLifeTemplate = {
  id: 'slice-of-life',
  name: 'Slice of life',
  summary: 'Повседневная история с мягкой драмой',
  description:
    'Фокус на обычных ситуациях, отношениях, настроении и маленьких решениях, которые постепенно меняют состояние истории.',
  details: [
    'Темп: спокойные сцены с вниманием к деталям.',
    'Механики: состояние, настроение, энергия, стресс, комфорт, связь и ритм рутины.',
    'Подходит для камерных историй, бытовой мистики, романтики, взросления и городских зарисовок.',
  ],
} as const;

type StoryHubLayerId = 'characters' | 'groups' | 'locations' | 'memory' | 'scenes';
type StoryLayerSidebarMode = 'assistant' | 'tools';
type StoryLayerProfileKindId = Extract<
  StoryCodexEntity['kindId'],
  'character' | 'faction' | 'location'
>;
type StoryLayerActionStatus = {
  readonly message: string;
  readonly tone: 'danger' | 'info' | 'success' | 'warning';
};
type CharacterExtractionPipelineState =
  | {
      readonly stage: 'error';
      readonly message: string;
    }
  | {
      readonly stage: 'expanding';
      readonly candidates: readonly CharacterExtractionCandidate[];
      readonly currentLabel: string;
      readonly done: number;
      readonly selectedIds: readonly string[];
      readonly total: number;
    }
  | {
      readonly stage: 'finding';
      readonly message: string;
    }
  | {
      readonly stage: 'review';
      readonly profiles: readonly CharacterExtractionProfile[];
      readonly selectedIds: readonly string[];
    }
  | {
      readonly stage: 'selecting';
      readonly candidates: readonly CharacterExtractionCandidate[];
      readonly selectedIds: readonly string[];
    };
type LocationExtractionPipelineState = CharacterExtractionPipelineState;
type GroupExtractionPipelineState = CharacterExtractionPipelineState;

type StoryHubLayer = {
  readonly buttonLabel: string;
  readonly icon: LucideIcon;
  readonly id: StoryHubLayerId;
  readonly label: string;
  readonly summary: string;
};

type StoryMapNode = {
  readonly detail: string;
  readonly id: string;
  readonly layerId: StoryHubLayerId;
  readonly openLabel: string;
  readonly position: {
    readonly x: number;
    readonly y: number;
  };
  readonly summary: string;
  readonly title: string;
  readonly tone: 'character' | 'draft' | 'group' | 'location' | 'memory' | 'scene';
  readonly typeLabel: string;
};

type StoryMapGroup = {
  readonly id: string;
  readonly layerId: StoryHubLayerId;
  readonly position: {
    readonly x: number;
    readonly y: number;
  };
  readonly size: {
    readonly height: number;
    readonly width: number;
  };
  readonly summary: string;
  readonly title: string;
};

type StoryMapEdge = {
  readonly from: string;
  readonly id: string;
  readonly label: string;
  readonly to: string;
  readonly tone: 'accent' | 'muted' | 'warning';
};

type StoryFlowNodeData = StoryMapNode & {
  readonly isActiveLayer: boolean;
  readonly isSelected: boolean;
  readonly onSelect: (nodeId: string) => void;
};

type StoryFlowGroupData = StoryMapGroup & {
  readonly isActiveLayer: boolean;
  readonly minSize: {
    readonly height: number;
    readonly width: number;
  };
};

type StoryFlowMapNode = Node<StoryFlowNodeData, 'storyNode'>;
type StoryFlowGroupNode = Node<StoryFlowGroupData, 'storyGroup'>;
type StoryFlowNode = StoryFlowGroupNode | StoryFlowMapNode;
type StoryFlowLayoutState = {
  readonly nodes: StoryFlowNode[];
  readonly signature: string;
};
type StoryFlowEdge = Edge<
  { readonly label: StoryMapEdge['label']; readonly tone: StoryMapEdge['tone'] },
  'storyEdge'
>;
type StoryFlowEdgeLabel = {
  readonly id: string;
  readonly label: string;
  readonly tone: StoryMapEdge['tone'];
  readonly x: number;
  readonly y: number;
};

const noopStoryNodeSelect = (): void => {};

const storyFlowCanvasSize = {
  height: 2800,
  width: 3200,
} as const;
const storyFlowNodeSize = {
  height: 82,
  width: 230,
} as const;
const storyFlowNodeTypes = {
  storyGroup: StoryFlowGroupFrame,
  storyNode: StoryFlowNodeCard,
} as const;
const storyFlowEdgeTypes = {
  storyEdge: StoryFlowEdgeLine,
} as const;
const STORY_LAYER_CHARACTERS_CHAT_KEY = 'story-layer-characters';
const STORY_LAYER_CHARACTERS_SESSION_KIND = 'story-layer-characters';
const STORY_LAYER_CHARACTERS_SESSION_TITLE = 'AI слой: персонажи';
const STORY_CHARACTER_CANDIDATES_TOOL_NAME = 'characters.find_candidates';
const STORY_CHARACTER_VALIDATE_CANDIDATES_TOOL_NAME = 'characters.validate_candidates';
const STORY_CHARACTER_NORMALIZE_TOOL_NAME = 'characters.normalize_profile';
const STORY_LAYER_LOCATIONS_CHAT_KEY = 'story-layer-locations';
const STORY_LAYER_LOCATIONS_SESSION_KIND = 'story-layer-locations';
const STORY_LAYER_LOCATIONS_SESSION_TITLE = 'AI слой: локации';
const STORY_LOCATION_CANDIDATES_TOOL_NAME = 'locations.find_candidates';
const STORY_LOCATION_VALIDATE_CANDIDATES_TOOL_NAME = 'locations.validate_candidates';
const STORY_LOCATION_NORMALIZE_TOOL_NAME = 'locations.normalize_profile';
const STORY_LAYER_GROUPS_CHAT_KEY = 'story-layer-groups';
const STORY_LAYER_GROUPS_SESSION_KIND = 'story-layer-groups';
const STORY_LAYER_GROUPS_SESSION_TITLE = 'AI слой: группы';
const STORY_GROUP_CANDIDATES_TOOL_NAME = 'groups.find_candidates';
const STORY_GROUP_VALIDATE_CANDIDATES_TOOL_NAME = 'groups.validate_candidates';
const STORY_GROUP_NORMALIZE_TOOL_NAME = 'groups.normalize_profile';
const storyGroupLayerFrameStyle = {
  background:
    'linear-gradient(180deg, color-mix(in srgb, #db2777 12%, transparent), color-mix(in srgb, #db2777 5%, transparent))',
  borderColor: 'color-mix(in srgb, #ec4899 40%, var(--color-border))',
} satisfies CSSProperties;
const storyGroupLayerHeaderStyle = {
  color: '#f9a8d4',
} satisfies CSSProperties;
const storyGroupNodeStyle = {
  background: 'color-mix(in srgb, #db2777 12%, var(--color-surface) 94%)',
  borderColor: 'color-mix(in srgb, #ec4899 55%, var(--color-border))',
} satisfies CSSProperties;
const storyGroupNodeTypeStyle = {
  color: '#f9a8d4',
} satisfies CSSProperties;

const storyHubLayers: readonly StoryHubLayer[] = [
  {
    buttonLabel: 'Показать слой персонажей',
    icon: User,
    id: 'characters',
    label: 'Персонажи',
    summary: 'Кто действует в истории и кому нужен отдельный экран настройки.',
  },
  {
    buttonLabel: 'Показать слой групп',
    icon: Users,
    id: 'groups',
    label: 'Группы',
    summary: 'Семьи, компании, организации и другие коллективные акторы истории.',
  },
  {
    buttonLabel: 'Показать слой локаций',
    icon: MapPin,
    id: 'locations',
    label: 'Локации',
    summary: 'Где происходят события и какие места уже просматриваются из черновика.',
  },
  {
    buttonLabel: 'Показать слой сцен',
    icon: ScrollText,
    id: 'scenes',
    label: 'Сцены',
    summary: 'Будущие игровые сцены. Пока это подготовочный слой, не список сессий.',
  },
  {
    buttonLabel: 'Показать слой памяти',
    icon: Brain,
    id: 'memory',
    label: 'Память',
    summary: 'Черновик, рабочие заметки и будущий канон, которые питают историю.',
  },
] as const;

const storyMapGroups: readonly StoryMapGroup[] = [
  {
    id: 'memory-zone',
    layerId: 'memory',
    position: { x: 180, y: 80 },
    size: { height: 245, width: 1320 },
    summary: 'Черновик, рабочие заметки и канон.',
    title: 'Память',
  },
  {
    id: 'characters-zone',
    layerId: 'characters',
    position: { x: 1160, y: 520 },
    size: { height: 540, width: 720 },
    summary: 'Действующие лица истории.',
    title: 'Персонажи',
  },
  {
    id: 'groups-zone',
    layerId: 'groups',
    position: { x: 180, y: 520 },
    size: { height: 420, width: 720 },
    summary: 'Семьи, компании, клубы и институции.',
    title: 'Группы',
  },
  {
    id: 'locations-zone',
    layerId: 'locations',
    position: { x: 2140, y: 520 },
    size: { height: 590, width: 720 },
    summary: 'Места, маршруты и точки событий.',
    title: 'Локации',
  },
  {
    id: 'scenes-zone',
    layerId: 'scenes',
    position: { x: 360, y: 1560 },
    size: { height: 285, width: 1160 },
    summary: 'Будущие сцены истории.',
    title: 'Сцены',
  },
] as const;
const storyMapGroupColumnGap = 260;
const storyMapGroupRowGap = 260;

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
    status: 'loading',
  });
  const [characterExtractionPipeline, setCharacterExtractionPipeline] =
    useState<CharacterExtractionPipelineState | null>(null);
  const [locationExtractionPipeline, setLocationExtractionPipeline] =
    useState<LocationExtractionPipelineState | null>(null);
  const [groupExtractionPipeline, setGroupExtractionPipeline] =
    useState<GroupExtractionPipelineState | null>(null);
  const [isCreatingEntity, setIsCreatingEntity] = useState(false);
  const [isExtractingCharacters, setIsExtractingCharacters] = useState(false);
  const [isExtractingLocations, setIsExtractingLocations] = useState(false);
  const [isExtractingGroups, setIsExtractingGroups] = useState(false);
  const [layerActionStatus, setLayerActionStatus] = useState<StoryLayerActionStatus | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const layoutSaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const storySetup = project.storySetup ?? emptyStorySetup;
  const templatePending = storySetup.templateId === null;
  const storyMapNodes = useMemo(
    () => createStoryMapNodes({ entities: mapLoadState.entities, storySetup }),
    [mapLoadState.entities, storySetup],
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
  useEffect(() => {
    if (templatePending) {
      return;
    }

    let cancelled = false;

    async function loadStoryMap(): Promise<void> {
      setMapLoadState({ entities: [], relations: [], status: 'loading' });

      try {
        const [entities, relations] = await Promise.all([
          window.infinity.storyCodex.listEntities({ projectId: project.id }),
          window.infinity.storyCodex.listRelations({ projectId: project.id }),
        ]);

        if (!cancelled) {
          setMapLoadState({ entities, relations, status: 'loaded' });
        }
      } catch {
        if (!cancelled) {
          setMapLoadState({ entities: [], relations: [], status: 'error' });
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
  const handleLayerSelect = useCallback((layerId: StoryHubLayerId): void => {
    setActiveLayerId(layerId);
    setSelectedNodeId(null);
    setLayerSidebarMode(null);
    setLayerActionStatus(null);
  }, []);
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
          className: flowEdgeClassName(edge.tone),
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
    const kindId = getStoryLayerProfileKindId(layerId);

    if (!kindId || isCreatingEntity) {
      setLayerActionStatus({
        message: 'Создание пока доступно для персонажей, групп и локаций.',
        tone: 'warning',
      });
      return;
    }

    const label = createDefaultStoryEntityLabel(kindId, mapLoadState.entities);

    setIsCreatingEntity(true);
    setLayerActionStatus(null);

    try {
      const created = await window.infinity.storyCodex.createEntity({
        attributes: { name: label },
        kindId,
        label,
        projectId: project.id,
        summary: '',
        visibility: 'assistant-visible',
      });

      setMapLoadState((current) => ({
        ...current,
        entities: [created, ...current.entities],
        status: 'loaded',
      }));
      setSelectedNodeId(created.id);
      setLayerActionStatus({
        message: `${created.label} создан.`,
        tone: 'success',
      });
    } catch {
      setLayerActionStatus({
        message: 'Не удалось создать сущность слоя.',
        tone: 'danger',
      });
    } finally {
      setIsCreatingEntity(false);
    }
  }

  async function handleCreateCharactersFromDraft(): Promise<void> {
    if (isExtractingCharacters) {
      return;
    }

    if (storySetup.draftMarkdown.trim().length === 0) {
      setLayerActionStatus({
        message: 'Сначала заполните черновик истории.',
        tone: 'warning',
      });
      return;
    }

    setIsExtractingCharacters(true);
    setLayerActionStatus(null);
    setCharacterExtractionPipeline({
      message: 'Ищу возможных персонажей в черновике.',
      stage: 'finding',
    });

    try {
      const [assistantSessions, assistantSettings] = await Promise.all([
        window.infinity.sessions.list({ projectId: project.id }),
        window.infinity.projectAiChats.getSettings({
          projectId: project.id,
          chatKey: STORY_LAYER_CHARACTERS_CHAT_KEY,
        }),
      ]);
      const systemPrompt = createCharacterCandidateSearchSystemPrompt({
        draftMarkdown: storySetup.draftMarkdown,
        entities: mapLoadState.entities,
        project,
      });
      const assistantSession = await ensureStoryLayerAssistantSession({
        layerId: 'characters',
        projectId: project.id,
        sessions: assistantSessions,
        sessionKind: STORY_LAYER_CHARACTERS_SESSION_KIND,
        sessionTitle: STORY_LAYER_CHARACTERS_SESSION_TITLE,
        systemPrompt,
      });

      await window.infinity.sessions.update({
        id: assistantSession.id,
        settings: {
          prompts: {
            systemPrompt,
          },
        },
      });

      const runtimeSettings = buildStoryAssistantRuntimeSettings(assistantSettings);
      const extractionResult = await window.infinity.chatRuntime.sendMessage({
        content: 'Найди возможных персонажей в черновике и верни JSON candidates.',
        projectId: project.id,
        sessionId: assistantSession.id,
        runtimeSettings: createLowPrecisionRuntimeSettings(runtimeSettings),
      });
      const rawToolCall = parseCharacterCandidateToolCall(extractionResult.assistantMessage.content);
      const rawCandidates =
        rawToolCall === null
          ? []
          : createCharacterCandidatesFromToolCall(rawToolCall, mapLoadState.entities);

      if (rawCandidates.length === 0) {
        setLayerActionStatus({
          message:
            rawToolCall === null
              ? 'AI не вернул JSON characters.find_candidates.'
              : 'AI не предложил новых персонажей.',
          tone: 'warning',
        });
        setCharacterExtractionPipeline({
          message:
            rawToolCall === null
              ? 'AI не вернул JSON characters.find_candidates.'
              : 'AI не предложил новых персонажей.',
          stage: 'error',
        });
        setIsExtractingCharacters(false);
        return;
      }

      setCharacterExtractionPipeline({
        message: 'Проверяю кандидатов отдельным AI-проходом.',
        stage: 'finding',
      });

      const validationPrompt = createCharacterCandidateValidationSystemPrompt({
        candidates: rawCandidates,
        draftMarkdown: storySetup.draftMarkdown,
        entities: mapLoadState.entities,
        project,
      });

      await window.infinity.sessions.update({
        id: assistantSession.id,
        settings: {
          prompts: {
            systemPrompt: validationPrompt,
          },
        },
      });

      const validationResult = await window.infinity.chatRuntime.sendMessage({
        content: 'Провалидируй возможных персонажей и верни финальный JSON candidates.',
        projectId: project.id,
        sessionId: assistantSession.id,
        runtimeSettings: createLowPrecisionRuntimeSettings(runtimeSettings),
      });
      const validationToolCall = parseCharacterCandidateToolCall(
        validationResult.assistantMessage.content,
        STORY_CHARACTER_VALIDATE_CANDIDATES_TOOL_NAME,
      );
      const candidates =
        validationToolCall === null
          ? []
          : createCharacterCandidatesFromToolCall(validationToolCall, mapLoadState.entities);

      if (candidates.length === 0) {
        const message =
          validationToolCall === null
            ? 'AI не вернул JSON characters.validate_candidates.'
            : 'AI не подтвердил новых персонажей.';

        setLayerActionStatus({ message, tone: 'warning' });
        setCharacterExtractionPipeline({ message, stage: 'error' });
        setIsExtractingCharacters(false);
        return;
      }

      setCharacterExtractionPipeline({
        candidates,
        selectedIds: candidates.map((candidate) => candidate.id),
        stage: 'selecting',
      });
      setIsExtractingCharacters(false);
    } catch {
      setLayerActionStatus({
        message: 'Не удалось создать персонажей из черновика.',
        tone: 'danger',
      });
      setCharacterExtractionPipeline({
        message: 'Не удалось найти персонажей в черновике.',
        stage: 'error',
      });
      setIsExtractingCharacters(false);
    }
  }

  async function handleContinueCharacterExtraction(): Promise<void> {
    if (characterExtractionPipeline?.stage !== 'selecting') {
      return;
    }

    const selectedCandidates = characterExtractionPipeline.candidates.filter((candidate) =>
      characterExtractionPipeline.selectedIds.includes(candidate.id),
    );

    if (selectedCandidates.length === 0) {
      setCharacterExtractionPipeline({
        message: 'Выберите хотя бы одного кандидата.',
        stage: 'error',
      });
      setIsExtractingCharacters(false);
      return;
    }

    setIsExtractingCharacters(true);
    setCharacterExtractionPipeline({
      candidates: characterExtractionPipeline.candidates,
      currentLabel: selectedCandidates[0]?.label ?? '',
      done: 0,
      selectedIds: characterExtractionPipeline.selectedIds,
      stage: 'expanding',
      total: selectedCandidates.length,
    });

    try {
      const [assistantSessions, assistantSettings, profileFields] = await Promise.all([
        window.infinity.sessions.list({ projectId: project.id }),
        window.infinity.projectAiChats.getSettings({
          projectId: project.id,
          chatKey: STORY_LAYER_CHARACTERS_CHAT_KEY,
        }),
        window.infinity.storyCodex.listProfileFields({
          projectId: project.id,
          kindId: 'character',
        }),
      ]);
      const baseRuntimeSettings = buildStoryAssistantRuntimeSettings(assistantSettings);
      const assistantSession = await ensureStoryLayerAssistantSession({
        layerId: 'characters',
        projectId: project.id,
        sessions: assistantSessions,
        sessionKind: STORY_LAYER_CHARACTERS_SESSION_KIND,
        sessionTitle: STORY_LAYER_CHARACTERS_SESSION_TITLE,
        systemPrompt: createCharacterProfileProseSystemPrompt({
          candidate: selectedCandidates[0] ?? null,
          draftMarkdown: storySetup.draftMarkdown,
          profileFields,
          project,
        }),
      });
      const profiles: CharacterExtractionProfile[] = [];

      for (let index = 0; index < selectedCandidates.length; index += 1) {
        const candidate = selectedCandidates[index]!;

        setCharacterExtractionPipeline({
          candidates: characterExtractionPipeline.candidates,
          currentLabel: candidate.label,
          done: index,
          selectedIds: characterExtractionPipeline.selectedIds,
          stage: 'expanding',
          total: selectedCandidates.length,
        });

        const prosePrompt = createCharacterProfileProseSystemPrompt({
          candidate,
          draftMarkdown: storySetup.draftMarkdown,
          profileFields,
          project,
        });

        await window.infinity.sessions.update({
          id: assistantSession.id,
          settings: {
            prompts: {
              systemPrompt: prosePrompt,
            },
          },
        });

        const proseResult = await window.infinity.chatRuntime.sendMessage({
          content: `Составь подробный профиль персонажа: ${candidate.name}`,
          projectId: project.id,
          sessionId: assistantSession.id,
          runtimeSettings: createCreativeRuntimeSettings(baseRuntimeSettings),
        });
        const profileProse = proseResult.assistantMessage.content.trim();
        const normalizePrompt = createCharacterProfileNormalizationSystemPrompt({
          candidate,
          profileFields,
          profileProse,
        });

        await window.infinity.sessions.update({
          id: assistantSession.id,
          settings: {
            prompts: {
              systemPrompt: normalizePrompt,
            },
          },
        });

        const normalizedResult = await window.infinity.chatRuntime.sendMessage({
          content: `Нормализуй профиль персонажа: ${candidate.name}`,
          projectId: project.id,
          sessionId: assistantSession.id,
          runtimeSettings: createLowPrecisionRuntimeSettings(baseRuntimeSettings),
        });
        const normalized = parseCharacterProfileNormalizationToolCall(
          normalizedResult.assistantMessage.content,
          profileFields,
        );

        if (normalized !== null) {
          profiles.push({
            ...normalized,
            candidateId: candidate.id,
            profileProse,
          });
        }
      }

      if (profiles.length === 0) {
        setCharacterExtractionPipeline({
          message: 'AI не вернул структурированные карточки персонажей.',
          stage: 'error',
        });
        setIsExtractingCharacters(false);
        return;
      }

      setCharacterExtractionPipeline({
        profiles,
        selectedIds: profiles.map((profile) => profile.candidateId),
        stage: 'review',
      });
      setIsExtractingCharacters(false);
    } catch {
      setCharacterExtractionPipeline({
        message: 'Не удалось подготовить профили персонажей.',
        stage: 'error',
      });
      setIsExtractingCharacters(false);
    }
  }

  async function handleCreateSelectedCharacterProfiles(): Promise<void> {
    if (characterExtractionPipeline?.stage !== 'review') {
      return;
    }

    const selectedProfiles = characterExtractionPipeline.profiles.filter((profile) =>
      characterExtractionPipeline.selectedIds.includes(profile.candidateId),
    );

    if (selectedProfiles.length === 0) {
      setCharacterExtractionPipeline({
        message: 'Выберите хотя бы одну карточку.',
        stage: 'error',
      });
      setIsExtractingCharacters(false);
      return;
    }

    setIsExtractingCharacters(true);

    try {
      const createdEntities = await Promise.all(
        selectedProfiles.map((profile) =>
          window.infinity.storyCodex.createEntity({
            attributes: profile.attributes,
            kindId: 'character',
            label: profile.label,
            projectId: project.id,
            summary: profile.summary,
            visibility: 'assistant-visible',
          }),
        ),
      );

      setMapLoadState((current) => ({
        ...current,
        entities: [...createdEntities, ...current.entities],
        status: 'loaded',
      }));
      setCharacterExtractionPipeline(null);
      setLayerActionStatus({
        message: `Создано персонажей: ${createdEntities.length}`,
        tone: 'success',
      });
    } catch {
      setCharacterExtractionPipeline({
        message: 'Не удалось записать выбранных персонажей в кодекс.',
        stage: 'error',
      });
    } finally {
      setIsExtractingCharacters(false);
    }
  }

  async function handleCreateLocationsFromDraft(): Promise<void> {
    if (isExtractingLocations) {
      return;
    }

    if (storySetup.draftMarkdown.trim().length === 0) {
      setLayerActionStatus({
        message: 'Сначала заполните черновик истории.',
        tone: 'warning',
      });
      return;
    }

    setIsExtractingLocations(true);
    setLayerActionStatus(null);
    setLocationExtractionPipeline({
      message: 'Ищу возможные локации в черновике.',
      stage: 'finding',
    });

    try {
      const [assistantSessions, assistantSettings] = await Promise.all([
        window.infinity.sessions.list({ projectId: project.id }),
        window.infinity.projectAiChats.getSettings({
          projectId: project.id,
          chatKey: STORY_LAYER_LOCATIONS_CHAT_KEY,
        }),
      ]);
      const systemPrompt = createLocationCandidateSearchSystemPrompt({
        draftMarkdown: storySetup.draftMarkdown,
        entities: mapLoadState.entities,
        project,
      });
      const assistantSession = await ensureStoryLayerAssistantSession({
        layerId: 'locations',
        projectId: project.id,
        sessions: assistantSessions,
        sessionKind: STORY_LAYER_LOCATIONS_SESSION_KIND,
        sessionTitle: STORY_LAYER_LOCATIONS_SESSION_TITLE,
        systemPrompt,
      });

      await window.infinity.sessions.update({
        id: assistantSession.id,
        settings: {
          prompts: {
            systemPrompt,
          },
        },
      });

      const runtimeSettings = buildStoryAssistantRuntimeSettings(assistantSettings);
      const extractionResult = await window.infinity.chatRuntime.sendMessage({
        content: 'Найди возможные локации в черновике и верни JSON candidates.',
        projectId: project.id,
        sessionId: assistantSession.id,
        runtimeSettings: createLowPrecisionRuntimeSettings(runtimeSettings),
      });
      const rawToolCall = parseLocationCandidateToolCall(extractionResult.assistantMessage.content);
      const rawCandidates =
        rawToolCall === null
          ? []
          : createLocationCandidatesFromToolCall(rawToolCall, mapLoadState.entities);

      if (rawCandidates.length === 0) {
        const message =
          rawToolCall === null
            ? 'AI не вернул JSON locations.find_candidates.'
            : 'AI не предложил новых локаций.';

        setLayerActionStatus({ message, tone: 'warning' });
        setLocationExtractionPipeline({ message, stage: 'error' });
        setIsExtractingLocations(false);
        return;
      }

      setLocationExtractionPipeline({
        message: 'Проверяю локации отдельным AI-проходом.',
        stage: 'finding',
      });

      const validationPrompt = createLocationCandidateValidationSystemPrompt({
        candidates: rawCandidates,
        draftMarkdown: storySetup.draftMarkdown,
        entities: mapLoadState.entities,
        project,
      });

      await window.infinity.sessions.update({
        id: assistantSession.id,
        settings: {
          prompts: {
            systemPrompt: validationPrompt,
          },
        },
      });

      const validationResult = await window.infinity.chatRuntime.sendMessage({
        content: 'Провалидируй возможные локации и верни финальный JSON candidates.',
        projectId: project.id,
        sessionId: assistantSession.id,
        runtimeSettings: createLowPrecisionRuntimeSettings(runtimeSettings),
      });
      const validationToolCall = parseLocationCandidateToolCall(
        validationResult.assistantMessage.content,
        STORY_LOCATION_VALIDATE_CANDIDATES_TOOL_NAME,
      );
      const candidates =
        validationToolCall === null
          ? []
          : createLocationCandidatesFromToolCall(validationToolCall, mapLoadState.entities);

      if (candidates.length === 0) {
        const message =
          validationToolCall === null
            ? 'AI не вернул JSON locations.validate_candidates.'
            : 'AI не подтвердил новых локаций.';

        setLayerActionStatus({ message, tone: 'warning' });
        setLocationExtractionPipeline({ message, stage: 'error' });
        setIsExtractingLocations(false);
        return;
      }

      setLocationExtractionPipeline({
        candidates,
        selectedIds: candidates.map((candidate) => candidate.id),
        stage: 'selecting',
      });
      setIsExtractingLocations(false);
    } catch {
      setLayerActionStatus({
        message: 'Не удалось создать локации из черновика.',
        tone: 'danger',
      });
      setLocationExtractionPipeline({
        message: 'Не удалось найти локации в черновике.',
        stage: 'error',
      });
      setIsExtractingLocations(false);
    }
  }

  async function handleContinueLocationExtraction(): Promise<void> {
    if (locationExtractionPipeline?.stage !== 'selecting') {
      return;
    }

    const selectedCandidates = locationExtractionPipeline.candidates.filter((candidate) =>
      locationExtractionPipeline.selectedIds.includes(candidate.id),
    );

    if (selectedCandidates.length === 0) {
      setLocationExtractionPipeline({
        message: 'Выберите хотя бы одну локацию.',
        stage: 'error',
      });
      setIsExtractingLocations(false);
      return;
    }

    setIsExtractingLocations(true);
    setLocationExtractionPipeline({
      candidates: locationExtractionPipeline.candidates,
      currentLabel: selectedCandidates[0]?.label ?? '',
      done: 0,
      selectedIds: locationExtractionPipeline.selectedIds,
      stage: 'expanding',
      total: selectedCandidates.length,
    });

    try {
      const [assistantSessions, assistantSettings, profileFields] = await Promise.all([
        window.infinity.sessions.list({ projectId: project.id }),
        window.infinity.projectAiChats.getSettings({
          projectId: project.id,
          chatKey: STORY_LAYER_LOCATIONS_CHAT_KEY,
        }),
        window.infinity.storyCodex.listProfileFields({
          projectId: project.id,
          kindId: 'location',
        }),
      ]);
      const baseRuntimeSettings = buildStoryAssistantRuntimeSettings(assistantSettings);
      const assistantSession = await ensureStoryLayerAssistantSession({
        layerId: 'locations',
        projectId: project.id,
        sessions: assistantSessions,
        sessionKind: STORY_LAYER_LOCATIONS_SESSION_KIND,
        sessionTitle: STORY_LAYER_LOCATIONS_SESSION_TITLE,
        systemPrompt: createLocationProfileProseSystemPrompt({
          candidate: selectedCandidates[0] ?? null,
          draftMarkdown: storySetup.draftMarkdown,
          profileFields,
          project,
        }),
      });
      const profiles: CharacterExtractionProfile[] = [];

      for (let index = 0; index < selectedCandidates.length; index += 1) {
        const candidate = selectedCandidates[index]!;

        setLocationExtractionPipeline({
          candidates: locationExtractionPipeline.candidates,
          currentLabel: candidate.label,
          done: index,
          selectedIds: locationExtractionPipeline.selectedIds,
          stage: 'expanding',
          total: selectedCandidates.length,
        });

        const prosePrompt = createLocationProfileProseSystemPrompt({
          candidate,
          draftMarkdown: storySetup.draftMarkdown,
          profileFields,
          project,
        });

        await window.infinity.sessions.update({
          id: assistantSession.id,
          settings: {
            prompts: {
              systemPrompt: prosePrompt,
            },
          },
        });

        const proseResult = await window.infinity.chatRuntime.sendMessage({
          content: `Составь подробный профиль локации: ${candidate.name}`,
          projectId: project.id,
          sessionId: assistantSession.id,
          runtimeSettings: createCreativeRuntimeSettings(baseRuntimeSettings),
        });
        const profileProse = proseResult.assistantMessage.content.trim();
        const normalizePrompt = createLocationProfileNormalizationSystemPrompt({
          candidate,
          profileFields,
          profileProse,
        });

        await window.infinity.sessions.update({
          id: assistantSession.id,
          settings: {
            prompts: {
              systemPrompt: normalizePrompt,
            },
          },
        });

        const normalizedResult = await window.infinity.chatRuntime.sendMessage({
          content: `Нормализуй профиль локации: ${candidate.name}`,
          projectId: project.id,
          sessionId: assistantSession.id,
          runtimeSettings: createLowPrecisionRuntimeSettings(baseRuntimeSettings),
        });
        const normalized = parseLocationProfileNormalizationToolCall(
          normalizedResult.assistantMessage.content,
          profileFields,
        );

        if (normalized !== null) {
          profiles.push({
            ...normalized,
            candidateId: candidate.id,
            profileProse,
          });
        }
      }

      if (profiles.length === 0) {
        setLocationExtractionPipeline({
          message: 'AI не вернул структурированные карточки локаций.',
          stage: 'error',
        });
        setIsExtractingLocations(false);
        return;
      }

      setLocationExtractionPipeline({
        profiles,
        selectedIds: profiles.map((profile) => profile.candidateId),
        stage: 'review',
      });
      setIsExtractingLocations(false);
    } catch {
      setLocationExtractionPipeline({
        message: 'Не удалось подготовить профили локаций.',
        stage: 'error',
      });
      setIsExtractingLocations(false);
    }
  }

  async function handleCreateSelectedLocationProfiles(): Promise<void> {
    if (locationExtractionPipeline?.stage !== 'review') {
      return;
    }

    const selectedProfiles = locationExtractionPipeline.profiles.filter((profile) =>
      locationExtractionPipeline.selectedIds.includes(profile.candidateId),
    );

    if (selectedProfiles.length === 0) {
      setLocationExtractionPipeline({
        message: 'Выберите хотя бы одну карточку.',
        stage: 'error',
      });
      setIsExtractingLocations(false);
      return;
    }

    setIsExtractingLocations(true);

    try {
      const createdEntities = await Promise.all(
        selectedProfiles.map((profile) =>
          window.infinity.storyCodex.createEntity({
            attributes: profile.attributes,
            kindId: 'location',
            label: profile.label,
            projectId: project.id,
            summary: profile.summary,
            visibility: 'assistant-visible',
          }),
        ),
      );

      setMapLoadState((current) => ({
        ...current,
        entities: [...createdEntities, ...current.entities],
        status: 'loaded',
      }));
      setLocationExtractionPipeline(null);
      setLayerActionStatus({
        message: `Создано локаций: ${createdEntities.length}`,
        tone: 'success',
      });
    } catch {
      setLocationExtractionPipeline({
        message: 'Не удалось записать выбранные локации в кодекс.',
        stage: 'error',
      });
    } finally {
      setIsExtractingLocations(false);
    }
  }

  async function handleCreateGroupsFromDraft(): Promise<void> {
    if (isExtractingGroups) {
      return;
    }

    if (storySetup.draftMarkdown.trim().length === 0) {
      setLayerActionStatus({
        message: 'Сначала заполните черновик истории.',
        tone: 'warning',
      });
      return;
    }

    setIsExtractingGroups(true);
    setLayerActionStatus(null);
    setGroupExtractionPipeline({
      message: 'Ищу возможные группы в черновике.',
      stage: 'finding',
    });

    try {
      const [assistantSessions, assistantSettings] = await Promise.all([
        window.infinity.sessions.list({ projectId: project.id }),
        window.infinity.projectAiChats.getSettings({
          projectId: project.id,
          chatKey: STORY_LAYER_GROUPS_CHAT_KEY,
        }),
      ]);
      const systemPrompt = createGroupCandidateSearchSystemPrompt({
        draftMarkdown: storySetup.draftMarkdown,
        entities: mapLoadState.entities,
        project,
      });
      const assistantSession = await ensureStoryLayerAssistantSession({
        layerId: 'groups',
        projectId: project.id,
        sessions: assistantSessions,
        sessionKind: STORY_LAYER_GROUPS_SESSION_KIND,
        sessionTitle: STORY_LAYER_GROUPS_SESSION_TITLE,
        systemPrompt,
      });

      await window.infinity.sessions.update({
        id: assistantSession.id,
        settings: {
          prompts: {
            systemPrompt,
          },
        },
      });

      const runtimeSettings = buildStoryAssistantRuntimeSettings(assistantSettings);
      const scoutResult = await window.infinity.chatRuntime.sendMessage({
        content: 'Найди возможные социальные группы в черновике.',
        projectId: project.id,
        sessionId: assistantSession.id,
        runtimeSettings: createLowPrecisionRuntimeSettings(runtimeSettings),
      });
      const scoutText = scoutResult.assistantMessage.content.trim();

      setGroupExtractionPipeline({
        message: 'Проверяю и структурирую группы отдельным AI-проходом.',
        stage: 'finding',
      });

      const validationPrompt = createGroupCandidateValidationSystemPrompt({
        draftMarkdown: storySetup.draftMarkdown,
        entities: mapLoadState.entities,
        project,
        scoutText,
      });

      await window.infinity.sessions.update({
        id: assistantSession.id,
        settings: {
          prompts: {
            systemPrompt: validationPrompt,
          },
        },
      });

      const validationResult = await window.infinity.chatRuntime.sendMessage({
        content: 'Провалидируй возможные группы и верни финальный JSON candidates.',
        projectId: project.id,
        sessionId: assistantSession.id,
        runtimeSettings: createLowPrecisionRuntimeSettings(runtimeSettings),
      });
      const validationToolCall = parseGroupCandidateToolCall(
        validationResult.assistantMessage.content,
        STORY_GROUP_VALIDATE_CANDIDATES_TOOL_NAME,
      );
      const candidates =
        validationToolCall === null
          ? []
          : createGroupCandidatesFromToolCall(validationToolCall, mapLoadState.entities);

      if (candidates.length === 0) {
        const message =
          validationToolCall === null
            ? 'AI не вернул JSON groups.validate_candidates.'
            : 'AI не подтвердил новых групп.';

        setLayerActionStatus({ message, tone: 'warning' });
        setGroupExtractionPipeline({ message, stage: 'error' });
        setIsExtractingGroups(false);
        return;
      }

      setGroupExtractionPipeline({
        candidates,
        selectedIds: candidates.map((candidate) => candidate.id),
        stage: 'selecting',
      });
      setIsExtractingGroups(false);
    } catch {
      setLayerActionStatus({
        message: 'Не удалось создать группы из черновика.',
        tone: 'danger',
      });
      setGroupExtractionPipeline({
        message: 'Не удалось найти группы в черновике.',
        stage: 'error',
      });
      setIsExtractingGroups(false);
    }
  }

  async function handleContinueGroupExtraction(): Promise<void> {
    if (groupExtractionPipeline?.stage !== 'selecting') {
      return;
    }

    const selectedCandidates = groupExtractionPipeline.candidates.filter((candidate) =>
      groupExtractionPipeline.selectedIds.includes(candidate.id),
    );

    if (selectedCandidates.length === 0) {
      setGroupExtractionPipeline({
        message: 'Выберите хотя бы одну группу.',
        stage: 'error',
      });
      setIsExtractingGroups(false);
      return;
    }

    setIsExtractingGroups(true);
    setGroupExtractionPipeline({
      candidates: groupExtractionPipeline.candidates,
      currentLabel: selectedCandidates[0]?.label ?? '',
      done: 0,
      selectedIds: groupExtractionPipeline.selectedIds,
      stage: 'expanding',
      total: selectedCandidates.length,
    });

    try {
      const [assistantSessions, assistantSettings, profileFields] = await Promise.all([
        window.infinity.sessions.list({ projectId: project.id }),
        window.infinity.projectAiChats.getSettings({
          projectId: project.id,
          chatKey: STORY_LAYER_GROUPS_CHAT_KEY,
        }),
        window.infinity.storyCodex.listProfileFields({
          projectId: project.id,
          kindId: 'faction',
        }),
      ]);
      const baseRuntimeSettings = buildStoryAssistantRuntimeSettings(assistantSettings);
      const assistantSession = await ensureStoryLayerAssistantSession({
        layerId: 'groups',
        projectId: project.id,
        sessions: assistantSessions,
        sessionKind: STORY_LAYER_GROUPS_SESSION_KIND,
        sessionTitle: STORY_LAYER_GROUPS_SESSION_TITLE,
        systemPrompt: createGroupProfileProseSystemPrompt({
          candidate: selectedCandidates[0] ?? null,
          draftMarkdown: storySetup.draftMarkdown,
          profileFields,
          project,
        }),
      });
      const profiles: CharacterExtractionProfile[] = [];

      for (let index = 0; index < selectedCandidates.length; index += 1) {
        const candidate = selectedCandidates[index]!;

        setGroupExtractionPipeline({
          candidates: groupExtractionPipeline.candidates,
          currentLabel: candidate.label,
          done: index,
          selectedIds: groupExtractionPipeline.selectedIds,
          stage: 'expanding',
          total: selectedCandidates.length,
        });

        const prosePrompt = createGroupProfileProseSystemPrompt({
          candidate,
          draftMarkdown: storySetup.draftMarkdown,
          profileFields,
          project,
        });

        await window.infinity.sessions.update({
          id: assistantSession.id,
          settings: {
            prompts: {
              systemPrompt: prosePrompt,
            },
          },
        });

        const proseResult = await window.infinity.chatRuntime.sendMessage({
          content: `Составь подробный профиль группы: ${candidate.name}`,
          projectId: project.id,
          sessionId: assistantSession.id,
          runtimeSettings: createCreativeRuntimeSettings(baseRuntimeSettings),
        });
        const profileProse = proseResult.assistantMessage.content.trim();
        const normalizePrompt = createGroupProfileNormalizationSystemPrompt({
          candidate,
          profileFields,
          profileProse,
        });

        await window.infinity.sessions.update({
          id: assistantSession.id,
          settings: {
            prompts: {
              systemPrompt: normalizePrompt,
            },
          },
        });

        const normalizedResult = await window.infinity.chatRuntime.sendMessage({
          content: `Нормализуй профиль группы: ${candidate.name}`,
          projectId: project.id,
          sessionId: assistantSession.id,
          runtimeSettings: createLowPrecisionRuntimeSettings(baseRuntimeSettings),
        });
        const normalized = parseGroupProfileNormalizationToolCall(
          normalizedResult.assistantMessage.content,
          profileFields,
          candidate.id,
          candidate.name,
        );

        if (normalized !== null) {
          profiles.push({
            ...normalized,
            candidateId: candidate.id,
            profileProse,
          });
        }
      }

      if (profiles.length === 0) {
        setGroupExtractionPipeline({
          message: 'AI не вернул структурированные карточки групп.',
          stage: 'error',
        });
        setIsExtractingGroups(false);
        return;
      }

      setGroupExtractionPipeline({
        profiles,
        selectedIds: profiles.map((profile) => profile.candidateId),
        stage: 'review',
      });
      setIsExtractingGroups(false);
    } catch {
      setGroupExtractionPipeline({
        message: 'Не удалось подготовить профили групп.',
        stage: 'error',
      });
      setIsExtractingGroups(false);
    }
  }

  async function handleCreateSelectedGroupProfiles(): Promise<void> {
    if (groupExtractionPipeline?.stage !== 'review') {
      return;
    }

    const selectedProfiles = groupExtractionPipeline.profiles.filter((profile) =>
      groupExtractionPipeline.selectedIds.includes(profile.candidateId),
    );

    if (selectedProfiles.length === 0) {
      setGroupExtractionPipeline({
        message: 'Выберите хотя бы одну карточку.',
        stage: 'error',
      });
      setIsExtractingGroups(false);
      return;
    }

    setIsExtractingGroups(true);

    try {
      const createdEntities = await Promise.all(
        selectedProfiles.map((profile) =>
          window.infinity.storyCodex.createEntity({
            attributes: profile.attributes,
            kindId: 'faction',
            label: profile.label,
            projectId: project.id,
            summary: profile.summary,
            visibility: 'assistant-visible',
          }),
        ),
      );

      setMapLoadState((current) => ({
        ...current,
        entities: [...createdEntities, ...current.entities],
        status: 'loaded',
      }));
      setGroupExtractionPipeline(null);
      setLayerActionStatus({
        message: `Создано групп: ${createdEntities.length}`,
        tone: 'success',
      });
    } catch {
      setGroupExtractionPipeline({
        message: 'Не удалось записать выбранные группы в кодекс.',
        stage: 'error',
      });
    } finally {
      setIsExtractingGroups(false);
    }
  }

  function handleCandidateSelectionChange(candidateId: string, selected: boolean): void {
    setCharacterExtractionPipeline((current) => {
      if (current?.stage !== 'selecting') {
        return current;
      }

      return {
        ...current,
        selectedIds: updateSelectedIds(current.selectedIds, candidateId, selected),
      };
    });
  }

  function handleProfileSelectionChange(candidateId: string, selected: boolean): void {
    setCharacterExtractionPipeline((current) => {
      if (current?.stage !== 'review') {
        return current;
      }

      return {
        ...current,
        selectedIds: updateSelectedIds(current.selectedIds, candidateId, selected),
      };
    });
  }

  function handleLocationCandidateSelectionChange(candidateId: string, selected: boolean): void {
    setLocationExtractionPipeline((current) => {
      if (current?.stage !== 'selecting') {
        return current;
      }

      return {
        ...current,
        selectedIds: updateSelectedIds(current.selectedIds, candidateId, selected),
      };
    });
  }

  function handleLocationProfileSelectionChange(candidateId: string, selected: boolean): void {
    setLocationExtractionPipeline((current) => {
      if (current?.stage !== 'review') {
        return current;
      }

      return {
        ...current,
        selectedIds: updateSelectedIds(current.selectedIds, candidateId, selected),
      };
    });
  }

  function handleGroupCandidateSelectionChange(candidateId: string, selected: boolean): void {
    setGroupExtractionPipeline((current) => {
      if (current?.stage !== 'selecting') {
        return current;
      }

      return {
        ...current,
        selectedIds: updateSelectedIds(current.selectedIds, candidateId, selected),
      };
    });
  }

  function handleGroupProfileSelectionChange(candidateId: string, selected: boolean): void {
    setGroupExtractionPipeline((current) => {
      if (current?.stage !== 'review') {
        return current;
      }

      return {
        ...current,
        selectedIds: updateSelectedIds(current.selectedIds, candidateId, selected),
      };
    });
  }

  function handleCharacterExtractionClose(): void {
    setCharacterExtractionPipeline(null);
    setIsExtractingCharacters(false);
  }

  function handleLocationExtractionClose(): void {
    setLocationExtractionPipeline(null);
    setIsExtractingLocations(false);
  }

  function handleGroupExtractionClose(): void {
    setGroupExtractionPipeline(null);
    setIsExtractingGroups(false);
  }

  function openLayerSidebar(mode: StoryLayerSidebarMode): void {
    setSelectedNodeId(null);
    setLayerSidebarMode(mode);
    setLayerActionStatus(null);
  }

  if (templatePending) {
    return (
      <StoryTemplateSelectionScreen
        isSelectingTemplate={isSelectingTemplate}
        onProjectSettingsOpen={onProjectSettingsOpen}
        onSelectTemplate={() => void handleSelectTemplate()}
        project={project}
        selectionError={selectionError}
      />
    );
  }

  return (
    <div className={styles.canvasHub}>
      <section
        aria-label="Карта истории"
        className={styles.mapCanvas}
        onClick={() => setSelectedNodeId(null)}
        role="region"
      >
        <div className={styles.layerRail} role="toolbar" aria-label="Слои карты истории">
          <button
            aria-label="Открыть черновик"
            className={styles.layerButton}
            onClick={(event) => {
              event.stopPropagation();
              handleDraftOpen();
            }}
            title="Черновик"
            type="button"
          >
            <FileText size={17} aria-hidden="true" />
          </button>
          <button
            aria-label="Открыть параметры истории"
            className={styles.layerButton}
            onClick={(event) => {
              event.stopPropagation();
              handleParametersOpen();
            }}
            title="Параметры истории"
            type="button"
          >
            <SlidersHorizontal size={17} aria-hidden="true" />
          </button>
          <span aria-hidden="true" className={styles.railDivider} />
          {storyHubLayers.map((layer) => {
            const Icon = layer.icon;
            const isActive = layer.id === activeLayerId;

            return (
              <button
                aria-label={layer.buttonLabel}
                aria-pressed={isActive}
                className={styles.layerButton}
                data-active={isActive}
                key={layer.id}
                onClick={(event) => {
                  event.stopPropagation();
                  handleLayerSelect(layer.id);
                }}
                title={layer.label}
                type="button"
              >
                <Icon size={17} aria-hidden="true" />
              </button>
            );
          })}
        </div>

        <header className={styles.canvasHeader}>
          <div aria-label="Сводка Story Hub" className={styles.canvasTitle}>
            <span className={styles.kicker}>
              <Network size={16} aria-hidden="true" />
              Story Hub
            </span>
            <h1 id="project-title">Пульт истории</h1>
            <p>{project.title}</p>
            <div className={styles.canvasTitleMeta}>
              <Badge tone="success" title="Статус шаблона">
                {sliceOfLifeTemplate.name}
              </Badge>
              {layerStats.map(({ count, layer }) => {
                const Icon = layer.icon;
                const isActive = layer.id === activeLayerId;

                return (
                  <button
                    aria-label={`Открыть слой: ${layer.label}`}
                    className={styles.layerMetaChip}
                    data-active={isActive}
                    key={layer.id}
                    onClick={(event) => {
                      event.stopPropagation();
                      handleLayerSelect(layer.id);
                    }}
                    title={`${layer.label}: ${layer.summary}`}
                    type="button"
                  >
                    <Icon size={12} aria-hidden="true" />
                    <span>{layer.label}</span>
                    <span className={styles.layerMetaCount}>{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className={styles.canvasToolCluster}>
            <div aria-label="Инструменты проекта" className={styles.layerToolbox} role="toolbar">
              <button
                aria-label="Настройки проекта"
                className={styles.layerToolButton}
                onClick={(event) => {
                  event.stopPropagation();
                  onProjectSettingsOpen();
                }}
                title="Настройки проекта"
                type="button"
              >
                <Settings size={17} aria-hidden="true" />
              </button>
            </div>
            <div
              aria-label="Инструменты активного слоя"
              className={styles.layerToolbox}
              role="toolbar"
            >
              <button
                aria-label="Открыть AI слоя"
                className={styles.layerToolButton}
                data-active={layerSidebarMode === 'assistant'}
                onClick={(event) => {
                  event.stopPropagation();
                  openLayerSidebar('assistant');
                }}
                title="AI слоя"
                type="button"
              >
                <Bot size={17} aria-hidden="true" />
              </button>
              <button
                aria-label="Открыть тулы слоя"
                className={styles.layerToolButton}
                data-active={layerSidebarMode === 'tools'}
                onClick={(event) => {
                  event.stopPropagation();
                  openLayerSidebar('tools');
                }}
                title="Тулы слоя"
                type="button"
              >
                <Wrench size={17} aria-hidden="true" />
              </button>
            </div>
          </div>
        </header>

        <div className={styles.layerSummary}>
          <strong>{activeLayer.label}</strong>
          <span>{activeLayer.summary}</span>
        </div>

        <div className={styles.mapStage} data-testid="story-hub-flow-canvas">
          <ReactFlow
            className={styles.reactFlow}
            edgeTypes={storyFlowEdgeTypes}
            edges={flowEdges}
            fitView
            fitViewOptions={{ padding: 0.26 }}
            height={storyFlowCanvasSize.height}
            maxZoom={1.5}
            minZoom={0.45}
            nodes={flowNodes}
            nodeTypes={storyFlowNodeTypes}
            nodesConnectable={false}
            onNodesChange={handleNodesChange}
            onPaneClick={() => {
              setSelectedNodeId(null);
            }}
            panOnScroll
            proOptions={{ hideAttribution: true }}
            width={storyFlowCanvasSize.width}
          >
            <Background className={styles.flowBackground ?? ''} gap={32} />
            <Controls className={styles.flowControls ?? ''} showInteractive={false} />
            <ViewportPortal>
              {flowEdgeLabels.map((edgeLabel) => (
                <div
                  className={styles.flowEdgeLabel}
                  data-tone={edgeLabel.tone}
                  key={edgeLabel.id}
                  style={{
                    transform: `translate(-50%, -50%) translate(${edgeLabel.x}px, ${edgeLabel.y}px)`,
                  }}
                >
                  {edgeLabel.label}
                </div>
              ))}
            </ViewportPortal>
          </ReactFlow>
        </div>

        <p className={styles.canvasHint}>
          Клик по ноде открывает быстрый просмотр. Подробная настройка живет в отдельных экранах.
        </p>
      </section>
      {selectedNode ? (
        <StoryNodeInspector
          node={selectedNode}
          onCharacterOpen={handleCharacterOpen}
          onClose={() => setSelectedNodeId(null)}
          onDraftOpen={handleDraftOpen}
          onGroupOpen={handleGroupOpen}
          onLocationOpen={handleLocationOpen}
        />
      ) : null}
      {layerSidebarMode ? (
        <StoryLayerToolsSidebar
          actionStatus={layerActionStatus}
          canCreateEntity={getStoryLayerProfileKindId(activeLayer.id) !== null}
          canExtractCharacters={activeLayer.id === 'characters'}
          canExtractGroups={activeLayer.id === 'groups'}
          canExtractLocations={activeLayer.id === 'locations'}
          canOpenProfileFields={getStoryLayerProfileKindId(activeLayer.id) !== null}
          createEntityLabel={getStoryLayerCreateEntityLabel(activeLayer.id)}
          isCreatingEntity={isCreatingEntity}
          isExtractingCharacters={isExtractingCharacters}
          isExtractingGroups={isExtractingGroups}
          isExtractingLocations={isExtractingLocations}
          layer={activeLayer}
          mode={layerSidebarMode}
          onCreateCharactersFromDraft={() => void handleCreateCharactersFromDraft()}
          onCreateEntity={() => void handleCreateEntity(activeLayer.id)}
          onCreateGroupsFromDraft={() => void handleCreateGroupsFromDraft()}
          onCreateLocationsFromDraft={() => void handleCreateLocationsFromDraft()}
          onClose={() => setLayerSidebarMode(null)}
          onModeChange={setLayerSidebarMode}
          onProfileFieldsOpen={() => handleProfileFieldsOpen(activeLayer.id)}
          profileFieldsLabel={getStoryLayerProfileFieldsLabel(activeLayer.id)}
        />
      ) : null}
      {characterExtractionPipeline ? (
        <CharacterExtractionDialog
          isBusy={isExtractingCharacters}
          onCandidateSelectionChange={handleCandidateSelectionChange}
          onClose={handleCharacterExtractionClose}
          onContinue={() => void handleContinueCharacterExtraction()}
          onCreateSelected={() => void handleCreateSelectedCharacterProfiles()}
          onProfileSelectionChange={handleProfileSelectionChange}
          state={characterExtractionPipeline}
        />
      ) : null}
      {locationExtractionPipeline ? (
        <ExtractionDialog
          entityNoun="локации"
          entityProfileNoun="локации"
          isBusy={isExtractingLocations}
          onCandidateSelectionChange={handleLocationCandidateSelectionChange}
          onClose={handleLocationExtractionClose}
          onContinue={() => void handleContinueLocationExtraction()}
          onCreateSelected={() => void handleCreateSelectedLocationProfiles()}
          onProfileSelectionChange={handleLocationProfileSelectionChange}
          state={locationExtractionPipeline}
          title="Создание локаций из черновика"
          titleId="location-extraction-title"
        />
      ) : null}
      {groupExtractionPipeline ? (
        <ExtractionDialog
          entityNoun="группы"
          entityProfileNoun="группы"
          isBusy={isExtractingGroups}
          onCandidateSelectionChange={handleGroupCandidateSelectionChange}
          onClose={handleGroupExtractionClose}
          onContinue={() => void handleContinueGroupExtraction()}
          onCreateSelected={() => void handleCreateSelectedGroupProfiles()}
          onProfileSelectionChange={handleGroupProfileSelectionChange}
          state={groupExtractionPipeline}
          title="Создание групп из черновика"
          titleId="group-extraction-title"
        />
      ) : null}
    </div>
  );
}

function CharacterExtractionDialog({
  isBusy,
  onCandidateSelectionChange,
  onClose,
  onContinue,
  onCreateSelected,
  onProfileSelectionChange,
  state,
}: {
  readonly isBusy: boolean;
  readonly onCandidateSelectionChange: (candidateId: string, selected: boolean) => void;
  readonly onClose: () => void;
  readonly onContinue: () => void;
  readonly onCreateSelected: () => void;
  readonly onProfileSelectionChange: (candidateId: string, selected: boolean) => void;
  readonly state: CharacterExtractionPipelineState;
}): JSX.Element {
  return (
    <ExtractionDialog
      entityNoun="персонажей"
      entityProfileNoun="персонажа"
      isBusy={isBusy}
      onCandidateSelectionChange={onCandidateSelectionChange}
      onClose={onClose}
      onContinue={onContinue}
      onCreateSelected={onCreateSelected}
      onProfileSelectionChange={onProfileSelectionChange}
      state={state}
      title="Создание персонажей из черновика"
      titleId="character-extraction-title"
    />
  );
}

function ExtractionDialog({
  entityNoun,
  entityProfileNoun,
  isBusy,
  onCandidateSelectionChange,
  onClose,
  onContinue,
  onCreateSelected,
  onProfileSelectionChange,
  state,
  title,
  titleId,
}: {
  readonly entityNoun: string;
  readonly entityProfileNoun: string;
  readonly isBusy: boolean;
  readonly onCandidateSelectionChange: (candidateId: string, selected: boolean) => void;
  readonly onClose: () => void;
  readonly onContinue: () => void;
  readonly onCreateSelected: () => void;
  readonly onProfileSelectionChange: (candidateId: string, selected: boolean) => void;
  readonly state: CharacterExtractionPipelineState;
  readonly title: string;
  readonly titleId: string;
}): JSX.Element {
  const closeDisabled = state.stage === 'finding' || state.stage === 'expanding';

  return (
    <ModalBackdrop>
      <ModalDialog className={styles.extractionDialog} labelledBy={titleId}>
        <ModalHeader
          closeLabel="Закрыть"
          onClose={closeDisabled ? () => undefined : onClose}
          title={title}
          titleId={titleId}
        />
        <ModalBody className={styles.extractionBody}>{renderExtractionBody()}</ModalBody>
        <ModalFooter>
          <Button disabled={closeDisabled || isBusy} onClick={onClose} variant="ghost">
            Закрыть
          </Button>
          {state.stage === 'selecting' ? (
            <Button
              disabled={state.selectedIds.length === 0 || isBusy}
              onClick={onContinue}
              variant="primary"
            >
              Продолжить с выбранными
            </Button>
          ) : null}
          {state.stage === 'review' ? (
            <Button
              disabled={state.selectedIds.length === 0 || isBusy}
              onClick={onCreateSelected}
              variant="primary"
            >
              Добавить выбранных
            </Button>
          ) : null}
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );

  function renderExtractionBody(): JSX.Element {
    switch (state.stage) {
      case 'finding':
        return (
          <div className={styles.extractionProgress} role="status">
            <h3>Поиск кандидатов</h3>
            <p>{state.message}</p>
          </div>
        );
      case 'selecting':
        return (
          <>
            <div className={styles.extractionProgress}>
              <h3>Выбор кандидатов</h3>
              <p>Оставьте только те, кому нужен отдельный профиль {entityProfileNoun}.</p>
            </div>
            <div className={styles.extractionList}>
              {state.candidates.map((candidate) => (
                <label className={styles.extractionChoice} key={candidate.id}>
                  <input
                    aria-label={`Добавить ${candidate.label}`}
                    checked={state.selectedIds.includes(candidate.id)}
                    onChange={(event) =>
                      onCandidateSelectionChange(candidate.id, event.currentTarget.checked)
                    }
                    type="checkbox"
                  />
                  <span>
                    <strong>{candidate.label}</strong>
                    <small>{candidate.evidence}</small>
                  </span>
                </label>
              ))}
            </div>
          </>
        );
      case 'expanding':
        return (
          <div className={styles.extractionProgress} role="status">
            <h3>Профилирование</h3>
            <p>
              {state.currentLabel}: {state.done + 1} из {state.total}
            </p>
          </div>
        );
      case 'review':
        return (
          <>
            <div className={styles.extractionProgress}>
              <h3>Проверка перед добавлением</h3>
              <p>
                Финальный список выбранных {entityNoun} после творческого профиля и строгой
                нормализации.
              </p>
            </div>
            <div className={styles.extractionList}>
              {state.profiles.map((profile) => (
                <label className={styles.extractionChoice} key={profile.candidateId}>
                  <input
                    aria-label={`Добавить карточку ${profile.label}`}
                    checked={state.selectedIds.includes(profile.candidateId)}
                    onChange={(event) =>
                      onProfileSelectionChange(profile.candidateId, event.currentTarget.checked)
                    }
                    type="checkbox"
                  />
                  <span>
                    <strong>{profile.label}</strong>
                    <small>{profile.summary}</small>
                  </span>
                </label>
              ))}
            </div>
          </>
        );
      case 'error':
        return (
          <div className={styles.extractionProgress} role="alert">
            <h3>Не удалось завершить пайплайн</h3>
            <p>{state.message}</p>
          </div>
        );
    }
  }
}

function StoryNodeInspector({
  node,
  onCharacterOpen,
  onClose,
  onDraftOpen,
  onGroupOpen,
  onLocationOpen,
}: {
  readonly node: StoryMapNode;
  readonly onCharacterOpen: (characterId: string) => void;
  readonly onClose: () => void;
  readonly onDraftOpen: () => void;
  readonly onGroupOpen: (groupId: string) => void;
  readonly onLocationOpen: (locationId: string) => void;
}): JSX.Element {
  const openNode =
    node.id === 'story-draft'
      ? onDraftOpen
      : node.layerId === 'characters'
        ? () => onCharacterOpen(node.id)
        : node.layerId === 'groups'
          ? () => onGroupOpen(node.id)
          : node.layerId === 'locations'
            ? () => onLocationOpen(node.id)
            : undefined;

  return (
    <aside aria-label="Быстрый просмотр ноды" className={styles.nodeInspector} role="complementary">
      <header className={styles.inspectorHeader}>
        <div className={styles.inspectorTitle}>
          <span className={styles.kicker}>{node.typeLabel}</span>
          <h2>{node.title}</h2>
        </div>
        <IconButton label="Закрыть быстрый просмотр" onClick={onClose}>
          <X size={17} aria-hidden="true" />
        </IconButton>
      </header>
      <div className={styles.inspectorTabs} role="tablist" aria-label="Режим быстрого просмотра">
        <button aria-selected="true" role="tab" type="button">
          Сводка
        </button>
        <button aria-selected="false" role="tab" type="button">
          AI
        </button>
        <button aria-selected="false" role="tab" type="button">
          Тулы
        </button>
      </div>
      <div className={styles.inspectorBody}>
        <section className={styles.inspectorBlock}>
          <h3>Сводка</h3>
          <p>{node.summary}</p>
        </section>
        <section className={styles.inspectorBlock}>
          <h3>Что известно</h3>
          <p>{node.detail}</p>
        </section>
        <section className={styles.inspectorBlock}>
          <h3>Следующее действие</h3>
          <p>Открыть отдельный экран сущности и доработать поля вместе с AI ассистентом.</p>
        </section>
      </div>
      <footer className={styles.inspectorActions}>
        <Button disabled={openNode === undefined} onClick={openNode} variant="primary">
          {node.openLabel}
        </Button>
        <Button disabled>Спросить AI по этой ноде</Button>
      </footer>
    </aside>
  );
}

function StoryLayerToolsSidebar({
  actionStatus,
  canCreateEntity,
  canExtractCharacters,
  canExtractGroups,
  canExtractLocations,
  canOpenProfileFields,
  createEntityLabel,
  isCreatingEntity,
  isExtractingCharacters,
  isExtractingGroups,
  isExtractingLocations,
  layer,
  mode,
  onCreateCharactersFromDraft,
  onCreateEntity,
  onCreateGroupsFromDraft,
  onCreateLocationsFromDraft,
  onClose,
  onModeChange,
  onProfileFieldsOpen,
  profileFieldsLabel,
}: {
  readonly actionStatus: StoryLayerActionStatus | null;
  readonly canCreateEntity: boolean;
  readonly canExtractCharacters: boolean;
  readonly canExtractGroups: boolean;
  readonly canExtractLocations: boolean;
  readonly canOpenProfileFields: boolean;
  readonly createEntityLabel: string;
  readonly isCreatingEntity: boolean;
  readonly isExtractingCharacters: boolean;
  readonly isExtractingGroups: boolean;
  readonly isExtractingLocations: boolean;
  readonly layer: StoryHubLayer;
  readonly mode: StoryLayerSidebarMode;
  readonly onCreateCharactersFromDraft: () => void;
  readonly onCreateEntity: () => void;
  readonly onCreateGroupsFromDraft: () => void;
  readonly onCreateLocationsFromDraft: () => void;
  readonly onClose: () => void;
  readonly onModeChange: (mode: StoryLayerSidebarMode) => void;
  readonly onProfileFieldsOpen: () => void;
  readonly profileFieldsLabel: string;
}): JSX.Element {
  const isToolsMode = mode === 'tools';

  return (
    <aside aria-label="Инструменты слоя" className={styles.nodeInspector} role="complementary">
      <header className={styles.inspectorHeader}>
        <div className={styles.inspectorTitle}>
          <span className={styles.kicker}>слой карты</span>
          <h2>{layer.label}</h2>
        </div>
        <IconButton label="Закрыть инструменты слоя" onClick={onClose}>
          <X size={17} aria-hidden="true" />
        </IconButton>
      </header>
      <div className={styles.inspectorTabs} role="tablist" aria-label="Режим инструментов слоя">
        <button aria-selected="false" role="tab" type="button">
          Сводка
        </button>
        <button
          aria-selected={mode === 'assistant'}
          onClick={() => onModeChange('assistant')}
          role="tab"
          type="button"
        >
          AI
        </button>
        <button
          aria-selected={mode === 'tools'}
          onClick={() => onModeChange('tools')}
          role="tab"
          type="button"
        >
          Тулы
        </button>
      </div>
      <div className={styles.inspectorBody}>
        <section className={styles.inspectorBlock}>
          <h3>{mode === 'assistant' ? 'AI по слою' : 'Тулы слоя'}</h3>
          <p>{layer.summary}</p>
        </section>
        {isToolsMode ? (
          <>
            <section className={styles.inspectorBlock}>
              <h3>Схема сущностей</h3>
              <p>
                Поля профиля управляют тем, какие свойства есть у сущностей этого слоя и что AI
                может заполнять.
              </p>
              <Button disabled={!canOpenProfileFields} onClick={onProfileFieldsOpen}>
                <SlidersHorizontal size={16} aria-hidden="true" />
                {profileFieldsLabel}
              </Button>
            </section>
            <section className={styles.inspectorBlock}>
              <h3>Создание</h3>
              <p>
                Создает пустую сущность в активном слое, чтобы потом открыть ее экран настройки.
              </p>
              <Button disabled={!canCreateEntity || isCreatingEntity} onClick={onCreateEntity}>
                <Plus size={16} aria-hidden="true" />
                {isCreatingEntity ? 'Создаю...' : createEntityLabel}
              </Button>
            </section>
            {canExtractCharacters ? (
              <section className={styles.inspectorBlock}>
                <h3>Черновик</h3>
                <p>
                  AI-тул слоя: модель читает черновик, возвращает JSON tool-call, а найденные
                  персонажи создаются в кодексе.
                </p>
                <Button
                  disabled={isExtractingCharacters}
                  onClick={onCreateCharactersFromDraft}
                  variant="primary"
                >
                  <WandSparkles size={16} aria-hidden="true" />
                  {isExtractingCharacters ? 'Создаю...' : 'Создать персонажей из черновика'}
                </Button>
              </section>
            ) : null}
            {canExtractGroups ? (
              <section className={styles.inspectorBlock}>
                <h3>Черновик</h3>
                <p>
                  AI-тул слоя: модель читает черновик, валидирует коллективные сущности и создает
                  выбранные группы в кодексе.
                </p>
                <Button
                  disabled={isExtractingGroups}
                  onClick={onCreateGroupsFromDraft}
                  variant="primary"
                >
                  <WandSparkles size={16} aria-hidden="true" />
                  {isExtractingGroups ? 'Создаю...' : 'Создать группы из черновика'}
                </Button>
              </section>
            ) : null}
            {canExtractLocations ? (
              <section className={styles.inspectorBlock}>
                <h3>Черновик</h3>
                <p>
                  AI-тул слоя: модель читает черновик, возвращает JSON tool-call, а найденные
                  локации создаются в кодексе после выбора.
                </p>
                <Button
                  disabled={isExtractingLocations}
                  onClick={onCreateLocationsFromDraft}
                  variant="primary"
                >
                  <WandSparkles size={16} aria-hidden="true" />
                  {isExtractingLocations ? 'Создаю...' : 'Создать локации из черновика'}
                </Button>
              </section>
            ) : null}
          </>
        ) : (
          <section className={styles.inspectorBlock}>
            <h3>AI по слою</h3>
            <p>
              Здесь будет чат и инструменты, которые работают со всеми сущностями активного слоя, а
              не с отдельной нодой.
            </p>
          </section>
        )}
      </div>
      <footer className={styles.inspectorActions}>
        {actionStatus ? (
          <StatusChip dotLabel={actionStatus.message} tone={actionStatus.tone}>
            {actionStatus.message}
          </StatusChip>
        ) : null}
      </footer>
    </aside>
  );
}

function StoryFlowGroupFrame({ data }: NodeProps<StoryFlowGroupNode>): JSX.Element {
  return (
    <div
      aria-hidden="true"
      className={styles.mapGroup}
      data-active-layer={data.isActiveLayer}
      data-layer={data.layerId}
      data-map-height={data.size.height}
      data-map-width={data.size.width}
      data-map-x={data.position.x}
      data-map-y={data.position.y}
      data-testid={`story-hub-group-${data.layerId}`}
      style={data.layerId === 'groups' ? storyGroupLayerFrameStyle : undefined}
    >
      <NodeResizer
        handleClassName={styles.mapGroupResizeHandle ?? ''}
        isVisible={data.isActiveLayer}
        lineClassName={styles.mapGroupResizeLine ?? ''}
        minHeight={data.minSize.height}
        minWidth={data.minSize.width}
      />
      <div className={styles.mapGroupHeader}>
        <span style={data.layerId === 'groups' ? storyGroupLayerHeaderStyle : undefined}>
          {data.title}
        </span>
        <small>{data.summary}</small>
      </div>
    </div>
  );
}

function StoryFlowNodeCard({ data }: NodeProps<StoryFlowMapNode>): JSX.Element {
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }

    event.preventDefault();
    data.onSelect(data.id);
  }

  return (
    <div
      aria-label={data.title}
      className={styles.mapNode}
      data-active-layer={data.isActiveLayer}
      data-map-x={data.position.x}
      data-map-y={data.position.y}
      data-selected={data.isSelected}
      data-tone={data.tone}
      onClick={(event) => {
        event.stopPropagation();
        data.onSelect(data.id);
      }}
      onKeyDown={handleKeyDown}
      role="button"
      style={data.tone === 'group' ? storyGroupNodeStyle : undefined}
      tabIndex={0}
    >
      <Handle
        className={styles.nodeHandle}
        isConnectable={false}
        position={Position.Left}
        type="target"
      />
      <Handle
        className={styles.nodeHandle}
        isConnectable={false}
        position={Position.Right}
        type="source"
      />
      <span
        className={styles.nodeType}
        style={data.tone === 'group' ? storyGroupNodeTypeStyle : undefined}
      >
        {data.typeLabel}
      </span>
      <strong>{data.title}</strong>
      <span>{data.summary}</span>
    </div>
  );
}

function StoryFlowEdgeLine({
  data,
  id,
  markerEnd,
  sourcePosition,
  sourceX,
  sourceY,
  style,
  targetPosition,
  targetX,
  targetY,
}: EdgeProps<StoryFlowEdge>): JSX.Element {
  const [edgePath] = getBezierPath({
    sourcePosition,
    sourceX,
    sourceY,
    targetPosition,
    targetX,
    targetY,
  });

  return (
    <>
      <BaseEdge
        className={flowEdgeClassName(data?.tone ?? 'accent')}
        id={id}
        path={edgePath}
        {...(markerEnd ? { markerEnd } : {})}
        {...(style ? { style } : {})}
      />
    </>
  );
}

function createFlowEdgeLabels({
  edges,
  nodes,
}: {
  readonly edges: readonly StoryMapEdge[];
  readonly nodes: readonly StoryFlowNode[];
}): readonly StoryFlowEdgeLabel[] {
  const nodeCentersById = createStoryFlowNodeCenters(nodes);

  return edges.flatMap((edge): readonly StoryFlowEdgeLabel[] => {
    const source = nodeCentersById.get(edge.from);
    const target = nodeCentersById.get(edge.to);

    if (!source || !target) {
      return [];
    }

    return [
      {
        id: edge.id,
        label: edge.label,
        tone: edge.tone,
        x: (source.x + target.x) / 2,
        y: (source.y + target.y) / 2,
      },
    ];
  });
}

function createStoryFlowNodeCenters(
  nodes: readonly StoryFlowNode[],
): Map<string, { readonly x: number; readonly y: number }> {
  const groupPositions = new Map(
    nodes.filter(isStoryFlowGroupNode).map((node) => [node.id, node.position] as const),
  );
  const centers = new Map<string, { readonly x: number; readonly y: number }>();

  nodes.filter(isStoryFlowMapNode).forEach((node) => {
    const parentPosition = node.parentId ? groupPositions.get(node.parentId) : undefined;
    const offsetX = parentPosition?.x ?? 0;
    const offsetY = parentPosition?.y ?? 0;

    centers.set(node.id, {
      x: offsetX + node.position.x + storyFlowNodeSize.width / 2,
      y: offsetY + node.position.y + storyFlowNodeSize.height / 2,
    });
  });

  return centers;
}

function createStoryMapNodes({
  entities,
  storySetup,
}: {
  readonly entities: readonly StoryCodexEntity[];
  readonly storySetup: StorySetup;
}): readonly StoryMapNode[] {
  const layerIndexes = new Map<StoryHubLayerId, number>();
  const draftNode = createDraftStoryMapNode({ layerIndexes, storySetup });
  const entityNodes = entities.map((entity) => createEntityStoryMapNode(entity, layerIndexes));

  return draftNode ? [draftNode, ...entityNodes] : entityNodes;
}

function createDraftStoryMapNode({
  layerIndexes,
  storySetup,
}: {
  readonly layerIndexes: Map<StoryHubLayerId, number>;
  readonly storySetup: StorySetup;
}): StoryMapNode | null {
  const draftText = normalizeInlineText(storySetup.draftMarkdown);

  if (draftText.length === 0) {
    return null;
  }

  return {
    detail: 'Источник текущей карты. Полное редактирование живет в отдельном экране черновика.',
    id: 'story-draft',
    layerId: 'memory',
    openLabel: 'Открыть черновик',
    position: takeStoryMapNodePosition('memory', layerIndexes),
    summary: 'Черновик заполнен. Полное редактирование в отдельном экране.',
    title: 'Черновик',
    tone: 'draft',
    typeLabel: 'источник',
  };
}

function createEntityStoryMapNode(
  entity: StoryCodexEntity,
  layerIndexes: Map<StoryHubLayerId, number>,
): StoryMapNode {
  const layerId = getStoryEntityLayerId(entity.kindId);
  const attributes = toRecord(entity.attributes);
  const summary =
    normalizeInlineText(entity.summary) ||
    getFirstRecordText(attributes, [
      'description',
      'publicDescription',
      'role',
      'members_summary',
      'dynamics',
      'notes',
    ]) ||
    'Сводка пока не заполнена.';
  const detail =
    getFirstRecordText(attributes, [
      'description',
      'extras',
      'members_summary',
      'dynamics',
      'rules',
      'conflicts',
      'relations_summary',
      'notes',
      'role',
    ]) || summary;

  return {
    detail,
    id: entity.id,
    layerId,
    openLabel: getStoryEntityOpenLabel(entity.kindId),
    position: takeStoryMapNodePosition(layerId, layerIndexes),
    summary: truncateStoryMapText(summary, 120),
    title: entity.label,
    tone: getStoryEntityTone(entity.kindId),
    typeLabel: getStoryEntityTypeLabel(entity.kindId),
  };
}

function createStoryMapEdges({
  nodes,
  relations,
}: {
  readonly nodes: readonly StoryMapNode[];
  readonly relations: readonly StoryCodexRelation[];
}): readonly StoryMapEdge[] {
  const nodeIds = new Set(nodes.map((node) => node.id));

  return relations
    .filter(
      (relation) =>
        relation.status === 'active' &&
        nodeIds.has(relation.sourceEntityId) &&
        nodeIds.has(relation.targetEntityId),
    )
    .map((relation) => ({
      from: relation.sourceEntityId,
      id: relation.id,
      label: relation.relationType,
      to: relation.targetEntityId,
      tone: getStoryRelationTone(relation),
    }));
}

function takeStoryMapNodePosition(
  layerId: StoryHubLayerId,
  layerIndexes: Map<StoryHubLayerId, number>,
): StoryMapNode['position'] {
  const index = layerIndexes.get(layerId) ?? 0;
  layerIndexes.set(layerId, index + 1);

  return createStoryMapNodePosition(layerId, index);
}

function createStoryMapNodePosition(
  layerId: StoryHubLayerId,
  index: number,
): StoryMapNode['position'] {
  const columns = layerId === 'memory' ? 3 : 2;
  const column = index % columns;
  const row = Math.floor(index / columns);
  const columnGap = layerId === 'memory' ? 380 : 320;
  const rowGap = layerId === 'memory' ? 126 : 146;

  return {
    x: 70 + column * columnGap,
    y: 82 + row * rowGap,
  };
}

function getStoryEntityLayerId(kindId: StoryCodexEntity['kindId']): StoryHubLayerId {
  if (kindId === 'character') {
    return 'characters';
  }

  if (kindId === 'faction') {
    return 'groups';
  }

  if (kindId === 'location') {
    return 'locations';
  }

  return 'memory';
}

function getStoryLayerProfileKindId(layerId: StoryHubLayerId): StoryLayerProfileKindId | null {
  if (layerId === 'characters') {
    return 'character';
  }

  if (layerId === 'groups') {
    return 'faction';
  }

  if (layerId === 'locations') {
    return 'location';
  }

  return null;
}

function getStoryLayerProfileFieldsLabel(layerId: StoryHubLayerId): string {
  switch (layerId) {
    case 'characters':
      return 'Настроить поля персонажей';
    case 'groups':
      return 'Настроить поля групп';
    case 'locations':
      return 'Настроить поля локаций';
    default:
      return 'Настроить поля слоя';
  }
}

function getStoryLayerCreateEntityLabel(layerId: StoryHubLayerId): string {
  switch (layerId) {
    case 'characters':
      return 'Создать персонажа';
    case 'groups':
      return 'Создать группу';
    case 'locations':
      return 'Создать локацию';
    default:
      return 'Создать сущность';
  }
}

function createDefaultStoryEntityLabel(
  kindId: StoryLayerProfileKindId,
  entities: readonly StoryCodexEntity[],
): string {
  if (kindId === 'faction') {
    const existingLabels = new Set(
      entities
        .filter((entity) => entity.kindId === kindId)
        .map((entity) => normalizeComparableText(entity.label)),
    );
    let nextIndex = 1;

    while (existingLabels.has(normalizeComparableText(`Группа ${nextIndex}`))) {
      nextIndex += 1;
    }

    return `Группа ${nextIndex}`;
  }

  const baseLabel = kindId === 'character' ? 'Новый персонаж' : 'Новая локация';
  const existingLabels = new Set(
    entities
      .filter((entity) => entity.kindId === kindId)
      .map((entity) => normalizeComparableText(entity.label)),
  );

  if (!existingLabels.has(normalizeComparableText(baseLabel))) {
    return baseLabel;
  }

  let nextIndex = 2;

  while (existingLabels.has(normalizeComparableText(`${baseLabel} ${nextIndex}`))) {
    nextIndex += 1;
  }

  return `${baseLabel} ${nextIndex}`;
}

function getStoryEntityTone(kindId: StoryCodexEntity['kindId']): StoryMapNode['tone'] {
  if (kindId === 'character') {
    return 'character';
  }

  if (kindId === 'faction') {
    return 'group';
  }

  if (kindId === 'location') {
    return 'location';
  }

  return 'memory';
}

function getStoryEntityOpenLabel(kindId: StoryCodexEntity['kindId']): string {
  if (kindId === 'character') {
    return 'Открыть экран персонажа';
  }

  if (kindId === 'faction') {
    return 'Открыть экран группы';
  }

  if (kindId === 'location') {
    return 'Открыть экран локации';
  }

  return 'Открыть экран сущности';
}

function getStoryEntityTypeLabel(kindId: StoryCodexEntity['kindId']): string {
  switch (kindId) {
    case 'character':
      return 'персонаж';
    case 'faction':
      return 'группа';
    case 'item':
      return 'предмет';
    case 'location':
      return 'локация';
    case 'magic-system':
      return 'магия';
    case 'quest':
      return 'линия';
    case 'rule':
      return 'правило';
    case 'species':
      return 'вид';
    default:
      return 'сущность';
  }
}

function getStoryRelationTone(relation: StoryCodexRelation): StoryMapEdge['tone'] {
  if (relation.strength < 0) {
    return 'warning';
  }

  return relation.strength === 0 ? 'muted' : 'accent';
}

function createStoryMapSignature(nodes: readonly StoryMapNode[]): string {
  return nodes.map((node) => `${node.id}:${node.layerId}:${node.title}:${node.summary}`).join('|');
}

function getFirstRecordText(record: Record<string, JsonValue>, keys: readonly string[]): string {
  return keys.map((key) => normalizeInlineText(getRecordString(record, key))).find(Boolean) ?? '';
}

function truncateStoryMapText(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength - 1).trimEnd()}…` : value;
}

function normalizeInlineText(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

type CharacterExtractionCandidate = {
  readonly evidence: string;
  readonly id: string;
  readonly label: string;
  readonly name: string;
};

type CharacterExtractionProfile = {
  readonly attributes: Record<string, JsonValue>;
  readonly candidateId: string;
  readonly label: string;
  readonly profileProse: string;
  readonly summary: string;
};

type CharacterCandidateToolCall = {
  readonly candidates: readonly CharacterExtractionCandidate[];
  readonly summary: string;
};
type LocationCandidateToolCall = CharacterCandidateToolCall;
type GroupCandidateToolCall = CharacterCandidateToolCall;

type NormalizedCharacterProfile = {
  readonly attributes: Record<string, JsonValue>;
  readonly label: string;
  readonly summary: string;
};

type ExtractedCharacter = {
  readonly age: string;
  readonly appearance: string;
  readonly clothing: string;
  readonly extras: string;
  readonly extraAttributes: Record<string, string>;
  readonly fears: string;
  readonly gender: string;
  readonly goals: string;
  readonly label: string;
  readonly manners: string;
  readonly name: string;
  readonly personality: string;
  readonly relationsSummary: string;
  readonly role: string;
  readonly summary: string;
};
type ExtractedLocation = {
  readonly access: string;
  readonly atmosphere: string;
  readonly extras: string;
  readonly extraAttributes: Record<string, string>;
  readonly function: string;
  readonly geography: string;
  readonly inhabitants: string;
  readonly label: string;
  readonly landmarks: string;
  readonly name: string;
  readonly relationsSummary: string;
  readonly rules: string;
  readonly secrets: string;
  readonly summary: string;
  readonly type: string;
  readonly visual: string;
};
type ExtractedGroup = {
  readonly conflicts: string;
  readonly dynamics: string;
  readonly extras: string;
  readonly extraAttributes: Record<string, string>;
  readonly label: string;
  readonly membersSummary: string;
  readonly name: string;
  readonly relationsSummary: string;
  readonly role: string;
  readonly rules: string;
  readonly sourceNodeId: string;
  readonly summary: string;
  readonly type: string;
};

type StoryAssistantRuntimeSettings = ReturnType<typeof buildStoryAssistantRuntimeSettings>;

function createCharacterCandidateSearchSystemPrompt({
  draftMarkdown,
  entities,
  project,
}: {
  readonly draftMarkdown: string;
  readonly entities: readonly StoryCodexEntity[];
  readonly project: StoryProject;
}): string {
  const existingCharacters = formatExistingCharacterNames(entities);

  return [
    'Ты AI-тул слоя персонажей в Story Hub. Это первый проход: широко найти возможных персонажей в черновике.',
    'Не пытайся принять финальное решение о спорных кандидатах: следующий низкотемпературный проход будет валидировать, разделять группы и отбрасывать лишнее.',
    '',
    'Верни только JSON. Не добавляй Markdown, пояснения до JSON или текст после JSON.',
    `Имя tool: ${STORY_CHARACTER_CANDIDATES_TOOL_NAME}`,
    '',
    'Формат ответа:',
    '{',
    `  "tool": "${STORY_CHARACTER_CANDIDATES_TOOL_NAME}",`,
    '  "summary": "коротко что нашел",',
    '  "candidates": [',
    '    {',
    '      "name": "точное имя персонажа из черновика, без изменений",',
    '      "label": "то же самое, что name",',
    '      "evidence": "фрагмент черновика, на котором основан кандидат"',
    '    }',
    '  ]',
    '}',
    '',
    'Правила:',
    '- Не создавай дублей существующих персонажей. Если персонаж уже есть, пропусти его.',
    '- Один кандидат обычно должен быть одним человеком или одним отдельным персонажем, но если сомневаешься, лучше верни сырой спорный кандидат для следующей проверки.',
    '- name и label должны быть точным именем из черновика. Не переименовывай, не сокращай, не меняй пол, не используй клички и уменьшительные формы: Алиса остается Алиса, не Алочка и не Аля.',
    '- label должен совпадать с name. В этом проходе label не является местом для красивой UI-метки, алиаса или варианта имени.',
    '- Нельзя писать в evidence "(в тексте: ...)" для оправдания переименования. Если персонаж в тексте Алиса, то name: "Алиса", label: "Алиса".',
    '- Если evidence выглядит как "Алиса (14 лет) — ...", верни name: "Алиса" и label: "Алиса".',
    '- Старайся разделять групповые записи вроде "Бабушка и Дедушка", но если не уверен в разбиении, верни сырой фрагмент: валидатор исправит.',
    '- Можно возвращать неопределенные роли вроде "староста", "девочка", "сосед", если это отдельный участник истории.',
    '- Используй плоские объекты внутри candidates. Не вкладывай profile, attributes, relations или другие глубокие объекты.',
    '- Если персонажей нет, верни candidates: [].',
    '',
    `Проект: ${project.title}`,
    `Существующие персонажи: ${existingCharacters || 'нет'}`,
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createCharacterCandidateValidationSystemPrompt({
  candidates,
  draftMarkdown,
  entities,
  project,
}: {
  readonly candidates: readonly CharacterExtractionCandidate[];
  readonly draftMarkdown: string;
  readonly entities: readonly StoryCodexEntity[];
  readonly project: StoryProject;
}): string {
  const existingCharacters = formatExistingCharacterNames(entities);

  return [
    'Ты AI-валидатор слоя персонажей в Story Hub. Это второй строгий проход: провалидировать сырой список кандидатов.',
    'Качество важнее скорости и экономии токенов. Семантические решения принимает модель, а не regex в коде.',
    '',
    'Верни только JSON. Не добавляй Markdown, пояснения до JSON или текст после JSON.',
    `Имя tool: ${STORY_CHARACTER_VALIDATE_CANDIDATES_TOOL_NAME}`,
    '',
    'Формат ответа:',
    '{',
    `  "tool": "${STORY_CHARACTER_VALIDATE_CANDIDATES_TOOL_NAME}",`,
    '  "summary": "коротко что исправил",',
    '  "candidates": [',
    '    {',
    '      "name": "точное имя персонажа из черновика",',
    '      "label": "то же самое, что name",',
    '      "evidence": "фрагмент черновика, на котором основан кандидат"',
    '    }',
    '  ]',
    '}',
    '',
    'Правила валидации:',
    '- Проверь сырых кандидатов по черновику, исправь переименования и верни финальный список для пользователя.',
    '- Не создавай дублей существующих персонажей. Если персонаж уже есть, пропусти его.',
    '- Один кандидат = один отдельный персонаж. Группы людей нужно разделить на отдельных персонажей, если это отдельные участники истории.',
    '- "Бабушка и Дедушка" не является одним персонажем: верни отдельно "Бабушка" и "Дедушка", если оба нужны.',
    '- "Паша и Костя", "Тёма, Димка" и похожие списки людей разделяй на отдельные candidates.',
    '- Не переименовывай, не сокращай, не меняй пол, не используй клички и уменьшительные формы: Алиса остается Алиса, не Алочка и не Аля.',
    '- Если сырой name не совпадает с черновиком, верни name из черновика. label должен совпадать с name.',
    '- Не возвращай оценки уверенности, вероятности, баллы или проценты.',
    '- В candidates возвращай только name, label и evidence. Не вкладывай profile, attributes, relations или другие глубокие объекты.',
    '- Если кандидат не является отдельным персонажем, просто не включай его в финальный список.',
    '',
    `Проект: ${project.title}`,
    `Существующие персонажи: ${existingCharacters || 'нет'}`,
    '',
    'Сырые кандидаты первого прохода:',
    formatExtractionCandidatesForPrompt(candidates),
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createCharacterProfileProseSystemPrompt({
  candidate,
  draftMarkdown,
  profileFields,
  project,
}: {
  readonly candidate: CharacterExtractionCandidate | null;
  readonly draftMarkdown: string;
  readonly profileFields: readonly StoryProfileField[];
  readonly project: StoryProject;
}): string {
  return [
    'Ты AI-помощник слоя персонажей в Story Hub. Это второй, творческий проход.',
    'Сейчас нужно составить цельный профиль одного персонажа в прозе на основании черновика и схемы полей.',
    '',
    'Не возвращай JSON в этом проходе. Пиши обычный текст, который потом будет нормализован отдельным строгим проходом.',
    'Можно аккуратно додумывать недостающие детали, если они не противоречат черновику и помогают карточке персонажа.',
    '',
    `Проект: ${project.title}`,
    `Персонаж: ${candidate === null ? 'первый выбранный кандидат' : candidate.name}`,
    `Основание: ${candidate === null ? 'нет' : candidate.evidence || candidate.label}`,
    '',
    'Поля, которые нужны карточке:',
    formatStoryProfileFieldsForPrompt(profileFields),
    '',
    'Рекомендации:',
    '- Отделяй внешность от возраста: возраст описывается только в поле age.',
    '- Для будущих SD-полей appearance/clothing держи в голове конкретные видимые признаки: цвет глаз, волосы, телосложение, одежда, материалы, состояние вещей, аксессуары.',
    '- Не описывай внешность абстракциями вроде "аккуратная", "собранный взгляд", "выглядит старше возраста"; это плохо работает для визуальной генерации.',
    '- Внутренние черты, цели, страхи и отношения описывай отдельно от визуала.',
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createCharacterProfileNormalizationSystemPrompt({
  candidate,
  profileFields,
  profileProse,
}: {
  readonly candidate: CharacterExtractionCandidate;
  readonly profileFields: readonly StoryProfileField[];
  readonly profileProse: string;
}): string {
  return [
    'Ты AI-тул слоя персонажей в Story Hub. Это третий, строгий проход: нормализовать готовую прозу в плоскую карточку для базы.',
    '',
    'Верни только JSON. Не добавляй Markdown, пояснения до JSON или текст после JSON.',
    `Имя tool: ${STORY_CHARACTER_NORMALIZE_TOOL_NAME}`,
    '',
    'Формат ответа:',
    '{',
    `  "tool": "${STORY_CHARACTER_NORMALIZE_TOOL_NAME}",`,
    '  "summary": "1 фраза для карточки",',
    '  "character": {',
    '    "name": "имя персонажа для нарратива",',
    '    "label": "короткая UI-метка",',
    '    "summary": "1 фраза о роли персонажа",',
    '    "age": "14 лет",',
    '    "gender": "женский",',
    '    "role": "старшая сестра; отличница",',
    '    "appearance": "карие глаза; темные волосы до плеч; тонкие черты лица; худощавая фигура",',
    '    "clothing": "светлая блузка; темная юбка; потертый школьный портфель",',
    '    "personality": "старательная; тревожная; ответственная",',
    '    "manners": "теребит рукав; говорит мягко; избегает прямого спора",',
    '    "goals": "вернуть близость с братом; понять тайну деревни",',
    '    "fears": "быть отвергнутой; навредить семье",',
    '    "relations_summary": "Марк (младший брат; напряжение)",',
    '    "extras": "сдержанные дополнительные заметки"',
    '  }',
    '}',
    '',
    'Правила структуры:',
    '- Не вкладывай profile, attributes, relations, patch или другие глубокие объекты. Допустима глубина только tool -> character -> scalar field.',
    '- Значения полей должны быть строками, числами или короткими списками строк. Если используешь список, он будет превращен в compact tags через "; ".',
    '- Не придумывай нового персонажа: нормализуй только указанного кандидата.',
    '- summary держи короткой, без длинной прозы.',
    '- name - имя персонажа для генерации нарратива. label - UI-метка, обычно такая же, но короткая.',
    '',
    'Правила для SD-видимых полей:',
    '- appearance описывает только тело и лицо: цвет глаз, волосы, кожа, фигура, рост, заметные постоянные приметы.',
    '- clothing описывает только типичный гардероб, цвета, материалы, аксессуары, износ/состояние вещей.',
    '- В appearance нельзя класть возраст, характер, эмоции, социальную роль и оценочные абстракции вроде "аккуратная", "собранный взгляд", "выглядит старше возраста". Возраст храни только в age.',
    '- Если визуальная деталь неизвестна, лучше оставь поле пустым, чем заполняй общей прозой.',
    '',
    'Доступные поля карточки:',
    formatStoryProfileFieldsForPrompt(profileFields),
    '',
    `Кандидат: ${candidate.name}`,
    `Основание: ${candidate.evidence || candidate.label}`,
    '',
    'Профиль в прозе:',
    profileProse,
  ].join('\n');
}

function createLocationCandidateSearchSystemPrompt({
  draftMarkdown,
  entities,
  project,
}: {
  readonly draftMarkdown: string;
  readonly entities: readonly StoryCodexEntity[];
  readonly project: StoryProject;
}): string {
  const existingLocations = formatExistingLocationNames(entities);

  return [
    'Ты AI-тул слоя локаций в Story Hub. Это первый проход: широко найти возможные локации в черновике.',
    'Не пытайся принять финальное решение о спорных местах: следующий низкотемпературный проход будет валидировать, разделять агрегаты и отбрасывать лишнее.',
    '',
    'Верни только JSON. Не добавляй Markdown, пояснения до JSON или текст после JSON.',
    `Имя tool: ${STORY_LOCATION_CANDIDATES_TOOL_NAME}`,
    '',
    'Формат ответа:',
    '{',
    `  "tool": "${STORY_LOCATION_CANDIDATES_TOOL_NAME}",`,
    '  "summary": "коротко что нашел",',
    '  "candidates": [',
    '    {',
    '      "name": "точное название места из черновика, без изменений",',
    '      "label": "то же самое, что name",',
    '      "evidence": "фрагмент черновика, на котором основан кандидат"',
    '    }',
    '  ]',
    '}',
    '',
    'Правила:',
    '- Не создавай дублей существующих локаций. Если локация уже есть, пропусти ее.',
    '- Один кандидат обычно должен быть одним отдельным местом, маршрутом, зданием, территорией или точкой событий, но если сомневаешься, лучше верни сырой спорный кандидат для следующей проверки.',
    '- Извлекай базовые места проживания и регулярного пребывания героев: дом, квартира, база, штаб, школа, магазин, даже если это бытовое название, а не красивый топоним.',
    '- name и label должны быть точным названием из черновика. Не переименовывай и не украшай: Дом бабушки остается Дом бабушки, не Усадьба бабушки.',
    '- label должен совпадать с name. В этом проходе label не является местом для красивой UI-метки, алиаса или варианта названия.',
    '- "Дом бабушки и дедушки" считай одной локацией: это один дом с двумя хозяевами, его нельзя выбрасывать или делить из-за "и".',
    '- Если "и" соединяет владельцев, жителей или родственников внутри одного места, оставь одну локацию.',
    '- Если "и" соединяет два самостоятельных места, раздели их: "Деревня и лес" недопустимо как один кандидат, верни отдельно "Деревня" и "Лес", если оба нужны.',
    '- "Лес и поляна в лесу" тоже не одна локация: верни "Лес" и "Поляна в лесу", если оба места важны.',
    '- Внутри candidates возвращай только name, label и evidence.',
    '- Используй плоские объекты внутри candidates. Не вкладывай profile, attributes, relations или другие глубокие объекты.',
    '- Если локаций нет, верни candidates: [].',
    '',
    `Проект: ${project.title}`,
    `Существующие локации: ${existingLocations || 'нет'}`,
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createLocationCandidateValidationSystemPrompt({
  candidates,
  draftMarkdown,
  entities,
  project,
}: {
  readonly candidates: readonly CharacterExtractionCandidate[];
  readonly draftMarkdown: string;
  readonly entities: readonly StoryCodexEntity[];
  readonly project: StoryProject;
}): string {
  const existingLocations = formatExistingLocationNames(entities);

  return [
    'Ты AI-валидатор слоя локаций в Story Hub. Это второй строгий проход: провалидировать сырой список локаций.',
    'Качество важнее скорости и экономии токенов. Семантические решения принимает модель, а не regex в коде.',
    '',
    'Верни только JSON. Не добавляй Markdown, пояснения до JSON или текст после JSON.',
    `Имя tool: ${STORY_LOCATION_VALIDATE_CANDIDATES_TOOL_NAME}`,
    '',
    'Формат ответа:',
    '{',
    `  "tool": "${STORY_LOCATION_VALIDATE_CANDIDATES_TOOL_NAME}",`,
    '  "summary": "коротко что исправил",',
    '  "candidates": [',
    '    {',
    '      "name": "точное название локации из черновика",',
    '      "label": "то же самое, что name",',
    '      "evidence": "фрагмент черновика, на котором основан кандидат"',
    '    }',
    '  ]',
    '}',
    '',
    'Правила валидации:',
    '- Проверь сырых кандидатов по черновику, исправь переименования и верни финальный список для пользователя.',
    '- Не создавай дублей существующих локаций. Если локация уже есть, пропусти ее.',
    '- Один кандидат = одно отдельное место, маршрут, здание, территория или точка событий.',
    '- Извлекай базовые места проживания и регулярного пребывания героев: дом, квартира, база, штаб, школа, магазин, даже если это бытовое название, а не красивый топоним.',
    '- Не переименовывай и не украшай: Дом бабушки остается Дом бабушки, не Усадьба бабушки. Если сырой name не совпадает с черновиком, верни name из черновика.',
    '- label должен совпадать с name.',
    '- "Дом бабушки и дедушки" - одна локация: это один дом с двумя хозяевами, его нельзя выбрасывать или делить из-за "и".',
    '- Если "и" соединяет владельцев, жителей или родственников внутри одного места, оставь одну локацию.',
    '- Если "и" соединяет два самостоятельных места, раздели их: "Деревня и лес" не одна локация, верни отдельно "Деревня" и "Лес", если оба нужны.',
    '- "Лес и поляна в лесу" тоже не одна локация: верни "Лес" и "Поляна в лесу", если оба места важны.',
    '- Не возвращай оценки уверенности, вероятности, баллы или проценты.',
    '- В candidates возвращай только name, label и evidence. Не вкладывай profile, attributes, relations или другие глубокие объекты.',
    '- Если кандидат не является отдельной локацией, просто не включай его в финальный список.',
    '',
    `Проект: ${project.title}`,
    `Существующие локации: ${existingLocations || 'нет'}`,
    '',
    'Сырые кандидаты первого прохода:',
    formatExtractionCandidatesForPrompt(candidates),
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createLocationProfileProseSystemPrompt({
  candidate,
  draftMarkdown,
  profileFields,
  project,
}: {
  readonly candidate: CharacterExtractionCandidate | null;
  readonly draftMarkdown: string;
  readonly profileFields: readonly StoryProfileField[];
  readonly project: StoryProject;
}): string {
  return [
    'Ты AI-помощник слоя локаций в Story Hub. Это второй, творческий проход.',
    'Сейчас нужно составить цельный профиль одной локации в прозе на основании черновика и схемы полей.',
    '',
    'Не возвращай JSON в этом проходе. Пиши обычный текст, который потом будет нормализован отдельным строгим проходом.',
    'Можно аккуратно додумывать недостающие детали, если они не противоречат черновику и помогают карточке локации.',
    '',
    `Проект: ${project.title}`,
    `Локация: ${candidate === null ? 'первая выбранная локация' : candidate.name}`,
    `Основание: ${candidate === null ? 'нет' : candidate.evidence || candidate.label}`,
    '',
    'Поля, которые нужны карточке:',
    formatStoryProfileFieldsForPrompt(profileFields, 'location'),
    '',
    'Рекомендации:',
    '- Отделяй видимое от функции: visual описывает только то, что можно увидеть или изобразить.',
    '- Для будущих SD-полей visual держи в голове конкретные признаки: материалы, форма, освещение, окружение, погода, состояние, заметные объекты.',
    '- Не описывай visual абстракциями вроде "уютное", "таинственное", "важное место"; это плохо работает для визуальной генерации. Атмосферу клади отдельно.',
    '- function, secrets, rules и relations_summary описывай отдельно от визуала.',
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createLocationProfileNormalizationSystemPrompt({
  candidate,
  profileFields,
  profileProse,
}: {
  readonly candidate: CharacterExtractionCandidate;
  readonly profileFields: readonly StoryProfileField[];
  readonly profileProse: string;
}): string {
  return [
    'Ты AI-тул слоя локаций в Story Hub. Это третий, строгий проход: нормализовать готовую прозу в плоскую карточку для базы.',
    '',
    'Верни только JSON. Не добавляй Markdown, пояснения до JSON или текст после JSON.',
    `Имя tool: ${STORY_LOCATION_NORMALIZE_TOOL_NAME}`,
    '',
    'Формат ответа:',
    '{',
    `  "tool": "${STORY_LOCATION_NORMALIZE_TOOL_NAME}",`,
    '  "summary": "1 фраза для карточки",',
    '  "location": {',
    '    "name": "название локации для нарратива",',
    '    "label": "короткая UI-метка",',
    '    "summary": "1 фраза о роли места",',
    '    "type": "дом; семейная база; деревенская локация",',
    '    "visual": "старый деревянный дом; широкая веранда; занавески в окнах; заросший сад",',
    '    "atmosphere": "летнее тепло; скрытая тревога",',
    '    "function": "стартовая база; место семейных разговоров",',
    '    "geography": "на краю деревни; тропа к реке",',
    '    "landmarks": "колодец; яблони; подпол",',
    '    "access": "дети могут ходить свободно; взрослые ограничивают подпол",',
    '    "inhabitants": "бабушка; дедушка; гости на лето",',
    '    "secrets": "старый ключ; следы деревенского ритуала",',
    '    "rules": "после заката не ходить к лесу",',
    '    "relations_summary": "Река (маршрут прогулок); Деревня (социальный центр)",',
    '    "extras": "сдержанные дополнительные заметки"',
    '  }',
    '}',
    '',
    'Правила структуры:',
    '- Не вкладывай arguments, profile, attributes, patch или другие глубокие объекты. Допустима глубина только tool -> location -> scalar field.',
    '- Значения полей должны быть строками, числами или короткими списками строк. Если используешь список, он будет превращен в compact tags через "; ".',
    '- Не придумывай новую локацию: нормализуй только указанного кандидата.',
    '- summary держи короткой, без длинной прозы.',
    '- name - название локации для генерации нарратива. label - UI-метка, обычно такая же, но короткая.',
    '',
    'Правила для SD-видимого поля:',
    '- visual описывает только видимые признаки места: материалы, форму, освещение, окружение, погоду, состояние, заметные объекты.',
    '- В visual нельзя класть функцию, сюжетную роль, атмосферу, оценочные абстракции и секреты без видимого проявления.',
    '- Если визуальная деталь неизвестна, лучше оставь поле пустым, чем заполняй общей прозой.',
    '',
    'Доступные поля карточки:',
    formatStoryProfileFieldsForPrompt(profileFields, 'location'),
    '',
    `Кандидат: ${candidate.name}`,
    `Основание: ${candidate.evidence || candidate.label}`,
    '',
    'Профиль в прозе:',
    profileProse,
  ].join('\n');
}

function createGroupCandidateSearchSystemPrompt({
  draftMarkdown,
  entities,
  project,
}: {
  readonly draftMarkdown: string;
  readonly entities: readonly StoryCodexEntity[];
  readonly project: StoryProject;
}): string {
  const existingGroups = formatExistingGroupNames(entities);

  return [
    'Твоя задача - извлечь из черновика интерактивной истории возможные социальные группы людей.',
    'Это первый, черновой проход. Не ограничивай себя слишком строго: финальная проверка будет отдельным проходом.',
    'Сейчас важно не пропустить группы, которые логически важны для истории, конфликта, быта, социальной среды или будущих сцен.',
    'Следуй не только буквальному тексту, но и логике истории в нем.',
    '',
    'Не возвращай JSON. Верни структурированный текст, удобный для последующего строгого форматирования.',
    '',
    'Формат ответа:',
    '- Название или рабочее название группы',
    '  Почему это группа: коротко объясни коллективную роль.',
    '  Основание: фрагмент черновика или логика истории.',
    '  Явность: названа прямо / выведена из логики текста / спорный кандидат.',
    '',
    'Правила:',
    '- Не создавай дублей существующих групп. Если группа уже есть, пропусти ее.',
    '- Группа не является одиночным персонажем. Не возвращай одного человека как группу.',
    '- Если группа названа в черновике явно, сохраняй формулировку из черновика.',
    '- Если явного названия нет, дай короткое нейтральное рабочее название по смыслу текста.',
    '- Не украшай, не переименовывай в фракционный стиль, не меняй род и не придумывай пафосные названия.',
    '- Семья, компания друзей, жители места, дети, взрослые, местные, родня, класс, клуб, организация, круг общения или другой коллективный актор - хорошие кандидаты.',
    '- Групповое упоминание вроде "Тёма и Димка" является группой только если черновик показывает их как повторяющуюся коллективную единицу, а не просто пару для будущих relations.',
    '- Не создавай группы только потому, что в строке есть "и", запятая или список имен. Решение должно быть семантическим.',
    '- Спорные, но логически полезные группы лучше включить и пометить как спорные: следующий проход отфильтрует лишнее.',
    '- Не описывай профиль группы подробно. Сейчас нужен только список возможных кандидатов и основания.',
    '',
    `Проект: ${project.title}`,
    `Существующие группы: ${existingGroups || 'нет'}`,
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createGroupCandidateValidationSystemPrompt({
  draftMarkdown,
  entities,
  project,
  scoutText,
}: {
  readonly draftMarkdown: string;
  readonly entities: readonly StoryCodexEntity[];
  readonly project: StoryProject;
  readonly scoutText: string;
}): string {
  const existingGroups = formatExistingGroupNames(entities);

  return [
    'Ты строгий валидатор и JSON-formatter для извлечения социальных групп из черновика истории.',
    'Это второй проход: на входе есть свободный текст первого прохода и полный черновик.',
    'Качество важнее скорости и экономии токенов. Семантические решения принимает модель, а не regex в коде.',
    '',
    'Верни только JSON. Не добавляй Markdown, пояснения до JSON или текст после JSON.',
    `Имя tool: ${STORY_GROUP_VALIDATE_CANDIDATES_TOOL_NAME}`,
    '',
    'Формат ответа:',
    '{',
    `  "tool": "${STORY_GROUP_VALIDATE_CANDIDATES_TOOL_NAME}",`,
    '  "summary": "коротко что исправил",',
    '  "candidates": [',
    '    {',
    '      "name": "точное название группы из черновика",',
    '      "label": "то же самое, что name",',
    '      "evidence": "фрагмент черновика, на котором основан кандидат"',
    '    }',
    '  ]',
    '}',
    '',
    'Правила валидации:',
    '- Проверь текстовые кандидаты первого прохода по черновику, исправь переименования и верни финальный список для пользователя.',
    '- Если первый проход пропустил очевидную социальную группу из черновика, можно добавить ее в финальный список.',
    '- Не создавай дублей существующих групп. Если группа уже есть, пропусти ее.',
    '- Группа не является одиночным персонажем. Одиночных людей не включай.',
    '- Устойчивые коллективы включай: семья, компания друзей, класс, жители дома или деревни, клуб, команда, кружок, организация, рабочее место, институция.',
    '- Групповое упоминание вроде "Тёма и Димка" оставляй группой только если это повторяющаяся коллективная единица с общей ролью или динамикой.',
    '- Если "Тёма и Димка" просто перечисляет участников сцены или пару отношений, не включай это как группу: relations появятся позже отдельной работой.',
    '- Не переименовывай и не украшай. Если сырой name не совпадает с черновиком, верни name из черновика. label должен совпадать с name.',
    '- Не возвращай оценки уверенности, вероятности, баллы или проценты.',
    '- В candidates возвращай только name, label и evidence. Не вкладывай profile, attributes, relations или другие глубокие объекты.',
    '- Если кандидат не является отдельной группой, просто не включай его в финальный список.',
    '',
    `Проект: ${project.title}`,
    `Существующие группы: ${existingGroups || 'нет'}`,
    '',
    'Текстовый результат первого прохода:',
    scoutText.trim() || 'Первый проход не вернул текстовых кандидатов.',
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createGroupProfileProseSystemPrompt({
  candidate,
  draftMarkdown,
  profileFields,
  project,
}: {
  readonly candidate: CharacterExtractionCandidate | null;
  readonly draftMarkdown: string;
  readonly profileFields: readonly StoryProfileField[];
  readonly project: StoryProject;
}): string {
  return [
    'Ты AI-помощник слоя групп в Story Hub. Это третий, творческий проход.',
    'Сейчас нужно составить цельный профиль одной группы в прозе на основании черновика и схемы полей.',
    '',
    'Не возвращай JSON в этом проходе. Пиши обычный текст, который потом будет нормализован отдельным строгим проходом.',
    'Можно аккуратно додумывать недостающие детали, если они не противоречат черновику и помогают карточке группы.',
    '',
    `Проект: ${project.title}`,
    `Группа: ${candidate === null ? 'первая выбранная группа' : candidate.name}`,
    `Основание: ${candidate === null ? 'нет' : candidate.evidence || candidate.label}`,
    '',
    'Поля, которые нужны карточке:',
    formatStoryProfileFieldsForPrompt(profileFields, 'faction'),
    '',
    'Рекомендации:',
    '- Группа не один человек: описывай коллективную роль, состав, внутреннюю динамику, правила, конфликты и связи.',
    '- Не превращай группу в relations. Если важна пара отношений без устойчивой коллективной роли, держи это вне профиля группы.',
    '- Сохраняй название из черновика и не делай группу более официальной, чем она есть в тексте.',
    '- relations_summary может кратко упоминать персонажей, локации, сцены и другие группы, но не создает отдельный relation layer.',
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createGroupProfileNormalizationSystemPrompt({
  candidate,
  profileFields,
  profileProse,
}: {
  readonly candidate: CharacterExtractionCandidate;
  readonly profileFields: readonly StoryProfileField[];
  readonly profileProse: string;
}): string {
  return [
    'Ты AI-тул слоя групп в Story Hub. Это четвертый, строгий проход: нормализовать готовую прозу в плоскую карточку для базы.',
    '',
    'Верни только JSON. Не добавляй Markdown, пояснения до JSON или текст после JSON.',
    `Имя tool: ${STORY_GROUP_NORMALIZE_TOOL_NAME}`,
    '',
    'Формат ответа:',
    '{',
    `  "tool": "${STORY_GROUP_NORMALIZE_TOOL_NAME}",`,
    '  "summary": "1 фраза для карточки",',
    '  "group": {',
    `    "name": ${JSON.stringify(candidate.name)},`,
    `    "label": ${JSON.stringify(candidate.name)},`,
    `    "sourceNodeId": "${candidate.id}",`,
    '    "summary": "1 фраза о роли группы",',
    '    "type": "семья; компания друзей; институция",',
    '    "members_summary": "кто входит в группу, компактно",',
    '    "role": "зачем группа важна истории",',
    '    "dynamics": "внутреннее настроение, иерархия, союзы, давление",',
    '    "rules": "явные и негласные правила",',
    '    "conflicts": "напряжения и нерешенные проблемы",',
    '    "relations_summary": "связи с персонажами, локациями, сценами и другими группами",',
    '    "extras": "сдержанные дополнительные заметки"',
    '  }',
    '}',
    '',
    'Правила структуры:',
    '- Не вкладывай arguments, profile, attributes, patch, relations или другие глубокие объекты. Допустима глубина только tool -> group -> scalar field.',
    '- Значения полей должны быть строками, числами или короткими списками строк. Если используешь список, он будет превращен в compact tags через "; ".',
    '- Не придумывай новую группу: нормализуй только указанного кандидата.',
    '- summary держи короткой, без длинной прозы.',
    `- name и label должны быть ровно ${JSON.stringify(candidate.name)}. Не сокращай, не переименовывай, не делай UI-алиас: приложение само решит отображение.`,
    '- sourceNodeId должен быть ровно sourceNodeId из примера, без изменений.',
    '- В JSON не возвращай storyGroupProfileVersion и profileStatus: приложение добавит системные поля само.',
    '',
    'Доступные поля карточки:',
    formatStoryProfileFieldsForPrompt(profileFields, 'faction'),
    '',
    `Кандидат: ${candidate.name}`,
    `Основание: ${candidate.evidence || candidate.label}`,
    '',
    'Профиль в прозе:',
    profileProse,
  ].join('\n');
}

function createLowPrecisionRuntimeSettings(
  baseSettings: StoryAssistantRuntimeSettings,
): StoryAssistantRuntimeSettings {
  if (baseSettings === undefined) {
    return undefined;
  }

  return {
    ...baseSettings,
    maxTokens: baseSettings.maxTokens ?? 3072,
    temperature: 0.2,
    topP: Math.min(baseSettings.topP ?? 0.9, 0.9),
  };
}

function createCreativeRuntimeSettings(
  baseSettings: StoryAssistantRuntimeSettings,
): StoryAssistantRuntimeSettings {
  if (baseSettings === undefined) {
    return undefined;
  }

  return {
    ...baseSettings,
    frequencyPenalty: baseSettings.frequencyPenalty ?? 0.25,
    maxTokens: baseSettings.maxTokens ?? 4096,
    presencePenalty: baseSettings.presencePenalty ?? 0.45,
    repeatPenalty: baseSettings.repeatPenalty ?? 1.08,
    temperature: 0.9,
    topK: baseSettings.topK ?? 90,
    topP: 0.97,
  };
}

function formatExistingCharacterNames(entities: readonly StoryCodexEntity[]): string {
  return entities
    .filter((entity) => entity.kindId === 'character')
    .map((entity) => {
      const attributes = toRecord(entity.attributes);
      const name = getRecordString(attributes, 'name');

      return [entity.label, name].filter(Boolean).join(' / ');
    })
    .filter(Boolean)
    .join('; ');
}

function formatExistingLocationNames(entities: readonly StoryCodexEntity[]): string {
  return entities
    .filter((entity) => entity.kindId === 'location')
    .map((entity) => {
      const attributes = toRecord(entity.attributes);
      const name = getRecordString(attributes, 'name');

      return [entity.label, name].filter(Boolean).join(' / ');
    })
    .filter(Boolean)
    .join('; ');
}

function formatExistingGroupNames(entities: readonly StoryCodexEntity[]): string {
  return entities
    .filter((entity) => entity.kindId === 'faction')
    .map((entity) => {
      const attributes = toRecord(entity.attributes);
      const name = getRecordString(attributes, 'name');

      return [entity.label, name].filter(Boolean).join(' / ');
    })
    .filter(Boolean)
    .join('; ');
}

function formatExtractionCandidatesForPrompt(
  candidates: readonly CharacterExtractionCandidate[],
): string {
  if (candidates.length === 0) {
    return 'нет';
  }

  return candidates
    .map((candidate, index) =>
      [
        `${index + 1}. name: ${candidate.name}`,
        `label: ${candidate.label}`,
        `evidence: ${candidate.evidence || 'нет'}`,
      ].join('; '),
    )
    .join('\n');
}

function formatStoryProfileFieldsForPrompt(
  fields: readonly StoryProfileField[],
  kindId: StoryLayerProfileKindId = 'character',
): string {
  const activeFields = [...fields]
    .filter((field) => field.isEnabled)
    .sort(
      (left, right) => left.sortOrder - right.sortOrder || left.label.localeCompare(right.label),
    );

  if (activeFields.length === 0) {
    if (kindId === 'faction') {
      return [
        '- name (Название): название группы для нарратива.',
        '- type (Тип): семья, компания друзей, клуб, институция или иной тип.',
        '- members_summary (Участники): кто входит в группу, компактно.',
        '- role (Роль): зачем группа важна истории.',
      ].join('\n');
    }

    if (kindId === 'location') {
      return [
        '- name (Название): название локации для нарратива.',
        '- type (Тип): компактные теги типа места.',
        '- visual (Визуал): SD-friendly видимые признаки места.',
      ].join('\n');
    }

    return [
      '- name (Имя): имя персонажа для нарратива.',
      '- age (Возраст): возраст отдельно от внешности.',
      '- gender (Пол): пол/гендер.',
    ].join('\n');
  }

  return activeFields
    .map((field) => {
      const details = [
        `key=${field.key}`,
        `label=${field.label}`,
        `type=${field.fieldType}`,
        `format=${field.valueFormat}`,
        field.isRequired ? 'required=true' : 'required=false',
        field.promptHint ? `hint=${field.promptHint}` : '',
        field.description ? `description=${field.description}` : '',
      ]
        .filter(Boolean)
        .join('; ');

      return `- ${details}`;
    })
    .join('\n');
}

async function ensureStoryLayerAssistantSession({
  layerId,
  projectId,
  sessions,
  sessionKind,
  sessionTitle,
  systemPrompt,
}: {
  readonly layerId: StoryHubLayerId;
  readonly projectId: string;
  readonly sessions: readonly StoryLayerAssistantSession[];
  readonly sessionKind: string;
  readonly sessionTitle: string;
  readonly systemPrompt: string;
}): Promise<StoryLayerAssistantSession> {
  const existingSession = findStoryLayerAssistantSession(sessions, { layerId, sessionKind });

  if (existingSession !== null) {
    return existingSession;
  }

  return await window.infinity.sessions.create({
    projectId,
    title: sessionTitle,
    settings: {
      createdBy: 'story-hub',
      prompts: {
        systemPrompt,
      },
      settingsVersion: 1,
      storyLayerAssistant: {
        kind: sessionKind,
        layerId,
        version: 1,
      },
    },
  });
}

function findStoryLayerAssistantSession(
  sessions: readonly StoryLayerAssistantSession[],
  {
    layerId,
    sessionKind,
  }: {
    readonly layerId: StoryHubLayerId;
    readonly sessionKind: string;
  },
): StoryLayerAssistantSession | null {
  return (
    sessions.find((session) => {
      const settings = toRecord(session.settings);
      const marker = toRecord(settings.storyLayerAssistant);

      return (
        getRecordString(marker, 'kind') === sessionKind &&
        getRecordString(marker, 'layerId') === layerId
      );
    }) ?? null
  );
}

function parseCharacterCandidateToolCall(
  content: string,
  expectedToolName = STORY_CHARACTER_CANDIDATES_TOOL_NAME,
): CharacterCandidateToolCall | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readCharacterCandidateToolCall(parsed, expectedToolName);

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

function readCharacterCandidateToolCall(
  value: unknown,
  expectedToolName = STORY_CHARACTER_CANDIDATES_TOOL_NAME,
): CharacterCandidateToolCall | null {
  const toolCallValue = readExpectedToolCallRecord(value, expectedToolName);

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const candidatesValue = Array.isArray(argumentsValue.candidates)
    ? argumentsValue.candidates
    : Array.isArray(argumentsValue.characters)
      ? argumentsValue.characters
      : Array.isArray(argumentsValue.items)
        ? argumentsValue.items
        : [];
  const extractionCandidates = candidatesValue
    .map(readCharacterExtractionCandidate)
    .filter((candidate): candidate is CharacterExtractionCandidate => candidate !== null)
    .slice(0, 12);

  return {
    candidates: extractionCandidates,
    summary: readString(argumentsValue.summary) ?? 'AI предложил персонажей.',
  };
}

function readCharacterExtractionCandidate(
  value: unknown,
  index: number,
): CharacterExtractionCandidate | null {
  if (!isUnknownRecord(value)) {
    return null;
  }

  const rawName = normalizeInlineText(
    readScalarString(value.name) ?? readScalarString(value.label) ?? '',
  );
  const rawLabel = normalizeInlineText(readScalarString(value.label) ?? rawName);
  const evidence = normalizeInlineText(
    readScalarString(value.evidence) ?? readScalarString(value.reason) ?? '',
  );
  const name = rawName;
  const label = rawLabel;

  if (name.length === 0 || label.length === 0) {
    return null;
  }

  return {
    evidence,
    id: createCharacterCandidateId(name, label, index),
    label,
    name,
  };
}

function parseCharacterProfileNormalizationToolCall(
  content: string,
  profileFields: readonly StoryProfileField[],
): NormalizedCharacterProfile | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readCharacterProfileNormalizationToolCall(parsed, profileFields);

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

function readCharacterProfileNormalizationToolCall(
  value: unknown,
  profileFields: readonly StoryProfileField[],
): NormalizedCharacterProfile | null {
  const toolCallValue = readExpectedToolCallRecord(value, STORY_CHARACTER_NORMALIZE_TOOL_NAME);

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const characterValue = isUnknownRecord(argumentsValue.character)
    ? argumentsValue.character
    : isUnknownRecord(argumentsValue.entity)
      ? argumentsValue.entity
      : argumentsValue;
  const character = readExtractedCharacter(characterValue, profileFields);

  if (character === null) {
    return null;
  }

  return {
    attributes: createExtractedCharacterAttributes(character, profileFields),
    label: normalizeInlineText(character.label),
    summary:
      normalizeInlineText(character.summary) ||
      truncateStoryMapText(
        normalizeInlineText(character.role || character.personality || character.extras),
        260,
      ) ||
      'Кандидат из черновика.',
  };
}

function readExtractedCharacter(
  value: unknown,
  profileFields: readonly StoryProfileField[],
): ExtractedCharacter | null {
  if (!isUnknownRecord(value)) {
    return null;
  }

  const name = readScalarString(value.name) ?? readScalarString(value.label) ?? '';
  const label = readScalarString(value.label) ?? name;

  if (name.trim().length === 0 || label.trim().length === 0) {
    return null;
  }

  const age = readScalarString(value.age) ?? '';

  const character: ExtractedCharacter = {
    age,
    appearance: stripAgeFromVisualTags(readScalarString(value.appearance) ?? '', age),
    clothing: readScalarString(value.clothing) ?? '',
    extras: readScalarString(value.extras) ?? '',
    extraAttributes: {},
    fears: readScalarString(value.fears) ?? '',
    gender: readScalarString(value.gender) ?? '',
    goals: readScalarString(value.goals) ?? '',
    label,
    manners: readScalarString(value.manners) ?? '',
    name,
    personality: readScalarString(value.personality) ?? '',
    relationsSummary:
      readScalarString(value.relations_summary) ?? readScalarString(value.relationsSummary) ?? '',
    role: readScalarString(value.role) ?? '',
    summary: readScalarString(value.summary) ?? readScalarString(value.description) ?? '',
  };

  for (const field of profileFields) {
    if (field.storagePath !== `attributes.${field.key}` || isExtractedCharacterKey(field.key)) {
      continue;
    }

    const fieldValue = readScalarString(value[field.key]);

    if (fieldValue !== null) {
      character.extraAttributes[field.key] = fieldValue;
    }
  }

  return character;
}

function createCharacterCandidatesFromToolCall(
  toolCall: CharacterCandidateToolCall,
  entities: readonly StoryCodexEntity[],
): readonly CharacterExtractionCandidate[] {
  const existingNames = new Set(
    entities
      .filter((entity) => entity.kindId === 'character')
      .flatMap((entity) => {
        const attributes = toRecord(entity.attributes);

        return [entity.label, getRecordString(attributes, 'name')];
      })
      .filter(Boolean)
      .map(normalizeComparableText),
  );
  const extractedNames = new Set(existingNames);
  const candidates: CharacterExtractionCandidate[] = [];

  for (const candidate of toolCall.candidates) {
    const label = normalizeInlineText(candidate.label);
    const name = normalizeInlineText(candidate.name);
    const comparableLabel = normalizeComparableText(label);
    const comparableName = normalizeComparableText(name);

    if (
      label.length === 0 ||
      name.length === 0 ||
      extractedNames.has(comparableLabel) ||
      extractedNames.has(comparableName)
    ) {
      continue;
    }

    extractedNames.add(comparableLabel);
    extractedNames.add(comparableName);
    candidates.push({
      ...candidate,
      label,
      name,
    });
  }

  return candidates;
}

function parseLocationCandidateToolCall(
  content: string,
  expectedToolName = STORY_LOCATION_CANDIDATES_TOOL_NAME,
): LocationCandidateToolCall | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readLocationCandidateToolCall(parsed, expectedToolName);

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

function readLocationCandidateToolCall(
  value: unknown,
  expectedToolName = STORY_LOCATION_CANDIDATES_TOOL_NAME,
): LocationCandidateToolCall | null {
  const toolCallValue = readExpectedToolCallRecord(value, expectedToolName);

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const candidatesValue = Array.isArray(argumentsValue.candidates)
    ? argumentsValue.candidates
    : Array.isArray(argumentsValue.locations)
      ? argumentsValue.locations
      : Array.isArray(argumentsValue.items)
        ? argumentsValue.items
        : [];
  const extractionCandidates = candidatesValue
    .map(readLocationExtractionCandidate)
    .filter((candidate): candidate is CharacterExtractionCandidate => candidate !== null)
    .slice(0, 16);

  return {
    candidates: extractionCandidates,
    summary: readString(argumentsValue.summary) ?? 'AI предложил локации.',
  };
}

function readLocationExtractionCandidate(
  value: unknown,
  index: number,
): CharacterExtractionCandidate | null {
  if (!isUnknownRecord(value)) {
    return null;
  }

  const rawName = normalizeInlineText(
    readScalarString(value.name) ?? readScalarString(value.label) ?? '',
  );
  const rawLabel = normalizeInlineText(readScalarString(value.label) ?? rawName);
  const evidence = normalizeInlineText(
    readScalarString(value.evidence) ?? readScalarString(value.reason) ?? '',
  );
  const name = rawName;
  const label = rawLabel;

  if (name.length === 0 || label.length === 0) {
    return null;
  }

  return {
    evidence,
    id: createCharacterCandidateId(name, label, index),
    label,
    name,
  };
}

function createLocationCandidatesFromToolCall(
  toolCall: LocationCandidateToolCall,
  entities: readonly StoryCodexEntity[],
): readonly CharacterExtractionCandidate[] {
  const existingNames = new Set(
    entities
      .filter((entity) => entity.kindId === 'location')
      .flatMap((entity) => {
        const attributes = toRecord(entity.attributes);

        return [entity.label, getRecordString(attributes, 'name')];
      })
      .filter(Boolean)
      .map(normalizeComparableText),
  );
  const extractedNames = new Set(existingNames);
  const candidates: CharacterExtractionCandidate[] = [];

  for (const candidate of toolCall.candidates) {
    const label = normalizeInlineText(candidate.label);
    const name = normalizeInlineText(candidate.name);
    const comparableLabel = normalizeComparableText(label);
    const comparableName = normalizeComparableText(name);

    if (
      label.length === 0 ||
      name.length === 0 ||
      extractedNames.has(comparableLabel) ||
      extractedNames.has(comparableName)
    ) {
      continue;
    }

    extractedNames.add(comparableLabel);
    extractedNames.add(comparableName);
    candidates.push({
      ...candidate,
      label,
      name,
    });
  }

  return candidates;
}

function parseGroupCandidateToolCall(
  content: string,
  expectedToolName = STORY_GROUP_CANDIDATES_TOOL_NAME,
): GroupCandidateToolCall | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readGroupCandidateToolCall(parsed, expectedToolName);

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

function readGroupCandidateToolCall(
  value: unknown,
  expectedToolName = STORY_GROUP_CANDIDATES_TOOL_NAME,
): GroupCandidateToolCall | null {
  const toolCallValue = readExpectedToolCallRecord(value, expectedToolName);

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const candidatesValue = Array.isArray(argumentsValue.candidates)
    ? argumentsValue.candidates
    : Array.isArray(argumentsValue.groups)
      ? argumentsValue.groups
      : Array.isArray(argumentsValue.factions)
        ? argumentsValue.factions
        : Array.isArray(argumentsValue.items)
          ? argumentsValue.items
          : [];
  const extractionCandidates = candidatesValue
    .map(readGroupExtractionCandidate)
    .filter((candidate): candidate is CharacterExtractionCandidate => candidate !== null)
    .slice(0, 16);

  return {
    candidates: extractionCandidates,
    summary: readString(argumentsValue.summary) ?? 'AI предложил группы.',
  };
}

function readGroupExtractionCandidate(
  value: unknown,
  index: number,
): CharacterExtractionCandidate | null {
  if (!isUnknownRecord(value)) {
    return null;
  }

  const rawName = normalizeInlineText(
    readScalarString(value.name) ?? readScalarString(value.label) ?? '',
  );
  const rawLabel = normalizeInlineText(readScalarString(value.label) ?? rawName);
  const evidence = normalizeInlineText(
    readScalarString(value.evidence) ?? readScalarString(value.reason) ?? '',
  );
  const name = rawName;
  const label = rawLabel;

  if (name.length === 0 || label.length === 0) {
    return null;
  }

  return {
    evidence,
    id: createCharacterCandidateId(name, label, index),
    label,
    name,
  };
}

function createGroupCandidatesFromToolCall(
  toolCall: GroupCandidateToolCall,
  entities: readonly StoryCodexEntity[],
): readonly CharacterExtractionCandidate[] {
  const existingNames = new Set(
    entities
      .filter((entity) => entity.kindId === 'faction')
      .flatMap((entity) => {
        const attributes = toRecord(entity.attributes);

        return [entity.label, getRecordString(attributes, 'name')];
      })
      .filter(Boolean)
      .map(normalizeComparableText),
  );
  const extractedNames = new Set(existingNames);
  const candidates: CharacterExtractionCandidate[] = [];

  for (const candidate of toolCall.candidates) {
    const label = normalizeInlineText(candidate.label);
    const name = normalizeInlineText(candidate.name);
    const comparableLabel = normalizeComparableText(label);
    const comparableName = normalizeComparableText(name);

    if (
      label.length === 0 ||
      name.length === 0 ||
      extractedNames.has(comparableLabel) ||
      extractedNames.has(comparableName)
    ) {
      continue;
    }

    extractedNames.add(comparableLabel);
    extractedNames.add(comparableName);
    candidates.push({
      ...candidate,
      label,
      name,
    });
  }

  return candidates;
}

function parseLocationProfileNormalizationToolCall(
  content: string,
  profileFields: readonly StoryProfileField[],
): NormalizedCharacterProfile | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readLocationProfileNormalizationToolCall(parsed, profileFields);

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

function readLocationProfileNormalizationToolCall(
  value: unknown,
  profileFields: readonly StoryProfileField[],
): NormalizedCharacterProfile | null {
  const toolCallValue = readExpectedToolCallRecord(value, STORY_LOCATION_NORMALIZE_TOOL_NAME);

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const locationValue = isUnknownRecord(argumentsValue.location)
    ? argumentsValue.location
    : isUnknownRecord(argumentsValue.entity)
      ? argumentsValue.entity
      : argumentsValue;
  const location = readExtractedLocation(locationValue, profileFields);

  if (location === null) {
    return null;
  }

  return {
    attributes: createExtractedLocationAttributes(location, profileFields),
    label: normalizeInlineText(location.label),
    summary:
      normalizeInlineText(location.summary) ||
      truncateStoryMapText(
        normalizeInlineText(location.function || location.atmosphere || location.extras),
        260,
      ) ||
      'Локация из черновика.',
  };
}

function readExtractedLocation(
  value: unknown,
  profileFields: readonly StoryProfileField[],
): ExtractedLocation | null {
  if (!isUnknownRecord(value)) {
    return null;
  }

  const name = readScalarString(value.name) ?? readScalarString(value.label) ?? '';
  const label = readScalarString(value.label) ?? name;

  if (name.trim().length === 0 || label.trim().length === 0) {
    return null;
  }

  const location: ExtractedLocation = {
    access: readScalarString(value.access) ?? '',
    atmosphere: readScalarString(value.atmosphere) ?? '',
    extras: readScalarString(value.extras) ?? '',
    extraAttributes: {},
    function: readScalarString(value.function) ?? readScalarString(value.role) ?? '',
    geography: readScalarString(value.geography) ?? '',
    inhabitants: readScalarString(value.inhabitants) ?? '',
    label,
    landmarks: readScalarString(value.landmarks) ?? '',
    name,
    relationsSummary:
      readScalarString(value.relations_summary) ?? readScalarString(value.relationsSummary) ?? '',
    rules: readScalarString(value.rules) ?? '',
    secrets: readScalarString(value.secrets) ?? '',
    summary: readScalarString(value.summary) ?? readScalarString(value.description) ?? '',
    type: readScalarString(value.type) ?? '',
    visual: readScalarString(value.visual) ?? readScalarString(value.appearance) ?? '',
  };

  for (const field of profileFields) {
    if (field.storagePath !== `attributes.${field.key}` || isExtractedLocationKey(field.key)) {
      continue;
    }

    const fieldValue = readScalarString(value[field.key]);

    if (fieldValue !== null) {
      location.extraAttributes[field.key] = fieldValue;
    }
  }

  return location;
}

function parseGroupProfileNormalizationToolCall(
  content: string,
  profileFields: readonly StoryProfileField[],
  fallbackSourceNodeId: string,
  fallbackName: string,
): NormalizedCharacterProfile | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readGroupProfileNormalizationToolCall(
      parsed,
      profileFields,
      fallbackSourceNodeId,
      fallbackName,
    );

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

function readGroupProfileNormalizationToolCall(
  value: unknown,
  profileFields: readonly StoryProfileField[],
  fallbackSourceNodeId: string,
  fallbackName: string,
): NormalizedCharacterProfile | null {
  const toolCallValue = readExpectedToolCallRecord(value, STORY_GROUP_NORMALIZE_TOOL_NAME);

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const groupValue = isUnknownRecord(argumentsValue.group)
    ? argumentsValue.group
    : isUnknownRecord(argumentsValue.faction)
      ? argumentsValue.faction
      : isUnknownRecord(argumentsValue.entity)
        ? argumentsValue.entity
        : argumentsValue;
  const group = readExtractedGroup(groupValue, profileFields, fallbackSourceNodeId, fallbackName);

  if (group === null) {
    return null;
  }

  return {
    attributes: createExtractedGroupAttributes(group, profileFields),
    label: normalizeInlineText(group.label),
    summary:
      normalizeInlineText(group.summary) ||
      truncateStoryMapText(
        normalizeInlineText(group.role || group.dynamics || group.membersSummary || group.extras),
        260,
      ) ||
      'Группа из черновика.',
  };
}

function readExtractedGroup(
  value: unknown,
  profileFields: readonly StoryProfileField[],
  fallbackSourceNodeId: string,
  fallbackName: string,
): ExtractedGroup | null {
  if (!isUnknownRecord(value)) {
    return null;
  }

  const modelName = readScalarString(value.name) ?? readScalarString(value.label) ?? '';
  const name = normalizeInlineText(fallbackName) || modelName;
  const label = name;

  if (name.trim().length === 0) {
    return null;
  }

  const sourceNodeId = normalizeInlineText(fallbackSourceNodeId);
  const group: ExtractedGroup = {
    conflicts: readScalarString(value.conflicts) ?? '',
    dynamics: readScalarString(value.dynamics) ?? '',
    extras: readScalarString(value.extras) ?? '',
    extraAttributes: {},
    label,
    membersSummary:
      readScalarString(value.members_summary) ?? readScalarString(value.membersSummary) ?? '',
    name,
    relationsSummary:
      readScalarString(value.relations_summary) ?? readScalarString(value.relationsSummary) ?? '',
    role: readScalarString(value.role) ?? readScalarString(value.function) ?? '',
    rules: readScalarString(value.rules) ?? '',
    sourceNodeId: sourceNodeId || fallbackSourceNodeId,
    summary: readScalarString(value.summary) ?? readScalarString(value.description) ?? '',
    type: readScalarString(value.type) ?? '',
  };

  for (const field of profileFields) {
    if (field.storagePath !== `attributes.${field.key}` || isExtractedGroupKey(field.key)) {
      continue;
    }

    const fieldValue = readScalarString(value[field.key]);

    if (fieldValue !== null) {
      group.extraAttributes[field.key] = fieldValue;
    }
  }

  return group;
}

function updateSelectedIds(
  currentIds: readonly string[],
  id: string,
  selected: boolean,
): readonly string[] {
  if (selected) {
    return currentIds.includes(id) ? currentIds : [...currentIds, id];
  }

  return currentIds.filter((currentId) => currentId !== id);
}

function createExtractedCharacterAttributes(
  character: ExtractedCharacter,
  profileFields: readonly StoryProfileField[],
): Record<string, JsonValue> {
  const attributes: Record<string, JsonValue> = {
    name: normalizeInlineText(character.name),
    profileStatus: 'candidate',
  };
  const enabledAttributeKeys = new Set(
    profileFields
      .filter((field) => field.isEnabled && field.storagePath === `attributes.${field.key}`)
      .map((field) => field.key),
  );
  const fieldEnabled = (key: string): boolean =>
    profileFields.length === 0 || enabledAttributeKeys.has(key);

  if (fieldEnabled('age')) addStringAttribute(attributes, 'age', character.age);
  if (fieldEnabled('gender')) addStringAttribute(attributes, 'gender', character.gender);
  if (fieldEnabled('role')) addStringAttribute(attributes, 'role', character.role);
  if (fieldEnabled('appearance'))
    addStringAttribute(attributes, 'appearance', character.appearance);
  if (fieldEnabled('clothing')) addStringAttribute(attributes, 'clothing', character.clothing);
  if (fieldEnabled('personality')) {
    addStringAttribute(attributes, 'personality', character.personality);
  }
  if (fieldEnabled('manners')) addStringAttribute(attributes, 'manners', character.manners);
  if (fieldEnabled('goals')) addStringAttribute(attributes, 'goals', character.goals);
  if (fieldEnabled('fears')) addStringAttribute(attributes, 'fears', character.fears);
  if (fieldEnabled('relations_summary')) {
    addStringAttribute(attributes, 'relations_summary', character.relationsSummary);
  }
  if (fieldEnabled('extras')) addStringAttribute(attributes, 'extras', character.extras);

  for (const [key, value] of Object.entries(character.extraAttributes)) {
    if (fieldEnabled(key)) {
      addStringAttribute(attributes, key, value);
    }
  }

  return attributes;
}

function createExtractedLocationAttributes(
  location: ExtractedLocation,
  profileFields: readonly StoryProfileField[],
): Record<string, JsonValue> {
  const attributes: Record<string, JsonValue> = {
    name: normalizeInlineText(location.name),
    profileStatus: 'candidate',
  };
  const enabledAttributeKeys = new Set(
    profileFields
      .filter((field) => field.isEnabled && field.storagePath === `attributes.${field.key}`)
      .map((field) => field.key),
  );
  const fieldEnabled = (key: string): boolean =>
    profileFields.length === 0 || enabledAttributeKeys.has(key);

  if (fieldEnabled('type')) addStringAttribute(attributes, 'type', location.type);
  if (fieldEnabled('visual')) addStringAttribute(attributes, 'visual', location.visual);
  if (fieldEnabled('atmosphere')) {
    addStringAttribute(attributes, 'atmosphere', location.atmosphere);
  }
  if (fieldEnabled('function')) addStringAttribute(attributes, 'function', location.function);
  if (fieldEnabled('geography')) addStringAttribute(attributes, 'geography', location.geography);
  if (fieldEnabled('landmarks')) addStringAttribute(attributes, 'landmarks', location.landmarks);
  if (fieldEnabled('access')) addStringAttribute(attributes, 'access', location.access);
  if (fieldEnabled('inhabitants')) {
    addStringAttribute(attributes, 'inhabitants', location.inhabitants);
  }
  if (fieldEnabled('secrets')) addStringAttribute(attributes, 'secrets', location.secrets);
  if (fieldEnabled('rules')) addStringAttribute(attributes, 'rules', location.rules);
  if (fieldEnabled('relations_summary')) {
    addStringAttribute(attributes, 'relations_summary', location.relationsSummary);
  }
  if (fieldEnabled('extras')) addStringAttribute(attributes, 'extras', location.extras);

  for (const [key, value] of Object.entries(location.extraAttributes)) {
    if (fieldEnabled(key)) {
      addStringAttribute(attributes, key, value);
    }
  }

  return attributes;
}

function createExtractedGroupAttributes(
  group: ExtractedGroup,
  profileFields: readonly StoryProfileField[],
): Record<string, JsonValue> {
  const attributes: Record<string, JsonValue> = {
    name: normalizeInlineText(group.name),
    profileStatus: 'candidate',
    sourceNodeId: normalizeInlineText(group.sourceNodeId),
    storyGroupProfileVersion: 1,
  };
  const enabledAttributeKeys = new Set(
    profileFields
      .filter((field) => field.isEnabled && field.storagePath === `attributes.${field.key}`)
      .map((field) => field.key),
  );
  const fieldEnabled = (key: string): boolean =>
    profileFields.length === 0 || enabledAttributeKeys.has(key);

  if (fieldEnabled('type')) addStringAttribute(attributes, 'type', group.type);
  if (fieldEnabled('members_summary')) {
    addStringAttribute(attributes, 'members_summary', group.membersSummary);
  }
  if (fieldEnabled('role')) addStringAttribute(attributes, 'role', group.role);
  if (fieldEnabled('dynamics')) addStringAttribute(attributes, 'dynamics', group.dynamics);
  if (fieldEnabled('rules')) addStringAttribute(attributes, 'rules', group.rules);
  if (fieldEnabled('conflicts')) addStringAttribute(attributes, 'conflicts', group.conflicts);
  if (fieldEnabled('relations_summary')) {
    addStringAttribute(attributes, 'relations_summary', group.relationsSummary);
  }
  if (fieldEnabled('extras')) addStringAttribute(attributes, 'extras', group.extras);

  for (const [key, value] of Object.entries(group.extraAttributes)) {
    if (fieldEnabled(key)) {
      addStringAttribute(attributes, key, value);
    }
  }

  return attributes;
}

function addStringAttribute(
  attributes: Record<string, JsonValue>,
  key: string,
  value: string,
): void {
  const normalized = normalizeInlineText(value);

  if (normalized.length > 0) {
    attributes[key] = normalized;
  }
}

function readExpectedToolCallRecord(
  value: unknown,
  expectedToolName: string,
): Record<string, unknown> | null {
  if (!isUnknownRecord(value)) {
    return null;
  }

  const toolName = readString(value.tool) ?? readString(value.name);

  if (toolName === expectedToolName) {
    return value;
  }

  if (isUnknownRecord(value.function)) {
    const functionName = readString(value.function.name);

    if (functionName === expectedToolName) {
      return {
        tool: functionName,
        arguments: value.function.arguments ?? value.arguments ?? value.input ?? value.parameters,
      };
    }
  }

  const wrappedValues = [
    value.tool_call,
    value.toolCall,
    value.call,
    ...(Array.isArray(value.tool_calls) ? value.tool_calls : []),
    ...(Array.isArray(value.toolCalls) ? value.toolCalls : []),
  ];

  for (const wrappedValue of wrappedValues) {
    const toolCallValue = readExpectedToolCallRecord(wrappedValue, expectedToolName);

    if (toolCallValue !== null) {
      return toolCallValue;
    }
  }

  return null;
}

function readToolArguments(value: Record<string, unknown>): Record<string, unknown> {
  const argumentsValue =
    readToolArgumentRecord(value.arguments) ??
    readToolArgumentRecord(value.input) ??
    readToolArgumentRecord(value.parameters);

  if (argumentsValue !== null) {
    return argumentsValue;
  }

  return value;
}

function readToolArgumentRecord(value: unknown): Record<string, unknown> | null {
  if (isUnknownRecord(value)) {
    return value;
  }

  if (typeof value !== 'string') {
    return null;
  }

  const parsed = parseJson(value);

  return isUnknownRecord(parsed) ? parsed : null;
}

function createCharacterCandidateId(name: string, label: string, index: number): string {
  const seed = normalizeComparableText(label || name)
    .replace(/[^\p{L}\p{N}]+/giu, '-')
    .replace(/^-+|-+$/gu, '');

  return `candidate-${index}-${seed || 'character'}`;
}

function isExtractedCharacterKey(value: string): boolean {
  return (
    value === 'age' ||
    value === 'appearance' ||
    value === 'clothing' ||
    value === 'extras' ||
    value === 'extraAttributes' ||
    value === 'fears' ||
    value === 'gender' ||
    value === 'goals' ||
    value === 'label' ||
    value === 'manners' ||
    value === 'name' ||
    value === 'personality' ||
    value === 'relations_summary' ||
    value === 'relationsSummary' ||
    value === 'role' ||
    value === 'summary'
  );
}

function isExtractedLocationKey(value: string): boolean {
  return (
    value === 'access' ||
    value === 'atmosphere' ||
    value === 'extras' ||
    value === 'extraAttributes' ||
    value === 'function' ||
    value === 'geography' ||
    value === 'inhabitants' ||
    value === 'label' ||
    value === 'landmarks' ||
    value === 'name' ||
    value === 'relations_summary' ||
    value === 'relationsSummary' ||
    value === 'rules' ||
    value === 'secrets' ||
    value === 'summary' ||
    value === 'type' ||
    value === 'visual'
  );
}

function isExtractedGroupKey(value: string): boolean {
  return (
    value === 'conflicts' ||
    value === 'dynamics' ||
    value === 'extras' ||
    value === 'extraAttributes' ||
    value === 'label' ||
    value === 'members_summary' ||
    value === 'membersSummary' ||
    value === 'name' ||
    value === 'profileStatus' ||
    value === 'relations_summary' ||
    value === 'relationsSummary' ||
    value === 'role' ||
    value === 'rules' ||
    value === 'sourceNodeId' ||
    value === 'storyGroupProfileVersion' ||
    value === 'summary' ||
    value === 'type'
  );
}

function stripAgeFromVisualTags(value: string, age: string): string {
  const normalizedAge = normalizeComparableText(age);

  return value
    .split(';')
    .map((token) => token.trim())
    .filter((token) => {
      const normalizedToken = normalizeComparableText(token);

      return (
        normalizedToken.length > 0 &&
        normalizedToken !== normalizedAge &&
        !/^(?:около\s+)?\d{1,3}\s*(?:лет|года|год)$/iu.test(normalizedToken)
      );
    })
    .join('; ');
}

function getJsonCandidates(content: string): string[] {
  const trimmed = content.trim();
  const candidates = trimmed.length === 0 ? [] : [trimmed];
  const fencedBlockPattern = /```(?:json)?\s*([\s\S]*?)```/giu;
  let fencedBlock = fencedBlockPattern.exec(content);

  while (fencedBlock !== null) {
    const fencedJson = fencedBlock[1];

    if (fencedJson !== undefined) {
      candidates.push(fencedJson.trim());
    }

    fencedBlock = fencedBlockPattern.exec(content);
  }

  const firstBrace = content.indexOf('{');
  const lastBrace = content.lastIndexOf('}');

  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(content.slice(firstBrace, lastBrace + 1));
  }

  return candidates;
}

function parseJson(candidate: string): unknown {
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

function readString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function readScalarString(value: unknown): string | null {
  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
          ? String(item)
          : '',
      )
      .filter(Boolean)
      .join('; ');
  }

  return null;
}

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeComparableText(value: string): string {
  return normalizeInlineText(value).toLocaleLowerCase('ru-RU');
}

function getRecordString(record: Record<string, JsonValue>, key: string): string {
  const value = record[key];

  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
          ? String(item)
          : '',
      )
      .filter(Boolean)
      .join('; ');
  }

  return '';
}

function toRecord(value: JsonValue | undefined): Record<string, JsonValue> {
  if (!isJsonRecord(value)) {
    return {};
  }

  return { ...value };
}

function isJsonRecord(value: JsonValue | undefined): value is Record<string, JsonValue> {
  return (
    value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value)
  );
}

function createInitialStoryFlowNodes(
  mapNodes: readonly StoryMapNode[],
  canvasLayout?: StoryCanvasLayout,
): StoryFlowNode[] {
  const groupLayouts = createStoryMapGroupLayouts(mapNodes);
  const groupNodes = groupLayouts.map((group): StoryFlowGroupNode => {
    const minSize = getStoryMapGroupMinSize(group.layerId, mapNodes);

    return {
      id: group.id,
      data: {
        ...group,
        isActiveLayer: false,
        minSize,
        size: group.size,
      },
      focusable: false,
      height: group.size.height,
      initialHeight: group.size.height,
      initialWidth: group.size.width,
      position: group.position,
      selectable: false,
      style: {
        height: group.size.height,
        width: group.size.width,
      },
      type: 'storyGroup',
      width: group.size.width,
    };
  });
  const storyNodes = mapNodes.map((node): StoryFlowMapNode => {
    const parentGroup = getStoryMapGroupByLayerId(node.layerId);

    return {
      id: node.id,
      data: {
        ...node,
        isActiveLayer: false,
        isSelected: false,
        onSelect: noopStoryNodeSelect,
      },
      extent: 'parent',
      initialHeight: storyFlowNodeSize.height,
      initialWidth: storyFlowNodeSize.width,
      parentId: parentGroup.id,
      position: node.position,
      style: {
        height: storyFlowNodeSize.height,
        width: storyFlowNodeSize.width,
      },
      type: 'storyNode',
    };
  });

  return applyStoryCanvasLayoutToFlowNodes([...groupNodes, ...storyNodes], canvasLayout);
}

function applyStoryCanvasLayoutToFlowNodes(
  nodes: StoryFlowNode[],
  canvasLayout?: StoryCanvasLayout,
): StoryFlowNode[] {
  if (!canvasLayout) {
    return nodes;
  }

  const groupLayouts = new Map(canvasLayout.groups.map((group) => [group.id, group]));
  const nodeLayouts = new Map(canvasLayout.nodes.map((node) => [node.id, node]));

  return enforceStoryFlowGroupMinSizes(
    nodes.map((node): StoryFlowNode => {
      if (isStoryFlowGroupNode(node)) {
        const savedGroup = groupLayouts.get(node.id);

        if (!savedGroup) {
          return node;
        }

        const currentSize = getStoryFlowGroupNodeSize(node);
        const size = {
          height: savedGroup.size?.height ?? currentSize.height,
          width: savedGroup.size?.width ?? currentSize.width,
        };

        return updateStoryFlowGroupLayoutNode(node, {
          position: savedGroup.position,
          size,
        });
      }

      const savedNode = nodeLayouts.get(node.id);

      if (!savedNode) {
        return node;
      }

      return {
        ...node,
        data: {
          ...node.data,
          position: savedNode.position,
        },
        position: savedNode.position,
      };
    }),
  );
}

function createStoryCanvasLayoutFromFlowNodes(
  nodes: readonly StoryFlowNode[],
): StoryCanvasLayout {
  return {
    version: 1,
    groups: nodes.filter(isStoryFlowGroupNode).map((node) => ({
      id: node.id,
      position: normalizeStoryCanvasPosition(node.position),
      size: normalizeStoryCanvasSize(getStoryFlowGroupNodeSize(node)),
    })),
    nodes: nodes.filter(isStoryFlowMapNode).map((node) => ({
      id: node.id,
      position: normalizeStoryCanvasPosition(node.position),
    })),
  };
}

function enforceStoryFlowGroupMinSizes(nodes: StoryFlowNode[]): StoryFlowNode[] {
  return nodes.map((node): StoryFlowNode => {
    if (!isStoryFlowGroupNode(node)) {
      return {
        ...node,
        data: {
          ...node.data,
          position: node.position,
        },
      };
    }

    const minSize = getStoryFlowGroupMinSizeFromLayout({
      layerId: node.data.layerId,
      nodes,
    });
    const currentSize = getStoryFlowGroupNodeSize(node);
    const size = {
      height: Math.max(currentSize.height, minSize.height),
      width: Math.max(currentSize.width, minSize.width),
    };

    return updateStoryFlowGroupLayoutNode(node, {
      minSize,
      position: node.position,
      size,
    });
  });
}

function updateStoryFlowGroupLayoutNode(
  node: StoryFlowGroupNode,
  layout: {
    readonly minSize?: StoryMapGroup['size'];
    readonly position: StoryMapGroup['position'];
    readonly size: StoryMapGroup['size'];
  },
): StoryFlowGroupNode {
  return {
    ...node,
    data: {
      ...node.data,
      minSize: layout.minSize ?? node.data.minSize,
      position: layout.position,
      size: layout.size,
    },
    height: layout.size.height,
    initialHeight: layout.size.height,
    initialWidth: layout.size.width,
    position: layout.position,
    style: {
      ...node.style,
      height: layout.size.height,
      width: layout.size.width,
    },
    width: layout.size.width,
  };
}

function shouldPersistStoryFlowNodeChanges(changes: readonly NodeChange<StoryFlowNode>[]): boolean {
  return changes.some((change) => change.type === 'position' || change.type === 'dimensions');
}

function normalizeStoryCanvasPosition(position: {
  readonly x: number;
  readonly y: number;
}): StoryCanvasLayout['groups'][number]['position'] {
  return {
    x: roundStoryCanvasNumber(position.x),
    y: roundStoryCanvasNumber(position.y),
  };
}

function normalizeStoryCanvasSize(size: {
  readonly height: number;
  readonly width: number;
}): NonNullable<StoryCanvasLayout['groups'][number]['size']> {
  return {
    height: roundStoryCanvasNumber(size.height),
    width: roundStoryCanvasNumber(size.width),
  };
}

function roundStoryCanvasNumber(value: number): number {
  return Number(value.toFixed(2));
}

function createStoryMapGroupLayouts(mapNodes: readonly StoryMapNode[]): readonly StoryMapGroup[] {
  const sizedGroups = storyMapGroups.map((group): StoryMapGroup => {
    const minSize = getStoryMapGroupMinSize(group.layerId, mapNodes);

    return {
      ...group,
      size: {
        height: Math.max(group.size.height, minSize.height),
        width: Math.max(group.size.width, minSize.width),
      },
    };
  });
  const rawGroupsGroup = getStoryMapGroupLayoutByLayerId(sizedGroups, 'groups');
  const rawCharactersGroup = getStoryMapGroupLayoutByLayerId(sizedGroups, 'characters');
  const rawLocationsGroup = getStoryMapGroupLayoutByLayerId(sizedGroups, 'locations');
  const groupsGroup = rawGroupsGroup;
  const charactersGroup = {
    ...rawCharactersGroup,
    position: {
      ...rawCharactersGroup.position,
      x: Math.max(
        rawCharactersGroup.position.x,
        groupsGroup.position.x + groupsGroup.size.width + storyMapGroupColumnGap,
      ),
      y: groupsGroup.position.y,
    },
  };
  const locationsGroup = {
    ...rawLocationsGroup,
    position: {
      ...rawLocationsGroup.position,
      x: Math.max(
        rawLocationsGroup.position.x,
        charactersGroup.position.x + charactersGroup.size.width + storyMapGroupColumnGap,
      ),
      y: groupsGroup.position.y,
    },
  };
  const lowerGroupY =
    Math.max(
      groupsGroup.position.y + groupsGroup.size.height,
      charactersGroup.position.y + charactersGroup.size.height,
      locationsGroup.position.y + locationsGroup.size.height,
    ) + storyMapGroupRowGap;

  return sizedGroups.map((group): StoryMapGroup => {
    if (group.layerId === 'groups') {
      return groupsGroup;
    }

    if (group.layerId === 'characters') {
      return charactersGroup;
    }

    if (group.layerId === 'locations') {
      return locationsGroup;
    }

    if (group.layerId === 'scenes') {
      return {
        ...group,
        position: {
          ...group.position,
          y: Math.max(group.position.y, lowerGroupY),
        },
      };
    }

    return group;
  });
}

function updateStoryFlowNodeData({
  activeLayerId,
  handleNodeSelect,
  nodes,
  selectedNodeId,
}: {
  readonly activeLayerId: StoryHubLayerId;
  readonly handleNodeSelect: (nodeId: string) => void;
  readonly nodes: readonly StoryFlowNode[];
  readonly selectedNodeId: string | null;
}): StoryFlowNode[] {
  return nodes.map((node): StoryFlowNode => {
    if (isStoryFlowGroupNode(node)) {
      const minSize = getStoryFlowGroupMinSizeFromLayout({
        layerId: node.data.layerId,
        nodes,
      });
      const currentSize = getStoryFlowGroupNodeSize(node);
      const size = {
        height: Math.max(currentSize.height, minSize.height),
        width: Math.max(currentSize.width, minSize.width),
      };

      return {
        ...node,
        data: {
          ...node.data,
          isActiveLayer: activeLayerId === node.data.layerId,
          minSize,
          position: node.position,
          size,
        },
        height: size.height,
        style: {
          ...node.style,
          height: size.height,
          width: size.width,
        },
        width: size.width,
      };
    }

    return {
      ...node,
      data: {
        ...node.data,
        isActiveLayer: activeLayerId === node.data.layerId,
        isSelected: selectedNodeId === node.id,
        onSelect: handleNodeSelect,
        position: node.position,
      },
      zIndex: activeLayerId === node.data.layerId ? 2 : 1,
    };
  });
}

function getStoryMapGroupByLayerId(layerId: StoryHubLayerId): StoryMapGroup {
  return storyMapGroups.find((group) => group.layerId === layerId) ?? storyMapGroups[0]!;
}

function getStoryMapGroupLayoutByLayerId(
  groups: readonly StoryMapGroup[],
  layerId: StoryHubLayerId,
): StoryMapGroup {
  return groups.find((group) => group.layerId === layerId) ?? getStoryMapGroupByLayerId(layerId);
}

function getStoryMapGroupMinSize(
  layerId: StoryHubLayerId,
  mapNodes: readonly StoryMapNode[],
): StoryMapGroup['size'] {
  const groupNodes = mapNodes.filter((node) => node.layerId === layerId);
  const contentBounds = groupNodes.reduce(
    (bounds, node) => ({
      height: Math.max(bounds.height, node.position.y + storyFlowNodeSize.height),
      width: Math.max(bounds.width, node.position.x + storyFlowNodeSize.width),
    }),
    { height: 0, width: 0 },
  );

  return {
    height: Math.max(220, contentBounds.height + 74),
    width: Math.max(420, contentBounds.width + 82),
  };
}

function getStoryFlowGroupMinSizeFromLayout({
  layerId,
  nodes,
}: {
  readonly layerId: StoryHubLayerId;
  readonly nodes: readonly StoryFlowNode[];
}): StoryMapGroup['size'] {
  const contentBounds = nodes.filter(isStoryFlowMapNode).reduce(
    (bounds, node) => {
      if (node.data.layerId !== layerId) {
        return bounds;
      }

      return {
        height: Math.max(bounds.height, node.position.y + storyFlowNodeSize.height),
        width: Math.max(bounds.width, node.position.x + storyFlowNodeSize.width),
      };
    },
    { height: 0, width: 0 },
  );

  return {
    height: Math.max(220, contentBounds.height + 74),
    width: Math.max(420, contentBounds.width + 82),
  };
}

function getStoryFlowGroupNodeSize(node: StoryFlowGroupNode): StoryMapGroup['size'] {
  return {
    height: node.height ?? getNumericCssSize(node.style?.height) ?? node.data.size.height,
    width: node.width ?? getNumericCssSize(node.style?.width) ?? node.data.size.width,
  };
}

function getNumericCssSize(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

function isStoryFlowGroupNode(node: StoryFlowNode): node is StoryFlowGroupNode {
  return node.type === 'storyGroup';
}

function isStoryFlowMapNode(node: StoryFlowNode): node is StoryFlowMapNode {
  return node.type === 'storyNode';
}

function flowEdgeClassName(tone: StoryMapEdge['tone']): string {
  const toneClassName =
    tone === 'warning'
      ? styles.flowEdgeToneWarning
      : tone === 'muted'
        ? styles.flowEdgeToneMuted
        : '';

  return [styles.flowEdge, toneClassName].filter(Boolean).join(' ');
}

function countStoryNodesByLayer(
  layerId: StoryHubLayerId,
  mapNodes: readonly StoryMapNode[],
): number {
  return mapNodes.filter((node) => node.layerId === layerId).length;
}

type StoryTemplateSelectionScreenProps = {
  readonly isSelectingTemplate: boolean;
  readonly onProjectSettingsOpen: () => void;
  readonly onSelectTemplate: () => void;
  readonly project: StoryProject;
  readonly selectionError: string | null;
};

function StoryTemplateSelectionScreen({
  isSelectingTemplate,
  onProjectSettingsOpen,
  onSelectTemplate,
  project,
  selectionError,
}: StoryTemplateSelectionScreenProps): JSX.Element {
  return (
    <div className={styles.templateScreen}>
      <header className={styles.templateHeader}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <BookOpen size={16} aria-hidden="true" />
            Template
          </span>
          <h1 id="project-title">{project.title}</h1>
        </div>
        <IconButton label="Настройки проекта" onClick={onProjectSettingsOpen}>
          <Settings size={17} aria-hidden="true" />
        </IconButton>
      </header>

      <section className={styles.templatePicker} aria-labelledby="story-template-picker-title">
        <aside className={styles.templateListPanel} aria-labelledby="story-template-list-title">
          <h2 id="story-template-list-title">Шаблоны</h2>
          <ul aria-label="Шаблоны историй" className={styles.templateList}>
            <li>
              <button
                aria-current="true"
                aria-label={sliceOfLifeTemplate.name}
                className={styles.templateListItem}
                disabled={isSelectingTemplate}
                onClick={onSelectTemplate}
                type="button"
              >
                <span>{sliceOfLifeTemplate.name}</span>
                <Badge tone="success">Доступен</Badge>
              </button>
            </li>
          </ul>
        </aside>

        <article className={styles.templateDetails} aria-labelledby="story-template-picker-title">
          <span className={styles.kicker}>
            <FileText size={16} aria-hidden="true" />
            Story template
          </span>
          <h2 id="story-template-picker-title">Выбор шаблона истории</h2>
          <h3>{sliceOfLifeTemplate.name}</h3>
          <p className={styles.templateSummary}>{sliceOfLifeTemplate.summary}</p>
          <p>{sliceOfLifeTemplate.description}</p>
          <ul className={styles.templateDetailsList}>
            {sliceOfLifeTemplate.details.map((detail) => (
              <li key={detail}>{detail}</li>
            ))}
          </ul>
          <div className={styles.templateActions}>
            <Button disabled={isSelectingTemplate} onClick={onSelectTemplate} variant="primary">
              Выбрать шаблон
            </Button>
            {selectionError ? (
              <StatusChip dotLabel={selectionError} role="alert" tone="warning">
                {selectionError}
              </StatusChip>
            ) : null}
          </div>
        </article>
      </section>
    </div>
  );
}
