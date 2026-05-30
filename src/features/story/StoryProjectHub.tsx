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
  type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import {
  Bot,
  BookOpen,
  Brain,
  FileText,
  Link2,
  MapPin,
  Network,
  Plus,
  Route,
  ScrollText,
  Settings,
  SlidersHorizontal,
  Trash2,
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
  projectStoryRelationPath,
  projectStoryScenePath,
  projectStoryStorylinePath,
} from '@app/routing/routePaths';
import type { IpcRequest, IpcResponse, JsonValue } from '@shared/ipc';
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
type StoryHubSession = IpcResponse<'sessions:list'>[number];
type StoryLayerAssistantSession = IpcResponse<'sessions:list'>[number];
type StoryProfileField = IpcResponse<'storyCodex:listProfileFields'>[number];
type StoryHubToolMessageInput = Omit<IpcRequest<'chatRuntime:sendMessage'>, 'contextMode'>;
type StoryMapLoadState = {
  readonly entities: readonly StoryCodexEntity[];
  readonly relations: readonly StoryCodexRelation[];
  readonly sessions: readonly StoryHubSession[];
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

type StoryHubLayerId =
  | 'canon'
  | 'characters'
  | 'groups'
  | 'locations'
  | 'memory'
  | 'scenes'
  | 'storylines';
type StoryAssistantScopeId = StoryHubLayerId | 'relations';
type StoryLayerSidebarMode = 'assistant' | 'tools';
type StoryLayerProfileKindId = Extract<
  StoryCodexEntity['kindId'],
  'character' | 'faction' | 'location' | 'quest' | 'rule'
>;
type StoryLayerActionStatus = {
  readonly message: string;
  readonly tone: 'danger' | 'info' | 'success' | 'warning';
};
type RelationDeleteStatus = 'deleting' | 'error' | 'idle';
type RelationDeleteTarget = {
  readonly details: string;
  readonly id: string;
  readonly title: string;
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
type CanonExtractionPipelineState = CharacterExtractionPipelineState;
type StorylineExtractionPipelineState = CharacterExtractionPipelineState;
type RelationExtractionPipelineState =
  | {
      readonly stage: 'error';
      readonly message: string;
    }
  | {
      readonly stage: 'expanding';
      readonly candidates: readonly RelationExtractionCandidate[];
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
      readonly profiles: readonly RelationExtractionProfile[];
      readonly selectedIds: readonly string[];
    }
  | {
      readonly stage: 'selecting';
      readonly candidates: readonly RelationExtractionCandidate[];
      readonly selectedIds: readonly string[];
    };
type ReadinessAuditState =
  | {
      readonly stage: 'done';
      readonly content: string;
    }
  | {
      readonly stage: 'error';
      readonly message: string;
    }
  | {
      readonly stage: 'running';
      readonly message: string;
    };

type RelationScoutPassId =
  | 'character_pair_audit'
  | 'canon_relations'
  | 'entity_location_relations'
  | 'family_kinship_audit'
  | 'group_membership_audit'
  | 'group_to_group_audit'
  | 'location_topology'
  | 'social_relations';
type RelationToolId = 'canon' | 'characters' | 'groups' | 'locations';

type RelationScoutPass = {
  readonly id: RelationScoutPassId;
  readonly message: string;
  readonly sendMessage: string;
};

type RelationToolConfig = {
  readonly buttonLabel: string;
  readonly description: string;
  readonly focusKindIds: readonly StoryLayerProfileKindId[];
  readonly id: RelationToolId;
  readonly passIds: readonly RelationScoutPassId[];
};

type RelationScoutResult = RelationScoutPass & {
  readonly content: string;
};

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
  readonly tone:
    | 'canon'
    | 'character'
    | 'draft'
    | 'group'
    | 'location'
    | 'memory'
    | 'scene'
    | 'storyline';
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
  readonly openLabel: string;
  readonly tone: StoryMapEdge['tone'];
  readonly x: number;
  readonly y: number;
};

const noopStoryNodeSelect = (): void => {};

const storyFlowCanvasSize = {
  height: 2800,
  width: 3200,
} as const;
const storyLayerFocusViewport = {
  maxZoom: 1.12,
  minZoom: 0.48,
  padding: 120,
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
const STORY_LAYER_CANON_CHAT_KEY = 'story-layer-canon';
const STORY_LAYER_CANON_SESSION_KIND = 'story-layer-canon';
const STORY_LAYER_CANON_SESSION_TITLE = 'AI слой: канон';
const STORY_CANON_CANDIDATES_TOOL_NAME = 'canon.find_candidates';
const STORY_CANON_VALIDATE_CANDIDATES_TOOL_NAME = 'canon.validate_candidates';
const STORY_CANON_NORMALIZE_TOOL_NAME = 'canon.normalize_profile';
const STORY_LAYER_STORYLINES_CHAT_KEY = 'story-layer-storylines';
const STORY_LAYER_STORYLINES_SESSION_KIND = 'story-layer-storylines';
const STORY_LAYER_STORYLINES_SESSION_TITLE = 'AI слой: линии истории';
const STORY_STORYLINE_VALIDATE_CANDIDATES_TOOL_NAME = 'storylines.validate_candidates';
const STORY_STORYLINE_NORMALIZE_TOOL_NAME = 'storylines.normalize_profile';
const STORY_READINESS_AUDIT_CHAT_KEY = 'story-readiness-audit';
const STORY_READINESS_AUDIT_SESSION_KIND = 'story-readiness-audit';
const STORY_READINESS_AUDIT_SESSION_TITLE = 'AI аудит: готовность к сценам';
const STORY_RELATIONS_CHAT_KEY = 'story-relations';
const STORY_RELATIONS_SESSION_KIND = 'story-relations';
const STORY_RELATIONS_SESSION_TITLE = 'AI связи';
const STORY_RELATIONS_VALIDATE_CANDIDATES_TOOL_NAME = 'relations.validate_candidates';
const STORY_RELATIONS_NORMALIZE_TOOL_NAME = 'relations.normalize_profile';
const relationScoutPassesById = {
  character_pair_audit: {
    id: 'character_pair_audit',
    message: 'Проверяю матрицу пар персонажей.',
    sendMessage:
      'Пройди матрицу пар персонажей и верни полезные character-to-character связи.',
  },
  family_kinship_audit: {
    id: 'family_kinship_audit',
    message: 'Проверяю родственную сетку персонажей.',
    sendMessage:
      'Проверь только родственные связи между персонажами: супруги, брат/сестра, бабушки, дедушки, внуки, опека и старшие родственники.',
  },
  social_relations: {
    id: 'social_relations',
    message: 'Ищу социальные связи персонажей, групп и семьи.',
    sendMessage: 'Найди социальные связи между персонажами и группами.',
  },
  group_membership_audit: {
    id: 'group_membership_audit',
    message: 'Проверяю принадлежность персонажей к группам.',
    sendMessage:
      'Проверь только связи персонаж-группа: членство, лидерство, роль внутри группы, принадлежность и социальное давление.',
  },
  group_to_group_audit: {
    id: 'group_to_group_audit',
    message: 'Проверяю связи между группами.',
    sendMessage:
      'Проверь только связи группа-группа: союз, конфликт, иерархию, давление, пересечение и социальную границу.',
  },
  entity_location_relations: {
    id: 'entity_location_relations',
    message: 'Ищу привязки персонажей и групп к локациям.',
    sendMessage: 'Найди связи персонажей и групп с локациями.',
  },
  location_topology: {
    id: 'location_topology',
    message: 'Ищу топологию и маршруты между локациями.',
    sendMessage: 'Найди связи между локациями.',
  },
  canon_relations: {
    id: 'canon_relations',
    message: 'Ищу связи канона с сущностями истории.',
    sendMessage: 'Найди связи фактов канона с персонажами, группами и локациями.',
  },
} satisfies Record<RelationScoutPassId, RelationScoutPass>;
const relationTools: readonly RelationToolConfig[] = [
  {
    buttonLabel: 'Создать связи персонажей',
    description: 'Родство, конфликт, дружба, опека и личные отношения между персонажами.',
    focusKindIds: ['character'],
    id: 'characters',
    passIds: ['social_relations', 'family_kinship_audit', 'character_pair_audit'],
  },
  {
    buttonLabel: 'Создать связи групп',
    description: 'Принадлежность к группам, лидерство, иерархия, союзы и конфликты групп.',
    focusKindIds: ['faction'],
    id: 'groups',
    passIds: ['group_membership_audit', 'group_to_group_audit'],
  },
  {
    buttonLabel: 'Создать связи локаций',
    description: 'Маршруты, вложенность, близость мест и привязки сущностей к локациям.',
    focusKindIds: ['location'],
    id: 'locations',
    passIds: ['entity_location_relations', 'location_topology'],
  },
  {
    buttonLabel: 'Создать связи канона',
    description: 'Какие факты канона ограничивают или объясняют сущности истории.',
    focusKindIds: ['rule'],
    id: 'canon',
    passIds: ['canon_relations'],
  },
] as const;

function sendStoryHubToolMessage(
  input: StoryHubToolMessageInput,
): Promise<IpcResponse<'chatRuntime:sendMessage'>> {
  return window.infinity.chatRuntime.sendMessage({
    ...input,
    contextMode: 'stateless',
  });
}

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
    buttonLabel: 'Показать слой канона',
    icon: BookOpen,
    id: 'canon',
    label: 'Канон',
    summary: 'Принятые факты, ограничения и решения, которые нельзя случайно переписать.',
  },
  {
    buttonLabel: 'Показать слой линий истории',
    icon: Route,
    id: 'storylines',
    label: 'Линии истории',
    summary: 'Конфликты, тайны, эмоциональные арки и открытые сюжетные нити.',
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
    id: 'storylines-zone',
    layerId: 'storylines',
    position: { x: 1160, y: 1240 },
    size: { height: 360, width: 720 },
    summary: 'Конфликты, тайны и эмоциональные арки.',
    title: 'Линии',
  },
  {
    id: 'canon-zone',
    layerId: 'canon',
    position: { x: 180, y: -260 },
    size: { height: 240, width: 1320 },
    summary: 'Принятые факты и ограничения истории.',
    title: 'Канон',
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
  const [relationActionStatus, setRelationActionStatus] =
    useState<StoryLayerActionStatus | null>(null);
  const [relationDeleteTargetId, setRelationDeleteTargetId] = useState<string | null>(null);
  const [relationDeleteStatus, setRelationDeleteStatus] = useState<RelationDeleteStatus>('idle');
  const [relationDeleteErrorMessage, setRelationDeleteErrorMessage] = useState('');
  const [relationsSidebarOpen, setRelationsSidebarOpen] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const flowInstanceRef = useRef<ReactFlowInstance<StoryFlowNode, StoryFlowEdge> | null>(null);
  const layoutSaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mapStageRef = useRef<HTMLDivElement | null>(null);
  const storySetup = project.storySetup ?? emptyStorySetup;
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
            relation: activeRelations.find((relation) => relation.id === relationDeleteTargetId) ?? null,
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
  const handleLayerSelect = useCallback((layerId: StoryHubLayerId): void => {
    setActiveLayerId(layerId);
    focusStoryLayerGroup(layerId);
    setSelectedNodeId(null);
    setLayerSidebarMode(null);
    setLayerActionStatus(null);
  }, [focusStoryLayerGroup]);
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
    setRelationDeleteTargetId(relationId);
    setRelationDeleteStatus('idle');
    setRelationDeleteErrorMessage('');
  }

  function handleRelationDeleteCancel(): void {
    if (relationDeleteStatus === 'deleting') {
      return;
    }

    setRelationDeleteTargetId(null);
    setRelationDeleteStatus('idle');
    setRelationDeleteErrorMessage('');
  }

  async function handleRelationDeleteConfirm(): Promise<void> {
    if (relationDeleteTarget === null || relationDeleteStatus === 'deleting') {
      return;
    }

    setRelationDeleteStatus('deleting');
    setRelationDeleteErrorMessage('');

    try {
      await window.infinity.storyCodex.archiveRelation({
        id: relationDeleteTarget.id,
        projectId: project.id,
      });
      setMapLoadState((current) => ({
        ...current,
        relations: current.relations.filter((relation) => relation.id !== relationDeleteTarget.id),
        status: 'loaded',
      }));
      setRelationDeleteTargetId(null);
      setRelationDeleteStatus('idle');
      setRelationActionStatus({
        message: 'Связь удалена.',
        tone: 'success',
      });
    } catch (error) {
      setRelationDeleteStatus('error');
      setRelationDeleteErrorMessage(getErrorMessage(error));
    }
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
    if (layerId === 'scenes') {
      if (isCreatingEntity) {
        return;
      }

      setIsCreatingEntity(true);
      setLayerActionStatus(null);

      try {
        const created = await window.infinity.storyScenes.create({
          projectId: project.id,
          title: createDefaultStorySceneTitle(mapLoadState.sessions),
        });

        setMapLoadState((current) => ({
          ...current,
          sessions: [created, ...current.sessions],
          status: 'loaded',
        }));
        setLayerActionStatus({
          message: `${created.title} создана.`,
          tone: 'success',
        });
        void navigate({ to: projectStoryScenePath(project.id, created.id) });
      } catch {
        setLayerActionStatus({
          message: 'Не удалось создать сцену.',
          tone: 'danger',
        });
      } finally {
        setIsCreatingEntity(false);
      }

      return;
    }

    const kindId = getStoryLayerProfileKindId(layerId);

    if (!kindId || isCreatingEntity) {
      setLayerActionStatus({
        message: 'Создание пока доступно для персонажей, групп, локаций и канона.',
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
      const scoutResult = await sendStoryHubToolMessage({
        content: 'Найди возможных персонажей в черновике.',
        projectId: project.id,
        sessionId: assistantSession.id,
        runtimeSettings: createLowPrecisionRuntimeSettings(runtimeSettings),
      });
      const scoutText = scoutResult.assistantMessage.content.trim();

      setCharacterExtractionPipeline({
        message: 'Проверяю и структурирую персонажей отдельным AI-проходом.',
        stage: 'finding',
      });

      const validationPrompt = createCharacterCandidateValidationSystemPrompt({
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

      const validationResult = await sendStoryHubToolMessage({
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

        const proseResult = await sendStoryHubToolMessage({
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

        const normalizedResult = await sendStoryHubToolMessage({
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
      const scoutResult = await sendStoryHubToolMessage({
        content: 'Найди возможные локации в черновике.',
        projectId: project.id,
        sessionId: assistantSession.id,
        runtimeSettings: createLowPrecisionRuntimeSettings(runtimeSettings),
      });
      const scoutText = scoutResult.assistantMessage.content.trim();

      setLocationExtractionPipeline({
        message: 'Проверяю и структурирую локации отдельным AI-проходом.',
        stage: 'finding',
      });

      const validationPrompt = createLocationCandidateValidationSystemPrompt({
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

      const validationResult = await sendStoryHubToolMessage({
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

        const proseResult = await sendStoryHubToolMessage({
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

        const normalizedResult = await sendStoryHubToolMessage({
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
      const scoutResult = await sendStoryHubToolMessage({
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

      const validationResult = await sendStoryHubToolMessage({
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

        const proseResult = await sendStoryHubToolMessage({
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

        const normalizedResult = await sendStoryHubToolMessage({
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

  async function handleCreateCanonFromDraft(): Promise<void> {
    if (isExtractingCanon) {
      return;
    }

    if (storySetup.draftMarkdown.trim().length === 0) {
      setLayerActionStatus({
        message: 'Сначала заполните черновик истории.',
        tone: 'warning',
      });
      return;
    }

    setIsExtractingCanon(true);
    setLayerActionStatus(null);
    setCanonExtractionPipeline({
      message: 'Ищу возможные факты канона в черновике.',
      stage: 'finding',
    });

    try {
      const [assistantSessions, assistantSettings, currentEntities] = await Promise.all([
        window.infinity.sessions.list({ projectId: project.id }),
        window.infinity.projectAiChats.getSettings({
          projectId: project.id,
          chatKey: STORY_LAYER_CANON_CHAT_KEY,
        }),
        window.infinity.storyCodex.listEntities({ projectId: project.id }),
      ]);
      const systemPrompt = createCanonCandidateSearchSystemPrompt({
        draftMarkdown: storySetup.draftMarkdown,
        entities: currentEntities,
        project,
      });
      const assistantSession = await ensureStoryLayerAssistantSession({
        layerId: 'canon',
        projectId: project.id,
        sessions: assistantSessions,
        sessionKind: STORY_LAYER_CANON_SESSION_KIND,
        sessionTitle: STORY_LAYER_CANON_SESSION_TITLE,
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
      const scoutResult = await sendStoryHubToolMessage({
        content: 'Найди возможные факты канона в черновике.',
        projectId: project.id,
        sessionId: assistantSession.id,
        runtimeSettings: createLowPrecisionRuntimeSettings(runtimeSettings),
      });
      const scoutText = scoutResult.assistantMessage.content.trim();

      setCanonExtractionPipeline({
        message: 'Проверяю и структурирую факты канона отдельным AI-проходом.',
        stage: 'finding',
      });

      const validationPrompt = createCanonCandidateValidationSystemPrompt({
        draftMarkdown: storySetup.draftMarkdown,
        entities: currentEntities,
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

      const validationResult = await sendStoryHubToolMessage({
        content: 'Провалидируй возможные факты канона и верни финальный JSON candidates.',
        projectId: project.id,
        sessionId: assistantSession.id,
        runtimeSettings: createLowPrecisionRuntimeSettings(runtimeSettings),
      });
      const validationToolCall = parseCanonCandidateToolCall(
        validationResult.assistantMessage.content,
        STORY_CANON_VALIDATE_CANDIDATES_TOOL_NAME,
      );
      const candidates =
        validationToolCall === null
          ? []
          : createCanonCandidatesFromToolCall(validationToolCall, currentEntities);

      if (candidates.length === 0) {
        const message =
          validationToolCall === null
            ? 'AI не вернул JSON canon.validate_candidates.'
            : 'AI не подтвердил новых фактов канона.';

        setLayerActionStatus({ message, tone: 'warning' });
        setCanonExtractionPipeline({ message, stage: 'error' });
        setIsExtractingCanon(false);
        return;
      }

      setCanonExtractionPipeline({
        candidates,
        selectedIds: candidates.map((candidate) => candidate.id),
        stage: 'selecting',
      });
      setIsExtractingCanon(false);
    } catch {
      setLayerActionStatus({
        message: 'Не удалось создать факты канона из черновика.',
        tone: 'danger',
      });
      setCanonExtractionPipeline({
        message: 'Не удалось найти факты канона в черновике.',
        stage: 'error',
      });
      setIsExtractingCanon(false);
    }
  }

  async function handleContinueCanonExtraction(): Promise<void> {
    if (canonExtractionPipeline?.stage !== 'selecting') {
      return;
    }

    const selectedCandidates = canonExtractionPipeline.candidates.filter((candidate) =>
      canonExtractionPipeline.selectedIds.includes(candidate.id),
    );

    if (selectedCandidates.length === 0) {
      setCanonExtractionPipeline({
        message: 'Выберите хотя бы один факт канона.',
        stage: 'error',
      });
      setIsExtractingCanon(false);
      return;
    }

    setIsExtractingCanon(true);
    setCanonExtractionPipeline({
      candidates: canonExtractionPipeline.candidates,
      currentLabel: selectedCandidates[0]?.label ?? '',
      done: 0,
      selectedIds: canonExtractionPipeline.selectedIds,
      stage: 'expanding',
      total: selectedCandidates.length,
    });

    try {
      const [assistantSessions, assistantSettings, profileFields] = await Promise.all([
        window.infinity.sessions.list({ projectId: project.id }),
        window.infinity.projectAiChats.getSettings({
          projectId: project.id,
          chatKey: STORY_LAYER_CANON_CHAT_KEY,
        }),
        window.infinity.storyCodex.listProfileFields({
          projectId: project.id,
          kindId: 'rule',
        }),
      ]);
      const baseRuntimeSettings = buildStoryAssistantRuntimeSettings(assistantSettings);
      const assistantSession = await ensureStoryLayerAssistantSession({
        layerId: 'canon',
        projectId: project.id,
        sessions: assistantSessions,
        sessionKind: STORY_LAYER_CANON_SESSION_KIND,
        sessionTitle: STORY_LAYER_CANON_SESSION_TITLE,
        systemPrompt: createCanonProfileProseSystemPrompt({
          candidate: selectedCandidates[0] ?? null,
          draftMarkdown: storySetup.draftMarkdown,
          profileFields,
          project,
        }),
      });
      const profiles: CharacterExtractionProfile[] = [];

      for (let index = 0; index < selectedCandidates.length; index += 1) {
        const candidate = selectedCandidates[index]!;

        setCanonExtractionPipeline({
          candidates: canonExtractionPipeline.candidates,
          currentLabel: candidate.label,
          done: index,
          selectedIds: canonExtractionPipeline.selectedIds,
          stage: 'expanding',
          total: selectedCandidates.length,
        });

        const prosePrompt = createCanonProfileProseSystemPrompt({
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

        const proseResult = await sendStoryHubToolMessage({
          content: `Составь подробный профиль факта канона: ${candidate.name}`,
          projectId: project.id,
          sessionId: assistantSession.id,
          runtimeSettings: createCreativeRuntimeSettings(baseRuntimeSettings),
        });
        const profileProse = proseResult.assistantMessage.content.trim();
        const normalizePrompt = createCanonProfileNormalizationSystemPrompt({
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

        const normalizedResult = await sendStoryHubToolMessage({
          content: `Нормализуй профиль факта канона: ${candidate.name}`,
          projectId: project.id,
          sessionId: assistantSession.id,
          runtimeSettings: createLowPrecisionRuntimeSettings(baseRuntimeSettings),
        });
        const normalized = parseCanonProfileNormalizationToolCall(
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
        setCanonExtractionPipeline({
          message: 'AI не вернул структурированные карточки фактов канона.',
          stage: 'error',
        });
        setIsExtractingCanon(false);
        return;
      }

      setCanonExtractionPipeline({
        profiles,
        selectedIds: profiles.map((profile) => profile.candidateId),
        stage: 'review',
      });
      setIsExtractingCanon(false);
    } catch {
      setCanonExtractionPipeline({
        message: 'Не удалось подготовить профили фактов канона.',
        stage: 'error',
      });
      setIsExtractingCanon(false);
    }
  }

  async function handleCreateSelectedCanonProfiles(): Promise<void> {
    if (canonExtractionPipeline?.stage !== 'review') {
      return;
    }

    const selectedProfiles = canonExtractionPipeline.profiles.filter((profile) =>
      canonExtractionPipeline.selectedIds.includes(profile.candidateId),
    );

    if (selectedProfiles.length === 0) {
      setCanonExtractionPipeline({
        message: 'Выберите хотя бы одну карточку.',
        stage: 'error',
      });
      setIsExtractingCanon(false);
      return;
    }

    setIsExtractingCanon(true);

    try {
      const createdEntities = await Promise.all(
        selectedProfiles.map((profile) =>
          window.infinity.storyCodex.createEntity({
            attributes: profile.attributes,
            kindId: 'rule',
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
      setCanonExtractionPipeline(null);
      setLayerActionStatus({
        message: `Создано фактов канона: ${createdEntities.length}`,
        tone: 'success',
      });
    } catch {
      setCanonExtractionPipeline({
        message: 'Не удалось записать выбранные факты канона в кодекс.',
        stage: 'error',
      });
    } finally {
      setIsExtractingCanon(false);
    }
  }

  async function handleCreateStorylinesFromDraft(): Promise<void> {
    if (isExtractingStorylines) {
      return;
    }

    if (storySetup.draftMarkdown.trim().length === 0) {
      setLayerActionStatus({
        message: 'Сначала заполните черновик истории.',
        tone: 'warning',
      });
      return;
    }

    setIsExtractingStorylines(true);
    setLayerActionStatus(null);
    setStorylineExtractionPipeline({
      message: 'Ищу возможные линии истории в черновике.',
      stage: 'finding',
    });

    try {
      const [assistantSessions, assistantSettings, currentEntities] = await Promise.all([
        window.infinity.sessions.list({ projectId: project.id }),
        window.infinity.projectAiChats.getSettings({
          projectId: project.id,
          chatKey: STORY_LAYER_STORYLINES_CHAT_KEY,
        }),
        window.infinity.storyCodex.listEntities({ projectId: project.id }),
      ]);
      const systemPrompt = createStorylineCandidateSearchSystemPrompt({
        draftMarkdown: storySetup.draftMarkdown,
        entities: currentEntities,
        project,
      });
      const assistantSession = await ensureStoryLayerAssistantSession({
        layerId: 'storylines',
        projectId: project.id,
        sessions: assistantSessions,
        sessionKind: STORY_LAYER_STORYLINES_SESSION_KIND,
        sessionTitle: STORY_LAYER_STORYLINES_SESSION_TITLE,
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
      const scoutResult = await sendStoryHubToolMessage({
        content: 'Найди возможные сюжетные линии в черновике.',
        projectId: project.id,
        sessionId: assistantSession.id,
        runtimeSettings: createLowPrecisionRuntimeSettings(runtimeSettings),
      });
      const scoutText = scoutResult.assistantMessage.content.trim();

      setStorylineExtractionPipeline({
        message: 'Проверяю и структурирую линии истории отдельным AI-проходом.',
        stage: 'finding',
      });

      const validationPrompt = createStorylineCandidateValidationSystemPrompt({
        draftMarkdown: storySetup.draftMarkdown,
        entities: currentEntities,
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

      const validationResult = await sendStoryHubToolMessage({
        content: 'Провалидируй возможные сюжетные линии и верни финальный JSON candidates.',
        projectId: project.id,
        sessionId: assistantSession.id,
        runtimeSettings: createLowPrecisionRuntimeSettings(runtimeSettings),
      });
      const validationToolCall = parseStorylineCandidateToolCall(
        validationResult.assistantMessage.content,
        STORY_STORYLINE_VALIDATE_CANDIDATES_TOOL_NAME,
      );
      const candidates =
        validationToolCall === null
          ? []
          : createStorylineCandidatesFromToolCall(validationToolCall, currentEntities);

      if (candidates.length === 0) {
        const message =
          validationToolCall === null
            ? 'AI не вернул JSON storylines.validate_candidates.'
            : 'AI не подтвердил новых линий истории.';

        setLayerActionStatus({ message, tone: 'warning' });
        setStorylineExtractionPipeline({ message, stage: 'error' });
        setIsExtractingStorylines(false);
        return;
      }

      setStorylineExtractionPipeline({
        candidates,
        selectedIds: candidates.map((candidate) => candidate.id),
        stage: 'selecting',
      });
      setIsExtractingStorylines(false);
    } catch {
      setLayerActionStatus({
        message: 'Не удалось создать линии истории из черновика.',
        tone: 'danger',
      });
      setStorylineExtractionPipeline({
        message: 'Не удалось найти линии истории в черновике.',
        stage: 'error',
      });
      setIsExtractingStorylines(false);
    }
  }

  async function handleContinueStorylineExtraction(): Promise<void> {
    if (storylineExtractionPipeline?.stage !== 'selecting') {
      return;
    }

    const selectedCandidates = storylineExtractionPipeline.candidates.filter((candidate) =>
      storylineExtractionPipeline.selectedIds.includes(candidate.id),
    );

    if (selectedCandidates.length === 0) {
      setStorylineExtractionPipeline({
        message: 'Выберите хотя бы одну линию истории.',
        stage: 'error',
      });
      setIsExtractingStorylines(false);
      return;
    }

    setIsExtractingStorylines(true);
    setStorylineExtractionPipeline({
      candidates: storylineExtractionPipeline.candidates,
      currentLabel: selectedCandidates[0]?.label ?? '',
      done: 0,
      selectedIds: storylineExtractionPipeline.selectedIds,
      stage: 'expanding',
      total: selectedCandidates.length,
    });

    try {
      const [assistantSessions, assistantSettings, profileFields] = await Promise.all([
        window.infinity.sessions.list({ projectId: project.id }),
        window.infinity.projectAiChats.getSettings({
          projectId: project.id,
          chatKey: STORY_LAYER_STORYLINES_CHAT_KEY,
        }),
        window.infinity.storyCodex.listProfileFields({
          projectId: project.id,
          kindId: 'quest',
        }),
      ]);
      const baseRuntimeSettings = buildStoryAssistantRuntimeSettings(assistantSettings);
      const assistantSession = await ensureStoryLayerAssistantSession({
        layerId: 'storylines',
        projectId: project.id,
        sessions: assistantSessions,
        sessionKind: STORY_LAYER_STORYLINES_SESSION_KIND,
        sessionTitle: STORY_LAYER_STORYLINES_SESSION_TITLE,
        systemPrompt: createStorylineProfileProseSystemPrompt({
          candidate: selectedCandidates[0] ?? null,
          draftMarkdown: storySetup.draftMarkdown,
          profileFields,
          project,
        }),
      });
      const profiles: CharacterExtractionProfile[] = [];

      for (let index = 0; index < selectedCandidates.length; index += 1) {
        const candidate = selectedCandidates[index]!;

        setStorylineExtractionPipeline({
          candidates: storylineExtractionPipeline.candidates,
          currentLabel: candidate.label,
          done: index,
          selectedIds: storylineExtractionPipeline.selectedIds,
          stage: 'expanding',
          total: selectedCandidates.length,
        });

        const prosePrompt = createStorylineProfileProseSystemPrompt({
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

        const proseResult = await sendStoryHubToolMessage({
          content: `Составь подробный профиль линии истории: ${candidate.name}`,
          projectId: project.id,
          sessionId: assistantSession.id,
          runtimeSettings: createCreativeRuntimeSettings(baseRuntimeSettings),
        });
        const profileProse = proseResult.assistantMessage.content.trim();
        const normalizePrompt = createStorylineProfileNormalizationSystemPrompt({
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

        const normalizedResult = await sendStoryHubToolMessage({
          content: `Нормализуй профиль линии истории: ${candidate.name}`,
          projectId: project.id,
          sessionId: assistantSession.id,
          runtimeSettings: createLowPrecisionRuntimeSettings(baseRuntimeSettings),
        });
        const normalized = parseStorylineProfileNormalizationToolCall(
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
        setStorylineExtractionPipeline({
          message: 'AI не вернул структурированные карточки линий истории.',
          stage: 'error',
        });
        setIsExtractingStorylines(false);
        return;
      }

      setStorylineExtractionPipeline({
        profiles,
        selectedIds: profiles.map((profile) => profile.candidateId),
        stage: 'review',
      });
      setIsExtractingStorylines(false);
    } catch {
      setStorylineExtractionPipeline({
        message: 'Не удалось подготовить профили линий истории.',
        stage: 'error',
      });
      setIsExtractingStorylines(false);
    }
  }

  async function handleCreateSelectedStorylineProfiles(): Promise<void> {
    if (storylineExtractionPipeline?.stage !== 'review') {
      return;
    }

    const selectedProfiles = storylineExtractionPipeline.profiles.filter((profile) =>
      storylineExtractionPipeline.selectedIds.includes(profile.candidateId),
    );

    if (selectedProfiles.length === 0) {
      setStorylineExtractionPipeline({
        message: 'Выберите хотя бы одну карточку.',
        stage: 'error',
      });
      setIsExtractingStorylines(false);
      return;
    }

    setIsExtractingStorylines(true);

    try {
      const createdEntities = await Promise.all(
        selectedProfiles.map((profile) =>
          window.infinity.storyCodex.createEntity({
            attributes: profile.attributes,
            kindId: 'quest',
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
      setStorylineExtractionPipeline(null);
      setLayerActionStatus({
        message: `Создано линий истории: ${createdEntities.length}`,
        tone: 'success',
      });
    } catch {
      setStorylineExtractionPipeline({
        message: 'Не удалось записать выбранные линии истории в кодекс.',
        stage: 'error',
      });
    } finally {
      setIsExtractingStorylines(false);
    }
  }

  async function handleRunStoryReadinessAudit(): Promise<void> {
    if (isRunningReadinessAudit) {
      return;
    }

    setIsRunningReadinessAudit(true);
    setLayerActionStatus(null);
    setReadinessAuditState({
      message: 'Проверяю готовность истории к первым сценам.',
      stage: 'running',
    });

    try {
      const [assistantSessions, assistantSettings, currentEntities] = await Promise.all([
        window.infinity.sessions.list({ projectId: project.id }),
        window.infinity.projectAiChats.getSettings({
          projectId: project.id,
          chatKey: STORY_READINESS_AUDIT_CHAT_KEY,
        }),
        window.infinity.storyCodex.listEntities({ projectId: project.id }),
      ]);
      const systemPrompt = createStoryReadinessAuditSystemPrompt({ project });
      const assistantSession = await ensureStoryReadinessAuditSession({
        projectId: project.id,
        sessions: assistantSessions,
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
      const result = await sendStoryHubToolMessage({
        content: createStoryReadinessAuditUserPrompt({
          entities: currentEntities,
          project,
          relations: mapLoadState.relations,
          storySetup,
        }),
        projectId: project.id,
        sessionId: assistantSession.id,
        runtimeSettings: createLowPrecisionRuntimeSettings(runtimeSettings),
      });

      setReadinessAuditState({
        content: result.assistantMessage.content.trim(),
        stage: 'done',
      });
    } catch {
      setReadinessAuditState({
        message: 'Не удалось выполнить аудит готовности к сценам.',
        stage: 'error',
      });
      setLayerActionStatus({
        message: 'Не удалось выполнить аудит готовности к сценам.',
        tone: 'danger',
      });
    } finally {
      setIsRunningReadinessAudit(false);
    }
  }

  async function handleCreateRelationsFromDraft(toolId: RelationToolId): Promise<void> {
    if (isExtractingRelations) {
      return;
    }

    const relationTool = getRelationToolConfig(toolId);

    if (storySetup.draftMarkdown.trim().length === 0) {
      setRelationActionStatus({
        message: 'Сначала заполните черновик истории.',
        tone: 'warning',
      });
      return;
    }

    const activeEntities = mapLoadState.entities.filter((entity) => entity.status === 'active');
    const hasFocusedEntity = activeEntities.some((entity) =>
      isEntityInRelationToolFocus(entity, relationTool),
    );

    if (activeEntities.length < 2) {
      setRelationActionStatus({
        message: 'Для связей нужно хотя бы две сущности в кодексе.',
        tone: 'warning',
      });
      return;
    }

    if (!hasFocusedEntity) {
      setRelationActionStatus({
        message: `Для тула "${relationTool.buttonLabel}" нужна хотя бы одна сущность нужного типа.`,
        tone: 'warning',
      });
      return;
    }

    setIsExtractingRelations(true);
    setRelationActionStatus(null);
    setRelationExtractionPipeline({
      message: `Ищу связи: ${relationTool.buttonLabel.toLowerCase()}.`,
      stage: 'finding',
    });

    try {
      const [assistantSessions, assistantSettings] = await Promise.all([
        window.infinity.sessions.list({ projectId: project.id }),
        window.infinity.projectAiChats.getSettings({
          projectId: project.id,
          chatKey: STORY_RELATIONS_CHAT_KEY,
        }),
      ]);
      const scoutPasses = getRelationToolScoutPasses(relationTool);
      const systemPrompt = createRelationToolRunnerSystemPrompt(relationTool);
      const assistantSession = await ensureStoryLayerAssistantSession({
        layerId: 'relations',
        projectId: project.id,
        sessions: assistantSessions,
        sessionKind: STORY_RELATIONS_SESSION_KIND,
        sessionTitle: STORY_RELATIONS_SESSION_TITLE,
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
      const scoutResults: RelationScoutResult[] = [];

      for (const scoutPass of scoutPasses) {
        setRelationExtractionPipeline({
          message: scoutPass.message,
          stage: 'finding',
        });

        const scoutPrompt = createRelationCandidateSearchSystemPrompt({
          categoryId: scoutPass.id,
          draftMarkdown: storySetup.draftMarkdown,
          entities: activeEntities,
          project,
          relationTool,
          relations: mapLoadState.relations,
        });

        await window.infinity.sessions.update({
          id: assistantSession.id,
          settings: {
            prompts: {
              systemPrompt,
            },
          },
        });

        const scoutResult = await sendStoryHubToolMessage({
          content: createStoryHubToolRunContent({
            instruction: getRelationScoutPassSendMessage(scoutPass, relationTool),
            prompt: scoutPrompt,
          }),
          projectId: project.id,
          sessionId: assistantSession.id,
          runtimeSettings: createLowPrecisionRuntimeSettings(runtimeSettings),
        });

        scoutResults.push({
          ...scoutPass,
          content: scoutResult.assistantMessage.content.trim(),
        });
      }

      setRelationExtractionPipeline({
        message: 'Проверяю связи и привязываю их к entityId отдельным AI-проходом.',
        stage: 'finding',
      });

      const validationPrompt = createRelationCandidateValidationSystemPrompt({
        draftMarkdown: storySetup.draftMarkdown,
        entities: activeEntities,
        project,
        relationTool,
        relations: mapLoadState.relations,
        scoutResults,
      });

      await window.infinity.sessions.update({
        id: assistantSession.id,
        settings: {
          prompts: {
            systemPrompt,
          },
        },
      });

      const validationResult = await sendStoryHubToolMessage({
        content: createStoryHubToolRunContent({
          instruction: 'Провалидируй возможные связи и верни финальный JSON candidates.',
          prompt: validationPrompt,
        }),
        projectId: project.id,
        sessionId: assistantSession.id,
        runtimeSettings: createLowPrecisionRuntimeSettings(runtimeSettings),
      });
      const validationToolCall = parseRelationCandidateToolCall(
        validationResult.assistantMessage.content,
      );
      const candidates =
        validationToolCall === null
          ? []
          : createRelationCandidatesFromToolCall({
              entities: activeEntities,
              relationTool,
              relations: mapLoadState.relations,
              toolCall: validationToolCall,
            });

      if (candidates.length === 0) {
        const message =
          validationToolCall === null
            ? 'AI не вернул JSON relations.validate_candidates.'
            : 'AI не подтвердил новых связей.';

        setRelationActionStatus({ message, tone: 'warning' });
        setRelationExtractionPipeline({ message, stage: 'error' });
        setIsExtractingRelations(false);
        return;
      }

      setRelationExtractionPipeline({
        candidates,
        selectedIds: candidates.map((candidate) => candidate.id),
        stage: 'selecting',
      });
      setIsExtractingRelations(false);
    } catch {
      setRelationActionStatus({
        message: 'Не удалось создать связи из черновика.',
        tone: 'danger',
      });
      setRelationExtractionPipeline({
        message: 'Не удалось найти связи в черновике.',
        stage: 'error',
      });
      setIsExtractingRelations(false);
    }
  }

  async function handleContinueRelationExtraction(): Promise<void> {
    if (relationExtractionPipeline?.stage !== 'selecting') {
      return;
    }

    const selectedCandidates = relationExtractionPipeline.candidates.filter((candidate) =>
      relationExtractionPipeline.selectedIds.includes(candidate.id),
    );

    if (selectedCandidates.length === 0) {
      setRelationExtractionPipeline({
        message: 'Выберите хотя бы одну связь.',
        stage: 'error',
      });
      setIsExtractingRelations(false);
      return;
    }

    setIsExtractingRelations(true);
    setRelationExtractionPipeline({
      candidates: relationExtractionPipeline.candidates,
      currentLabel: selectedCandidates[0]?.label ?? '',
      done: 0,
      selectedIds: relationExtractionPipeline.selectedIds,
      stage: 'expanding',
      total: selectedCandidates.length,
    });

    try {
      const [assistantSessions, assistantSettings] = await Promise.all([
        window.infinity.sessions.list({ projectId: project.id }),
        window.infinity.projectAiChats.getSettings({
          projectId: project.id,
          chatKey: STORY_RELATIONS_CHAT_KEY,
        }),
      ]);
      const baseRuntimeSettings = buildStoryAssistantRuntimeSettings(assistantSettings);
      const assistantSession = await ensureStoryLayerAssistantSession({
        layerId: 'relations',
        projectId: project.id,
        sessions: assistantSessions,
        sessionKind: STORY_RELATIONS_SESSION_KIND,
        sessionTitle: STORY_RELATIONS_SESSION_TITLE,
        systemPrompt: createRelationProfileProseSystemPrompt({
          candidate: selectedCandidates[0] ?? null,
          draftMarkdown: storySetup.draftMarkdown,
          entities: mapLoadState.entities,
          project,
        }),
      });
      const profiles: RelationExtractionProfile[] = [];

      for (let index = 0; index < selectedCandidates.length; index += 1) {
        const candidate = selectedCandidates[index]!;

        setRelationExtractionPipeline({
          candidates: relationExtractionPipeline.candidates,
          currentLabel: candidate.label,
          done: index,
          selectedIds: relationExtractionPipeline.selectedIds,
          stage: 'expanding',
          total: selectedCandidates.length,
        });

        const prosePrompt = createRelationProfileProseSystemPrompt({
          candidate,
          draftMarkdown: storySetup.draftMarkdown,
          entities: mapLoadState.entities,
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

        const proseResult = await sendStoryHubToolMessage({
          content: `Составь профиль связи: ${candidate.label}`,
          projectId: project.id,
          sessionId: assistantSession.id,
          runtimeSettings: createCreativeRuntimeSettings(baseRuntimeSettings),
        });
        const profileProse = proseResult.assistantMessage.content.trim();
        const normalizePrompt = createRelationProfileNormalizationSystemPrompt({
          candidate,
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

        const normalizedResult = await sendStoryHubToolMessage({
          content: `Нормализуй профиль связи: ${candidate.label}`,
          projectId: project.id,
          sessionId: assistantSession.id,
          runtimeSettings: createLowPrecisionRuntimeSettings(baseRuntimeSettings),
        });
        const normalized = parseRelationProfileNormalizationToolCall(
          normalizedResult.assistantMessage.content,
          candidate,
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
        setRelationExtractionPipeline({
          message: 'AI не вернул структурированные карточки связей.',
          stage: 'error',
        });
        setIsExtractingRelations(false);
        return;
      }

      setRelationExtractionPipeline({
        profiles,
        selectedIds: profiles.map((profile) => profile.candidateId),
        stage: 'review',
      });
      setIsExtractingRelations(false);
    } catch {
      setRelationExtractionPipeline({
        message: 'Не удалось подготовить профили связей.',
        stage: 'error',
      });
      setIsExtractingRelations(false);
    }
  }

  async function handleCreateSelectedRelationProfiles(): Promise<void> {
    if (relationExtractionPipeline?.stage !== 'review') {
      return;
    }

    const selectedProfiles = relationExtractionPipeline.profiles.filter((profile) =>
      relationExtractionPipeline.selectedIds.includes(profile.candidateId),
    );

    if (selectedProfiles.length === 0) {
      setRelationExtractionPipeline({
        message: 'Выберите хотя бы одну связь.',
        stage: 'error',
      });
      setIsExtractingRelations(false);
      return;
    }

    setIsExtractingRelations(true);

    try {
      const createdRelations = await Promise.all(
        selectedProfiles.map((profile) =>
          window.infinity.storyCodex.createRelation({
            attributes: profile.attributes,
            projectId: project.id,
            relationType: profile.relationType,
            sourceEntityId: profile.sourceEntityId,
            strength: profile.strength,
            targetEntityId: profile.targetEntityId,
            visibility: 'assistant-visible',
          }),
        ),
      );

      setMapLoadState((current) => ({
        ...current,
        relations: [...createdRelations, ...current.relations],
        status: 'loaded',
      }));
      setRelationExtractionPipeline(null);
      setRelationActionStatus({
        message: `Создано связей: ${createdRelations.length}`,
        tone: 'success',
      });
    } catch {
      setRelationExtractionPipeline({
        message: 'Не удалось записать выбранные связи в кодекс.',
        stage: 'error',
      });
    } finally {
      setIsExtractingRelations(false);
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

  function handleCanonCandidateSelectionChange(candidateId: string, selected: boolean): void {
    setCanonExtractionPipeline((current) => {
      if (current?.stage !== 'selecting') {
        return current;
      }

      return {
        ...current,
        selectedIds: updateSelectedIds(current.selectedIds, candidateId, selected),
      };
    });
  }

  function handleCanonProfileSelectionChange(candidateId: string, selected: boolean): void {
    setCanonExtractionPipeline((current) => {
      if (current?.stage !== 'review') {
        return current;
      }

      return {
        ...current,
        selectedIds: updateSelectedIds(current.selectedIds, candidateId, selected),
      };
    });
  }

  function handleStorylineCandidateSelectionChange(candidateId: string, selected: boolean): void {
    setStorylineExtractionPipeline((current) => {
      if (current?.stage !== 'selecting') {
        return current;
      }

      return {
        ...current,
        selectedIds: updateSelectedIds(current.selectedIds, candidateId, selected),
      };
    });
  }

  function handleStorylineProfileSelectionChange(candidateId: string, selected: boolean): void {
    setStorylineExtractionPipeline((current) => {
      if (current?.stage !== 'review') {
        return current;
      }

      return {
        ...current,
        selectedIds: updateSelectedIds(current.selectedIds, candidateId, selected),
      };
    });
  }

  function handleRelationCandidateSelectionChange(candidateId: string, selected: boolean): void {
    setRelationExtractionPipeline((current) => {
      if (current?.stage !== 'selecting') {
        return current;
      }

      return {
        ...current,
        selectedIds: updateSelectedIds(current.selectedIds, candidateId, selected),
      };
    });
  }

  function handleRelationProfileSelectionChange(candidateId: string, selected: boolean): void {
    setRelationExtractionPipeline((current) => {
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

  function handleCanonExtractionClose(): void {
    setCanonExtractionPipeline(null);
    setIsExtractingCanon(false);
  }

  function handleStorylineExtractionClose(): void {
    setStorylineExtractionPipeline(null);
    setIsExtractingStorylines(false);
  }

  function handleRelationExtractionClose(): void {
    setRelationExtractionPipeline(null);
    setIsExtractingRelations(false);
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
              <button
                aria-label="Открыть связи"
                className={styles.layerMetaChip}
                data-active={relationsSidebarOpen}
                onClick={(event) => {
                  event.stopPropagation();
                  setSelectedNodeId(null);
                  setLayerSidebarMode(null);
                  setRelationsSidebarOpen(true);
                  setRelationActionStatus(null);
                }}
                title="Связи: отношения между сущностями на карте"
                type="button"
              >
                <Link2 size={12} aria-hidden="true" />
                <span>Связи</span>
                <span className={styles.layerMetaCount}>{activeRelations.length}</span>
              </button>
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
            <div aria-label="Инструменты связей" className={styles.layerToolbox} role="toolbar">
              <button
                aria-label="Открыть тулы связей"
                className={styles.layerToolButton}
                data-active={relationsSidebarOpen}
                onClick={(event) => {
                  event.stopPropagation();
                  setSelectedNodeId(null);
                  setLayerSidebarMode(null);
                  setRelationsSidebarOpen(true);
                  setRelationActionStatus(null);
                }}
                title="Тулы связей"
                type="button"
              >
                <Link2 size={17} aria-hidden="true" />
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

        <div
          className={styles.mapStage}
          data-testid="story-hub-flow-canvas"
          ref={mapStageRef}
        >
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
            onInit={(instance) => {
              flowInstanceRef.current = instance;
            }}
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
                <button
                  aria-label={edgeLabel.openLabel}
                  className={styles.flowEdgeLabel}
                  data-tone={edgeLabel.tone}
                  key={edgeLabel.id}
                  onClick={(event) => {
                    event.stopPropagation();
                    handleRelationOpen(edgeLabel.id);
                  }}
                  style={{
                    transform: `translate(-50%, -50%) translate(${edgeLabel.x}px, ${edgeLabel.y}px)`,
                  }}
                  title={edgeLabel.openLabel}
                  type="button"
                >
                  {edgeLabel.label}
                </button>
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
          onSceneOpen={handleSceneOpen}
          onStorylineOpen={handleStorylineOpen}
        />
      ) : null}
      {layerSidebarMode ? (
        <StoryLayerToolsSidebar
          actionStatus={layerActionStatus}
          canCreateEntity={
            activeLayer.id === 'scenes' || getStoryLayerProfileKindId(activeLayer.id) !== null
          }
          canExtractCanon={activeLayer.id === 'canon'}
          canExtractCharacters={activeLayer.id === 'characters'}
          canExtractGroups={activeLayer.id === 'groups'}
          canExtractLocations={activeLayer.id === 'locations'}
          canExtractStorylines={activeLayer.id === 'storylines'}
          canOpenProfileFields={getStoryLayerProfileKindId(activeLayer.id) !== null}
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
          onCreateCanonFromDraft={() => void handleCreateCanonFromDraft()}
          onCreateCharactersFromDraft={() => void handleCreateCharactersFromDraft()}
          onCreateEntity={() => void handleCreateEntity(activeLayer.id)}
          onCreateGroupsFromDraft={() => void handleCreateGroupsFromDraft()}
          onCreateLocationsFromDraft={() => void handleCreateLocationsFromDraft()}
          onCreateStorylinesFromDraft={() => void handleCreateStorylinesFromDraft()}
          onClose={() => setLayerSidebarMode(null)}
          onModeChange={setLayerSidebarMode}
          onProfileFieldsOpen={() => handleProfileFieldsOpen(activeLayer.id)}
          onRunReadinessAudit={() => void handleRunStoryReadinessAudit()}
          profileFieldsLabel={getStoryLayerProfileFieldsLabel(activeLayer.id)}
        />
      ) : null}
      {relationsSidebarOpen ? (
        <StoryRelationsToolsSidebar
          actionStatus={relationActionStatus}
          entities={mapLoadState.entities}
          isExtractingRelations={isExtractingRelations}
          onClose={() => setRelationsSidebarOpen(false)}
          onCreateRelationsFromDraft={(toolId) => void handleCreateRelationsFromDraft(toolId)}
          onRelationDeleteRequest={handleRelationDeleteRequest}
          onRelationOpen={handleRelationOpen}
          relations={activeRelations}
        />
      ) : null}
      {relationDeleteTarget ? (
        <DeleteHubRelationDialog
          errorMessage={relationDeleteErrorMessage}
          isDeleting={relationDeleteStatus === 'deleting'}
          onCancel={handleRelationDeleteCancel}
          onConfirm={() => void handleRelationDeleteConfirm()}
          relationDetails={relationDeleteTarget.details}
          relationTitle={relationDeleteTarget.title}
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
      {canonExtractionPipeline ? (
        <ExtractionDialog
          entityNoun="факты канона"
          entityProfileNoun="факта канона"
          isBusy={isExtractingCanon}
          onCandidateSelectionChange={handleCanonCandidateSelectionChange}
          onClose={handleCanonExtractionClose}
          onContinue={() => void handleContinueCanonExtraction()}
          onCreateSelected={() => void handleCreateSelectedCanonProfiles()}
          onProfileSelectionChange={handleCanonProfileSelectionChange}
          state={canonExtractionPipeline}
          title="Создание фактов канона из черновика"
          titleId="canon-extraction-title"
        />
      ) : null}
      {storylineExtractionPipeline ? (
        <ExtractionDialog
          entityNoun="линии истории"
          entityProfileNoun="линии истории"
          isBusy={isExtractingStorylines}
          onCandidateSelectionChange={handleStorylineCandidateSelectionChange}
          onClose={handleStorylineExtractionClose}
          onContinue={() => void handleContinueStorylineExtraction()}
          onCreateSelected={() => void handleCreateSelectedStorylineProfiles()}
          onProfileSelectionChange={handleStorylineProfileSelectionChange}
          state={storylineExtractionPipeline}
          title="Создание линий истории из черновика"
          titleId="storyline-extraction-title"
        />
      ) : null}
      {relationExtractionPipeline ? (
        <ExtractionDialog
          entityNoun="связей"
          entityProfileNoun="связи"
          isBusy={isExtractingRelations}
          onCandidateSelectionChange={handleRelationCandidateSelectionChange}
          onClose={handleRelationExtractionClose}
          onContinue={() => void handleContinueRelationExtraction()}
          onCreateSelected={() => void handleCreateSelectedRelationProfiles()}
          onProfileSelectionChange={handleRelationProfileSelectionChange}
          state={relationExtractionPipeline}
          title="Создание связей из черновика"
          titleId="relation-extraction-title"
        />
      ) : null}
      {readinessAuditState ? (
        <StoryReadinessAuditDialog
          onClose={() => setReadinessAuditState(null)}
          state={readinessAuditState}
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
  onSceneOpen,
  onStorylineOpen,
}: {
  readonly node: StoryMapNode;
  readonly onCharacterOpen: (characterId: string) => void;
  readonly onClose: () => void;
  readonly onDraftOpen: () => void;
  readonly onGroupOpen: (groupId: string) => void;
  readonly onLocationOpen: (locationId: string) => void;
  readonly onSceneOpen: (sceneId: string) => void;
  readonly onStorylineOpen: (storylineId: string) => void;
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
            : node.layerId === 'storylines'
              ? () => onStorylineOpen(node.id)
              : node.layerId === 'scenes'
                ? () => onSceneOpen(node.id)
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

function StoryRelationsToolsSidebar({
  actionStatus,
  entities,
  isExtractingRelations,
  onClose,
  onCreateRelationsFromDraft,
  onRelationDeleteRequest,
  onRelationOpen,
  relations,
}: {
  readonly actionStatus: StoryLayerActionStatus | null;
  readonly entities: readonly StoryCodexEntity[];
  readonly isExtractingRelations: boolean;
  readonly onClose: () => void;
  readonly onCreateRelationsFromDraft: (toolId: RelationToolId) => void;
  readonly onRelationDeleteRequest: (relationId: string) => void;
  readonly onRelationOpen: (relationId: string) => void;
  readonly relations: readonly StoryCodexRelation[];
}): JSX.Element {
  const entityLabelById = new Map(entities.map((entity) => [entity.id, entity.label] as const));

  return (
    <aside aria-label="Инструменты связей" className={styles.nodeInspector} role="complementary">
      <header className={styles.inspectorHeader}>
        <div className={styles.inspectorTitle}>
          <span className={styles.kicker}>карта отношений</span>
          <h2>Связи</h2>
        </div>
        <IconButton label="Закрыть инструменты связей" onClick={onClose}>
          <X size={17} aria-hidden="true" />
        </IconButton>
      </header>
      <div className={styles.inspectorTabs} role="tablist" aria-label="Режим инструментов связей">
        <button aria-selected="true" role="tab" type="button">
          Тулы
        </button>
      </div>
      <div className={styles.inspectorBody}>
        <section className={styles.inspectorBlock}>
          <h3>Черновик</h3>
          <p>AI-тулы читают черновик и создают связи только между уже существующими сущностями.</p>
          <div className={styles.relationDraftToolList}>
            {relationTools.map((tool) => (
              <button
                aria-label={tool.buttonLabel}
                className={styles.relationDraftToolButton}
                disabled={isExtractingRelations}
                key={tool.id}
                onClick={() => onCreateRelationsFromDraft(tool.id)}
                type="button"
              >
                <WandSparkles size={16} aria-hidden="true" />
                <span>
                  <strong>{tool.buttonLabel}</strong>
                  <small>{tool.description}</small>
                </span>
              </button>
            ))}
          </div>
        </section>
        <section className={styles.inspectorBlock}>
          <h3>Существующие связи</h3>
          {relations.length > 0 ? (
            <div className={styles.relationToolList}>
              {relations.map((relation) => {
                const title = getRelationDisplayTitle(relation);
                const details = getRelationDisplayDetails(relation, entityLabelById);

                return (
                  <article className={styles.relationToolItem} key={relation.id}>
                    <button
                      className={styles.relationToolOpenButton}
                      onClick={() => onRelationOpen(relation.id)}
                      type="button"
                    >
                      <strong>{title}</strong>
                      <span>{details}</span>
                    </button>
                    <IconButton
                      className={styles.relationToolDeleteButton}
                      label={`Удалить связь ${title}: ${details}`}
                      onClick={() => onRelationDeleteRequest(relation.id)}
                      tone="danger"
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </IconButton>
                  </article>
                );
              })}
            </div>
          ) : (
            <p>Пока нет связей между сущностями.</p>
          )}
        </section>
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

function DeleteHubRelationDialog({
  errorMessage,
  isDeleting,
  onCancel,
  onConfirm,
  relationDetails,
  relationTitle,
}: {
  readonly errorMessage: string;
  readonly isDeleting: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly relationDetails: string;
  readonly relationTitle: string;
}): JSX.Element {
  return (
    <ModalBackdrop>
      <ModalDialog labelledBy="delete-hub-relation-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onCancel}
          title="Удалить связь?"
          titleId="delete-hub-relation-title"
        />
        <ModalBody>
          <p>
            Связь <strong>{relationTitle}</strong> ({relationDetails}) будет архивирована и исчезнет с
            карты отношений.
          </p>
          {errorMessage.length > 0 ? (
            <p className={styles.dialogError} role="alert">
              {errorMessage}
            </p>
          ) : null}
        </ModalBody>
        <ModalFooter>
          <Button disabled={isDeleting} onClick={onCancel} variant="ghost">
            Отмена
          </Button>
          <Button disabled={isDeleting} onClick={onConfirm} variant="primary">
            <Trash2 size={16} aria-hidden="true" />
            {isDeleting ? 'Удаляю...' : 'Удалить'}
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

function StoryReadinessAuditDialog({
  onClose,
  state,
}: {
  readonly onClose: () => void;
  readonly state: ReadinessAuditState;
}): JSX.Element {
  const contentLines =
    state.stage === 'done'
      ? state.content
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
      : [];

  return (
    <ModalBackdrop>
      <ModalDialog labelledBy="story-readiness-audit-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onClose}
          title="Аудит готовности к сценам"
          titleId="story-readiness-audit-title"
        />
        <ModalBody>
          {state.stage === 'running' ? <p>{state.message}</p> : null}
          {state.stage === 'error' ? (
            <p className={styles.dialogError} role="alert">
              {state.message}
            </p>
          ) : null}
          {state.stage === 'done' ? (
            <div className={styles.auditResult}>
              {contentLines.map((line, index) => (
                <p key={`${index}-${line}`}>{line}</p>
              ))}
            </div>
          ) : null}
        </ModalBody>
        <ModalFooter>
          <Button disabled={state.stage === 'running'} onClick={onClose} variant="primary">
            Закрыть
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

function createRelationDeleteTarget({
  entities,
  relation,
}: {
  readonly entities: readonly StoryCodexEntity[];
  readonly relation: StoryCodexRelation | null;
}): RelationDeleteTarget | null {
  if (relation === null) {
    return null;
  }

  const entityLabelById = new Map(entities.map((entity) => [entity.id, entity.label] as const));

  return {
    details: getRelationDisplayDetails(relation, entityLabelById),
    id: relation.id,
    title: getRelationDisplayTitle(relation),
  };
}

function getRelationDisplayTitle(relation: StoryCodexRelation): string {
  return normalizeInlineText(relation.relationType) || 'связь';
}

function getRelationDisplayDetails(
  relation: StoryCodexRelation,
  entityLabelById: ReadonlyMap<string, string>,
): string {
  return `${entityLabelById.get(relation.sourceEntityId) ?? 'Сущность'} -> ${
    entityLabelById.get(relation.targetEntityId) ?? 'Сущность'
  }`;
}

function StoryLayerToolsSidebar({
  actionStatus,
  canCreateEntity,
  canExtractCanon,
  canExtractCharacters,
  canExtractGroups,
  canExtractLocations,
  canExtractStorylines,
  canOpenProfileFields,
  createEntityLabel,
  isCreatingEntity,
  isExtractingCanon,
  isExtractingCharacters,
  isExtractingGroups,
  isExtractingLocations,
  isExtractingStorylines,
  isRunningReadinessAudit,
  layer,
  mode,
  onCreateCanonFromDraft,
  onCreateCharactersFromDraft,
  onCreateEntity,
  onCreateGroupsFromDraft,
  onCreateLocationsFromDraft,
  onCreateStorylinesFromDraft,
  onClose,
  onModeChange,
  onProfileFieldsOpen,
  onRunReadinessAudit,
  profileFieldsLabel,
}: {
  readonly actionStatus: StoryLayerActionStatus | null;
  readonly canCreateEntity: boolean;
  readonly canExtractCanon: boolean;
  readonly canExtractCharacters: boolean;
  readonly canExtractGroups: boolean;
  readonly canExtractLocations: boolean;
  readonly canExtractStorylines: boolean;
  readonly canOpenProfileFields: boolean;
  readonly createEntityLabel: string;
  readonly isCreatingEntity: boolean;
  readonly isExtractingCanon: boolean;
  readonly isExtractingCharacters: boolean;
  readonly isExtractingGroups: boolean;
  readonly isExtractingLocations: boolean;
  readonly isExtractingStorylines: boolean;
  readonly isRunningReadinessAudit: boolean;
  readonly layer: StoryHubLayer;
  readonly mode: StoryLayerSidebarMode;
  readonly onCreateCanonFromDraft: () => void;
  readonly onCreateCharactersFromDraft: () => void;
  readonly onCreateEntity: () => void;
  readonly onCreateGroupsFromDraft: () => void;
  readonly onCreateLocationsFromDraft: () => void;
  readonly onCreateStorylinesFromDraft: () => void;
  readonly onClose: () => void;
  readonly onModeChange: (mode: StoryLayerSidebarMode) => void;
  readonly onProfileFieldsOpen: () => void;
  readonly onRunReadinessAudit: () => void;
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
            <section className={styles.inspectorBlock}>
              <h3>Перед сценами</h3>
              <p>
                AI-аудит проверяет, хватает ли черновика, сущностей, связей и линий истории для
                первых сцен.
              </p>
              <Button
                disabled={isRunningReadinessAudit}
                onClick={onRunReadinessAudit}
                variant="secondary"
              >
                <WandSparkles size={16} aria-hidden="true" />
                {isRunningReadinessAudit ? 'Проверяю...' : 'Проверить готовность к сценам'}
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
            {canExtractCanon ? (
              <section className={styles.inspectorBlock}>
                <h3>Черновик</h3>
                <p>
                  AI-тул слоя: модель читает черновик, отделяет принятые факты от вопросов и
                  создает выбранные факты канона в кодексе.
                </p>
                <Button
                  disabled={isExtractingCanon}
                  onClick={onCreateCanonFromDraft}
                  variant="primary"
                >
                  <WandSparkles size={16} aria-hidden="true" />
                  {isExtractingCanon ? 'Создаю...' : 'Создать факты канона из черновика'}
                </Button>
              </section>
            ) : null}
            {canExtractStorylines ? (
              <section className={styles.inspectorBlock}>
                <h3>Черновик</h3>
                <p>
                  AI-тул слоя: модель читает черновик, отделяет сюжетные линии от сущностей и
                  создает выбранные линии истории в кодексе.
                </p>
                <Button
                  disabled={isExtractingStorylines}
                  onClick={onCreateStorylinesFromDraft}
                  variant="primary"
                >
                  <WandSparkles size={16} aria-hidden="true" />
                  {isExtractingStorylines ? 'Создаю...' : 'Создать линии из черновика'}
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
        openLabel: `Открыть связь ${edge.label}`,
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
  sessions,
  storySetup,
}: {
  readonly entities: readonly StoryCodexEntity[];
  readonly sessions: readonly StoryHubSession[];
  readonly storySetup: StorySetup;
}): readonly StoryMapNode[] {
  const layerIndexes = new Map<StoryHubLayerId, number>();
  const draftNode = createDraftStoryMapNode({ layerIndexes, storySetup });
  const entityNodes = entities.map((entity) => createEntityStoryMapNode(entity, layerIndexes));
  const sceneNodes = sessions
    .filter(isStorySceneSession)
    .map((session) => createSceneStoryMapNode(session, layerIndexes));

  return draftNode ? [draftNode, ...entityNodes, ...sceneNodes] : [...entityNodes, ...sceneNodes];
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
      'fact',
      'publicDescription',
      'dramatic_question',
      'engine',
      'role',
      'conflict',
      'stakes',
      'beats',
      'progression',
      'members_summary',
      'dynamics',
      'notes',
    ]) ||
    'Сводка пока не заполнена.';
  const detail =
    getFirstRecordText(attributes, [
      'description',
      'fact',
      'extras',
      'implications',
      'members_summary',
      'dynamics',
      'rules',
      'conflicts',
      'dramatic_question',
      'engine',
      'stakes',
      'beats',
      'progression',
      'entry_point',
      'resolution_options',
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

function createSceneStoryMapNode(
  session: StoryHubSession,
  layerIndexes: Map<StoryHubLayerId, number>,
): StoryMapNode {
  const storySettings = toRecord(toRecord(session.settings).story);
  const sceneSetup = toRecord(storySettings.sceneSetup);
  const openingSituation = getRecordString(sceneSetup, 'openingSituation');
  const location = getRecordString(sceneSetup, 'location');
  const phase = getRecordString(storySettings, 'phase') || 'draft';
  const summary =
    normalizeInlineText(openingSituation) ||
    (phase === 'draft' ? 'Подготовка сцены еще не заполнена.' : 'Сцена готова к игре.');
  const details = [
    location ? `Место: ${location}.` : '',
    openingSituation || 'Стартовая ситуация пока не задана.',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    detail: details,
    id: session.id,
    layerId: 'scenes',
    openLabel: 'Открыть сцену',
    position: takeStoryMapNodePosition('scenes', layerIndexes),
    summary: truncateStoryMapText(summary, 120),
    title: session.title,
    tone: 'scene',
    typeLabel: 'сцена',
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

  if (kindId === 'rule') {
    return 'canon';
  }

  if (kindId === 'quest') {
    return 'storylines';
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

  if (layerId === 'canon') {
    return 'rule';
  }

  if (layerId === 'storylines') {
    return 'quest';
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
    case 'canon':
      return 'Настроить поля канона';
    case 'storylines':
      return 'Настроить поля линий истории';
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
    case 'canon':
      return 'Создать факт канона';
    case 'storylines':
      return 'Создать линию истории';
    case 'scenes':
      return 'Создать сцену';
    default:
      return 'Создать сущность';
  }
}

function createDefaultStorySceneTitle(sessions: readonly StoryHubSession[]): string {
  const sceneCount = sessions.filter(isStorySceneSession).length;

  return `Сцена ${sceneCount + 1}`;
}

function isStorySceneSession(session: StoryHubSession): boolean {
  const settings = toRecord(session.settings);
  const storySettings = toRecord(settings.story);

  return getRecordString(storySettings, 'sessionKind') === 'scene';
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

  const baseLabel =
    kindId === 'character'
      ? 'Новый персонаж'
      : kindId === 'rule'
        ? 'Новый факт'
        : kindId === 'quest'
          ? 'Новая линия'
          : 'Новая локация';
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

  if (kindId === 'rule') {
    return 'canon';
  }

  if (kindId === 'quest') {
    return 'storyline';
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

  if (kindId === 'rule') {
    return 'Открыть экран факта канона';
  }

  if (kindId === 'quest') {
    return 'Открыть экран линии истории';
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
      return 'канон';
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

type RelationExtractionCandidate = {
  readonly evidence: string;
  readonly id: string;
  readonly label: string;
  readonly name: string;
  readonly relationType: string;
  readonly sourceEntityId: string;
  readonly sourceLabel: string;
  readonly strength: number;
  readonly targetEntityId: string;
  readonly targetLabel: string;
};

type RelationExtractionProfile = {
  readonly attributes: Record<string, JsonValue>;
  readonly candidateId: string;
  readonly label: string;
  readonly profileProse: string;
  readonly relationType: string;
  readonly sourceEntityId: string;
  readonly strength: number;
  readonly summary: string;
  readonly targetEntityId: string;
};

type CharacterCandidateToolCall = {
  readonly candidates: readonly CharacterExtractionCandidate[];
  readonly summary: string;
};
type LocationCandidateToolCall = CharacterCandidateToolCall;
type GroupCandidateToolCall = CharacterCandidateToolCall;
type CanonCandidateToolCall = CharacterCandidateToolCall;
type StorylineCandidateToolCall = CharacterCandidateToolCall;

type RelationCandidateToolCall = {
  readonly candidates: readonly RelationExtractionCandidate[];
  readonly summary: string;
};

type NormalizedRelationProfile = {
  readonly attributes: Record<string, JsonValue>;
  readonly label: string;
  readonly relationType: string;
  readonly sourceEntityId: string;
  readonly strength: number;
  readonly summary: string;
  readonly targetEntityId: string;
};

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
type ExtractedCanonFact = {
  readonly contradictions: string;
  readonly evidence: string;
  readonly extras: string;
  readonly extraAttributes: Record<string, string>;
  readonly fact: string;
  readonly implications: string;
  readonly label: string;
  readonly name: string;
  readonly scope: string;
  readonly source: string;
  readonly sourceNodeId: string;
  readonly status: string;
  readonly summary: string;
};

type ExtractedStoryline = {
  readonly beats: string;
  readonly dramaticQuestion: string;
  readonly engine: string;
  readonly entryPoint: string;
  readonly extras: string;
  readonly extraAttributes: Record<string, string>;
  readonly label: string;
  readonly name: string;
  readonly relatedEntities: string;
  readonly resolutionOptions: string;
  readonly sourceNodeId: string;
  readonly stakes: string;
  readonly state: string;
  readonly summary: string;
};

type ExtractedRelationProfile = {
  readonly dynamics: string;
  readonly evidence: string;
  readonly relationType: string;
  readonly sourceEntityId: string;
  readonly strength: number;
  readonly summary: string;
  readonly targetEntityId: string;
  readonly tension: string;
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
    'Твоя задача - извлечь из черновика интерактивной истории возможных персонажей.',
    'Это первый, черновой проход. Не ограничивай себя слишком строго: финальная проверка будет отдельным проходом.',
    'Сейчас важно не пропустить людей и человекоподобных участников, которые логически важны для истории, конфликта, отношений или будущих сцен.',
    'Следуй не только буквальному тексту, но и логике истории в нем.',
    '',
    'Не возвращай JSON. Верни структурированный текст, удобный для последующего строгого форматирования.',
    '',
    'Формат ответа:',
    '- Имя или рабочее обозначение персонажа',
    '  Почему это персонаж: коротко объясни роль в истории.',
    '  Основание: фрагмент черновика или логика истории.',
    '  Явность: назван прямо / выведен из логики текста / спорный кандидат.',
    '',
    'Правила:',
    '- Не создавай дублей существующих персонажей. Если персонаж уже есть, пропусти его.',
    '- Один кандидат обычно должен быть одним человеком или отдельным персонажем.',
    '- Если персонаж назван в черновике явно, сохраняй имя из черновика.',
    '- Не переименовывай, не сокращай, не меняй пол, не используй клички и уменьшительные формы: Алиса остается Алиса, не Алочка и не Аля.',
    '- Если запись содержит группу людей вроде "Бабушка и Дедушка", верни ее как спорную запись и укажи, что там несколько отдельных персонажей: следующий проход разделит.',
    '- Можно включать роли вроде "староста", "девочка", "сосед", если это отдельный участник истории, даже если имя еще не задано.',
    '- Спорных, но логически полезных персонажей лучше включить и пометить как спорных: следующий проход отфильтрует лишнее.',
    '- Не описывай профиль персонажа подробно. Сейчас нужен только список возможных кандидатов и основания.',
    '',
    `Проект: ${project.title}`,
    `Существующие персонажи: ${existingCharacters || 'нет'}`,
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createCharacterCandidateValidationSystemPrompt({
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
  const existingCharacters = formatExistingCharacterNames(entities);

  return [
    'Ты строгий валидатор и JSON-formatter для извлечения персонажей из черновика истории.',
    'Это второй проход: на входе есть свободный текст первого прохода и полный черновик.',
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
    '- Проверь текстовых кандидатов первого прохода по черновику, исправь переименования и верни финальный список для пользователя.',
    '- Если первый проход пропустил очевидного персонажа из черновика, можно добавить его в финальный список.',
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
    'Текстовый результат первого прохода:',
    scoutText.trim() || 'Первый проход не вернул текстовых кандидатов.',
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
    'Твоя задача - извлечь из черновика интерактивной истории возможные локации.',
    'Это первый, черновой проход. Не ограничивай себя слишком строго: финальная проверка будет отдельным проходом.',
    'Сейчас важно не пропустить места, которые логически важны для истории, маршрутов, быта, конфликта или будущих сцен.',
    'Следуй не только буквальному тексту, но и логике истории в нем.',
    '',
    'Не возвращай JSON. Верни структурированный текст, удобный для последующего строгого форматирования.',
    '',
    'Формат ответа:',
    '- Название или рабочее название локации',
    '  Почему это локация: коротко объясни роль места в истории.',
    '  Основание: фрагмент черновика или логика истории.',
    '  Явность: названа прямо / выведена из логики текста / спорный кандидат.',
    '',
    'Правила:',
    '- Не создавай дублей существующих локаций. Если локация уже есть, пропусти ее.',
    '- Один кандидат обычно должен быть одним отдельным местом, маршрутом, зданием, территорией или точкой событий.',
    '- Извлекай базовые места проживания и регулярного пребывания героев: дом, квартира, база, штаб, школа, магазин, даже если это бытовое название, а не красивый топоним.',
    '- Если место названо в черновике явно, сохраняй формулировку из черновика.',
    '- Не переименовывай и не украшай: Дом бабушки остается Дом бабушки, не Усадьба бабушки.',
    '- "Дом бабушки и дедушки" считай одной локацией: это один дом с двумя хозяевами, его нельзя выбрасывать или делить из-за "и".',
    '- Если "и" соединяет владельцев, жителей или родственников внутри одного места, оставь одну локацию.',
    '- Если "и" соединяет два самостоятельных места, пометь это как спорный агрегат: следующий проход разделит.',
    '- Спорные, но логически полезные локации лучше включить и пометить как спорные: следующий проход отфильтрует лишнее.',
    '- Не описывай профиль локации подробно. Сейчас нужен только список возможных кандидатов и основания.',
    '',
    `Проект: ${project.title}`,
    `Существующие локации: ${existingLocations || 'нет'}`,
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createLocationCandidateValidationSystemPrompt({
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
  const existingLocations = formatExistingLocationNames(entities);

  return [
    'Ты строгий валидатор и JSON-formatter для извлечения локаций из черновика истории.',
    'Это второй проход: на входе есть свободный текст первого прохода и полный черновик.',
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
    '- Проверь текстовых кандидатов первого прохода по черновику, исправь переименования и верни финальный список для пользователя.',
    '- Если первый проход пропустил очевидную локацию из черновика, можно добавить ее в финальный список.',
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
    'Текстовый результат первого прохода:',
    scoutText.trim() || 'Первый проход не вернул текстовых кандидатов.',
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

function createCanonCandidateSearchSystemPrompt({
  draftMarkdown,
  entities,
  project,
}: {
  readonly draftMarkdown: string;
  readonly entities: readonly StoryCodexEntity[];
  readonly project: StoryProject;
}): string {
  const existingFacts = formatExistingCanonNames(entities);

  return [
    'Твоя задача - извлечь из черновика интерактивной истории возможные факты канона.',
    'Это первый, черновой проход. Не ограничивай себя слишком строго: финальная проверка будет отдельным проходом.',
    'Сейчас важно не пропустить утверждения, которые логически ограничивают историю, тайны, правила мира, стартовые условия или будущие сцены.',
    'Следуй не только буквальному тексту, но и логике истории в нем.',
    'Канон не является слоем персонажей, локаций, групп, связей, жанров или параметров истории.',
    'Не возвращай имена персонажей, названия локаций или группы как кандидатов канона. Для них есть отдельные слои.',
    'Отношения и динамика между персонажами не являются каноном сами по себе: это будущий слой связей или краткие поля профиля.',
    '',
    'Не возвращай JSON. Верни структурированный текст, удобный для последующего строгого форматирования.',
    '',
    'Формат ответа:',
    '- Короткое название факта',
    '  Почему это канон: коротко объясни, что этот факт фиксирует или ограничивает.',
    '  Основание: фрагмент черновика или логика истории.',
    '  Явность: назван прямо / выведен из логики текста / спорный кандидат.',
    '',
    'Правила:',
    '- Не создавай дублей существующих фактов канона. Если факт уже есть, пропусти его.',
    '- Канон - это атомарное утверждение о мире или истории, которое нужно помнить и не переписывать случайно.',
    '- Хорошие кандидаты: кто куда едет или не едет, что уже решено, запреты, тайны, устойчивые правила, стартовые условия, неизменные ограничения.',
    '- Плохие кандидаты: "Максим", "Алина", "Дядя Ваня", "Староста", "Дом бабушки", "Отношение родителей к детям". Это сущности или связи, а не факты канона.',
    '- Хорошая переформулировка: не "Максим", а "Повествование ведется от лица Максима"; не "Алина", а "Алина старше Максима на два года"; не "Дом бабушки", а "Дети летом живут у бабушки и дедушки".',
    '- Не включай открытые вопросы, варианты финала, пожелания автора, инструкции агенту и временные черновые идеи как канон.',
    '- Если факт в черновике сформулирован явно, сохраняй смысл точно и не делай его красивее ценой смысла.',
    '- Спорные, но логически полезные факты лучше включить и пометить как спорные: следующий проход отфильтрует лишнее.',
    '- Не описывай профиль факта подробно. Сейчас нужен только список возможных кандидатов и основания.',
    '',
    `Проект: ${project.title}`,
    `Существующие факты канона: ${existingFacts || 'нет'}`,
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createCanonCandidateValidationSystemPrompt({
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
  const existingFacts = formatExistingCanonNames(entities);

  return [
    'Ты строгий валидатор и JSON-formatter для извлечения фактов канона из черновика истории.',
    'Это второй проход: на входе есть свободный текст первого прохода и полный черновик.',
    'Качество важнее скорости и экономии токенов. Семантические решения принимает модель, а не regex в коде.',
    '',
    'Верни только JSON. Не добавляй Markdown, пояснения до JSON или текст после JSON.',
    `Имя tool: ${STORY_CANON_VALIDATE_CANDIDATES_TOOL_NAME}`,
    '',
    'Формат ответа:',
    '{',
    `  "tool": "${STORY_CANON_VALIDATE_CANDIDATES_TOOL_NAME}",`,
    '  "summary": "коротко что исправил",',
    '  "candidates": [',
    '    {',
    '      "name": "короткое точное название факта",',
    '      "label": "то же самое, что name",',
    '      "evidence": "фрагмент черновика, на котором основан факт"',
    '    }',
    '  ]',
    '}',
    '',
    'Правила валидации:',
    '- Проверь текстовые кандидаты первого прохода по черновику, исправь расплывчатые формулировки и верни финальный список для пользователя.',
    '- Если первый проход пропустил очевидный факт канона из черновика, можно добавить его в финальный список.',
    '- Не создавай дублей существующих фактов канона. Если факт уже есть, пропусти его.',
    '- Один candidate = один отдельный факт канона.',
    '- Канон не является слоем персонажей, локаций, групп или связей. Удали кандидатов, которые являются именем персонажа, названием места, названием группы или социальной связью.',
    '- Отношения и динамика между персонажами не являются каноном сами по себе. Не включай "отношение родителей к детям", "конфликт брата и сестры" и похожие summary связей.',
    '- Если кандидат полезен, но назван как сущность, оставь его только после превращения в атомарное утверждение: не "Максим", а "Максим ведет повествование от первого лица".',
    '- Не включай открытые вопросы, варианты финала, пожелания автора, инструкции агенту и временные черновые идеи.',
    '- label должен совпадать с name.',
    '- Не возвращай оценки уверенности, вероятности, баллы или проценты.',
    '- В candidates возвращай только name, label и evidence. Не вкладывай profile, attributes, relations или другие глубокие объекты.',
    '- Если кандидат не является фактом канона, просто не включай его в финальный список.',
    '',
    `Проект: ${project.title}`,
    `Существующие факты канона: ${existingFacts || 'нет'}`,
    '',
    'Текстовый результат первого прохода:',
    scoutText.trim() || 'Первый проход не вернул текстовых кандидатов.',
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createCanonProfileProseSystemPrompt({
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
    'Ты AI-помощник слоя канона в Story Hub. Это третий, творческий проход.',
    'Сейчас нужно составить цельный профиль одного факта канона в прозе на основании черновика и схемы полей.',
    '',
    'Не возвращай JSON в этом проходе. Пиши обычный текст, который потом будет нормализован отдельным строгим проходом.',
    'Можно аккуратно додумывать последствия факта, если они логически следуют из черновика и не противоречат ему.',
    '',
    `Проект: ${project.title}`,
    `Факт канона: ${candidate === null ? 'первый выбранный факт' : candidate.name}`,
    `Основание: ${candidate === null ? 'нет' : candidate.evidence || candidate.label}`,
    '',
    'Поля, которые нужны карточке:',
    formatStoryProfileFieldsForPrompt(profileFields, 'rule'),
    '',
    'Рекомендации:',
    '- Отличай канон от вопроса: факт должен быть утверждением, а не вариантом, задачей или пожеланием.',
    '- fact формулируй максимально точно: что именно принято и что нельзя случайно изменить.',
    '- implications фиксируют последствия для будущих сцен, связей и генерации.',
    '- contradictions используй только если видишь риск конфликта с черновиком или уже созданными сущностями.',
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createCanonProfileNormalizationSystemPrompt({
  candidate,
  profileFields,
  profileProse,
}: {
  readonly candidate: CharacterExtractionCandidate;
  readonly profileFields: readonly StoryProfileField[];
  readonly profileProse: string;
}): string {
  return [
    'Ты AI-тул слоя канона в Story Hub. Это четвертый, строгий проход: нормализовать готовую прозу в плоскую карточку для базы.',
    '',
    'Верни только JSON. Не добавляй Markdown, пояснения до JSON или текст после JSON.',
    `Имя tool: ${STORY_CANON_NORMALIZE_TOOL_NAME}`,
    '',
    'Формат ответа:',
    '{',
    `  "tool": "${STORY_CANON_NORMALIZE_TOOL_NAME}",`,
    '  "summary": "1 фраза для карточки",',
    '  "fact": {',
    `    "name": ${JSON.stringify(candidate.name)},`,
    `    "label": ${JSON.stringify(candidate.name)},`,
    `    "sourceNodeId": "${candidate.id}",`,
    '    "summary": "1 фраза о факте",',
    '    "fact": "точная формулировка принятого факта",',
    '    "status": "принято",',
    '    "scope": "семья; стартовые условия; деревня",',
    '    "source": "черновик; прямое утверждение",',
    '    "evidence": "фрагмент или короткое основание",',
    '    "implications": "что факт меняет или ограничивает",',
    '    "contradictions": "потенциальные конфликты или пусто",',
    '    "extras": "сдержанные дополнительные заметки"',
    '  }',
    '}',
    '',
    'Правила структуры:',
    '- Не вкладывай arguments, profile, attributes, patch, relations или другие глубокие объекты. Допустима глубина только tool -> fact -> scalar field.',
    '- Значения полей должны быть строками, числами или короткими списками строк. Если используешь список, он будет превращен в compact tags через "; ".',
    '- Не придумывай новый факт: нормализуй только указанного кандидата.',
    '- summary держи короткой, без длинной прозы.',
    `- name и label должны быть ровно ${JSON.stringify(candidate.name)}. Не переименовывай факт: приложение само решит отображение.`,
    '- sourceNodeId должен быть ровно sourceNodeId из примера, без изменений.',
    '- В JSON не возвращай storyCanonProfileVersion и profileStatus: приложение добавит системные поля само.',
    '- Если статус сомнительный, лучше ставь "гипотеза", но не превращай открытый вопрос в канон.',
    '',
    'Доступные поля карточки:',
    formatStoryProfileFieldsForPrompt(profileFields, 'rule'),
    '',
    `Кандидат: ${candidate.name}`,
    `Основание: ${candidate.evidence || candidate.label}`,
    '',
    'Профиль в прозе:',
    profileProse,
  ].join('\n');
}

function createStorylineCandidateSearchSystemPrompt({
  draftMarkdown,
  entities,
  project,
}: {
  readonly draftMarkdown: string;
  readonly entities: readonly StoryCodexEntity[];
  readonly project: StoryProject;
}): string {
  const existingStorylines = formatExistingStorylineNames(entities);
  const existingNonStorylineEntities = formatExistingNonStorylineNames(entities);

  return [
    'Твоя задача - извлечь из черновика интерактивной истории возможные сюжетные линии.',
    'Это первый, черновой проход, поэтому не ограничивай себя слишком сильно в выборе кандидатов.',
    'Следуй не только буквальному тексту, но и логике истории в нем: конфликтам, тайнам, эмоциональным аркам, нерешенным вопросам и линиям последствий.',
    '',
    'Не возвращай JSON в этом проходе. Верни структурированный текст со списком кандидатов и основаниями.',
    'Сюжетные линии не являются персонажами, группами, локациями или каноном. Не превращай место, человека или факт в линию истории.',
    'Хорошая линия истории отвечает на вопрос: что будет развиваться через несколько сцен и почему игроку важно это отслеживать.',
    '',
    `Проект: ${project.title}`,
    `Существующие линии истории: ${existingStorylines || 'нет'}`,
    `Уже существующие персонажи, группы, локации и канон: ${existingNonStorylineEntities || 'нет'}`,
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createStorylineCandidateValidationSystemPrompt({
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
  const existingStorylines = formatExistingStorylineNames(entities);
  const existingNonStorylineEntities = formatExistingNonStorylineNames(entities);

  return [
    'Ты строгий валидатор и JSON-formatter для извлечения сюжетных линий из черновика истории.',
    'Это второй проход: на входе есть свободный текст первого прохода и полный черновик.',
    'Качество важнее скорости и экономии токенов. Семантические решения принимает модель, а не regex в коде.',
    '',
    'Верни только JSON. Не добавляй Markdown, пояснения до JSON или текст после JSON.',
    `Имя tool: ${STORY_STORYLINE_VALIDATE_CANDIDATES_TOOL_NAME}`,
    '',
    'Формат ответа:',
    '{',
    `  "tool": "${STORY_STORYLINE_VALIDATE_CANDIDATES_TOOL_NAME}",`,
    '  "summary": "коротко что исправил",',
    '  "candidates": [',
    '    {',
    '      "name": "название линии истории",',
    '      "label": "то же самое, что name",',
    '      "evidence": "почему это именно развивающаяся сюжетная линия"',
    '    }',
    '  ]',
    '}',
    '',
    'Правила валидации:',
    '- Проверь текстовых кандидатов первого прохода по черновику, исправь лишнее и верни финальный список для пользователя.',
    '- Если первый проход пропустил очевидную линию истории, можно добавить ее в финальный список.',
    '- Не создавай дублей существующих линий истории. Если линия уже есть, пропусти ее.',
    '- Не возвращай персонажей, группы, локации или факты канона как линии истории.',
    '- Кандидат вроде "Дом бабушки" является локацией, а не линией истории, если нет самостоятельного развивающегося конфликта вокруг дома.',
    '- Кандидат вроде "Максим", "Алина", "Семья Максима", "Деревня" или "Родители не едут" не является линией истории.',
    '- Линия может быть эмоциональной аркой, тайной, конфликтом, расследованием, долгим выбором, социальной динамикой или цепочкой последствий.',
    '- name и label должны совпадать. Не возвращай оценки уверенности, вероятности, баллы или проценты.',
    '- В candidates возвращай только name, label и evidence. Не вкладывай profile, attributes, relations или другие глубокие объекты.',
    '',
    `Проект: ${project.title}`,
    `Существующие линии истории: ${existingStorylines || 'нет'}`,
    `Уже существующие персонажи, группы, локации и канон: ${existingNonStorylineEntities || 'нет'}`,
    '',
    'Текстовый результат первого прохода:',
    scoutText.trim() || 'Первый проход не вернул текстовых кандидатов.',
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createStorylineProfileProseSystemPrompt({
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
    'Ты AI-помощник слоя линий истории в Story Hub. Это третий, творческий проход.',
    'Сейчас нужно составить цельный профиль одной сюжетной линии в прозе на основании черновика и схемы полей.',
    '',
    'Не возвращай JSON в этом проходе. Пиши обычный текст, который потом будет нормализован отдельным строгим проходом.',
    'Можно аккуратно додумывать недостающие детали, если они логически следуют из черновика и помогают будущим сценам.',
    '',
    `Проект: ${project.title}`,
    `Линия истории: ${candidate === null ? 'первая выбранная линия' : candidate.name}`,
    `Основание: ${candidate === null ? 'нет' : candidate.evidence || candidate.label}`,
    '',
    'Поля, которые нужны карточке:',
    formatStoryProfileFieldsForPrompt(profileFields, 'quest'),
    '',
    'Рекомендации:',
    '- dramatic_question формулируй как открытый вопрос, который сцены будут постепенно проверять.',
    '- engine пиши как compact tag-list: конфликт, желание, тайна, давление или нерешенная проблема.',
    '- Отделяй stakes от engine: ставки показывают, что будет потеряно или выиграно.',
    '- beats пиши compact tag-list через "; ": старт, проверка, осложнение, перелом, возможный выход.',
    '- resolution_options фиксируй как варианты, а не единственный финал, если исход зависит от игрока.',
    '- related_entities перечисляй уже известные сущности, которые помогают привязать линию к карте.',
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createStorylineProfileNormalizationSystemPrompt({
  candidate,
  profileFields,
  profileProse,
}: {
  readonly candidate: CharacterExtractionCandidate;
  readonly profileFields: readonly StoryProfileField[];
  readonly profileProse: string;
}): string {
  return [
    'Ты AI-тул слоя линий истории в Story Hub. Это четвертый, строгий проход: нормализовать готовую прозу в плоскую карточку для базы.',
    '',
    'Верни только JSON. Не добавляй Markdown, пояснения до JSON или текст после JSON.',
    `Имя tool: ${STORY_STORYLINE_NORMALIZE_TOOL_NAME}`,
    '',
    'Формат ответа:',
    '{',
    `  "tool": "${STORY_STORYLINE_NORMALIZE_TOOL_NAME}",`,
    '  "summary": "1 фраза для карточки",',
    '  "storyline": {',
    '    "name": "название линии истории",',
    '    "label": "короткая UI-метка",',
    '    "summary": "1 фраза о сути линии",',
    '    "dramatic_question": "какой вопрос линия должна проверить в сценах",',
    '    "engine": "конфликт; желание; тайна; давление",',
    '    "stakes": "что можно потерять; что можно обрести",',
    '    "entry_point": "с чего линия входит в историю",',
    '    "beats": "старт; проверка; осложнение; перелом; возможный выход",',
    '    "resolution_options": "мирное закрытие; болезненный разрыв; отложенная развязка",',
    '    "related_entities": "Максим; Алина; Дом бабушки",',
    '    "state": "черновик",',
    '    "extras": "сдержанные дополнительные заметки"',
    '  }',
    '}',
    '',
    'Правила структуры:',
    '- Не вкладывай arguments, profile, attributes, patch, relations или другие глубокие объекты. Допустима глубина только tool -> storyline -> scalar field.',
    '- Значения полей должны быть строками, числами или короткими списками строк. Если используешь список, он будет превращен в compact tags через "; ".',
    '- Не придумывай новую линию: нормализуй только указанного кандидата.',
    '- summary держи короткой, без длинной прозы.',
    `- name и label должны быть ровно ${JSON.stringify(candidate.name)}. Не переименовывай линию: приложение само решит отображение.`,
    '- sourceNodeId должен быть ровно sourceNodeId из примера, без изменений.',
    '- В JSON не возвращай storyLineProfileVersion и profileStatus: приложение добавит системные поля само.',
    '',
    'Доступные поля карточки:',
    formatStoryProfileFieldsForPrompt(profileFields, 'quest'),
    '',
    `Кандидат: ${candidate.name}`,
    `Основание: ${candidate.evidence || candidate.label}`,
    '',
    'Профиль в прозе:',
    profileProse,
  ].join('\n');
}

function createStoryReadinessAuditSystemPrompt({ project }: { readonly project: StoryProject }): string {
  return [
    'Ты аудитор готовности интерактивной истории к переходу от подготовки к первым сценам.',
    'Твоя задача - найти сильные стороны, критичные пробелы и ближайшие действия перед созданием сцен.',
    'Работай строго по текущему снимку проекта. Не используй память прошлых запусков и не делай вид, что знаешь данные вне запроса.',
    'Учитывай жанровую динамику: это не фиксированный жанр, а интерактивная рамка переходов между базовым режимом и скрытым жанровым слоем.',
    'Не считай скрытый жанровый слой противоречием сам по себе. Пробелом является отсутствие понятных триггеров эскалации, деэскалации, верхней границы или правила рассказчика.',
    'Если скрытый слой может стать хоррором, не требуй объявлять всю историю хоррором: оцени, достаточно ли описаны условия, при которых тон имеет право темнеть.',
    '',
    'Ответь коротко, но предметно:',
    '- Готовность к сценам: низкая / средняя / высокая.',
    '- Сильные стороны.',
    '- Пробелы.',
    '- Что сделать перед первой сценой.',
    '- Что можно отложить.',
    '',
    `Проект: ${project.title}`,
  ].join('\n');
}

function createStoryReadinessAuditUserPrompt({
  entities,
  project,
  relations,
  storySetup,
}: {
  readonly entities: readonly StoryCodexEntity[];
  readonly project: StoryProject;
  readonly relations: readonly StoryCodexRelation[];
  readonly storySetup: StorySetup;
}): string {
  return [
    `Проект: ${project.title}`,
    '',
    'Проверь, готова ли эта интерактивная история к созданию первых сцен.',
    '',
    'Черновик:',
    storySetup.draftMarkdown.trim() || 'Черновик пуст.',
    '',
    'Параметры истории:',
    formatStoryParametersForAudit(storySetup),
    '',
    'Персонажи:',
    formatStoryEntitiesForAudit(entities, 'character'),
    '',
    'Группы:',
    formatStoryEntitiesForAudit(entities, 'faction'),
    '',
    'Локации:',
    formatStoryEntitiesForAudit(entities, 'location'),
    '',
    'Канон:',
    formatStoryEntitiesForAudit(entities, 'rule'),
    '',
    'Линии истории:',
    formatStoryEntitiesForAudit(entities, 'quest'),
    '',
    'Связи:',
    formatStoryRelationsForAudit(entities, relations),
  ].join('\n');
}

function formatStoryParametersForAudit(storySetup: StorySetup): string {
  const parameters = storySetup.parameters;

  if (parameters === undefined || parameters === null) {
    return 'Параметры еще не заполнены.';
  }

  const parameterRecord = toRecord(parameters as JsonValue | undefined);
  const genreDynamics = toRecord(parameterRecord.genreDynamics);

  return [
    `Жанры: ${getRecordString(parameterRecord, 'genres') || 'не заданы'}`,
    `Тон: ${getRecordString(parameterRecord, 'toneTags') || 'не задан'}`,
    `Темп: ${getRecordString(parameterRecord, 'pace') || 'не задан'}`,
    `Камера: ${getRecordString(parameterRecord, 'perspective') || 'не задана'}`,
    `Плотность прозы: ${getRecordString(parameterRecord, 'detailLevel') || 'не задана'}`,
    `Свобода игрока: ${getRecordString(parameterRecord, 'agencyMode') || 'не задана'}`,
    `Возрастная рамка: ${getRecordString(parameterRecord, 'rating') || 'не задана'}`,
    '',
    'Жанровая динамика:',
    `- Базовый режим: ${getRecordString(genreDynamics, 'baseline') || 'не задан'}`,
    `- Скрытый жанровый слой: ${getRecordString(genreDynamics, 'latentLayer') || 'не задан'}`,
    `- Пороги эскалации: ${getRecordString(genreDynamics, 'escalationTriggers') || 'не заданы'}`,
    `- Пути деэскалации: ${getRecordString(genreDynamics, 'deescalationTriggers') || 'не заданы'}`,
    `- Верхняя граница: ${getRecordString(genreDynamics, 'upperBound') || 'не задана'}`,
    `- Правило рассказчика: ${getRecordString(genreDynamics, 'narratorRule') || 'не задано'}`,
    '',
    `Заметки: ${getRecordString(parameterRecord, 'notes') || 'нет'}`,
  ].join('\n');
}

function formatStoryEntitiesForAudit(
  entities: readonly StoryCodexEntity[],
  kindId: StoryCodexEntity['kindId'],
): string {
  const lines = entities
    .filter((entity) => entity.status === 'active' && entity.kindId === kindId)
    .map((entity) => {
      const attributes = toRecord(entity.attributes);
      const name = getRecordString(attributes, 'name');
      const details = [
        name && name !== entity.label ? `name=${name}` : '',
        normalizeInlineText(entity.summary),
      ]
        .filter(Boolean)
        .join(' | ');

      return `- ${entity.label}${details.length > 0 ? `: ${details}` : ''}`;
    });

  return lines.length > 0 ? lines.join('\n') : '- нет';
}

function formatStoryRelationsForAudit(
  entities: readonly StoryCodexEntity[],
  relations: readonly StoryCodexRelation[],
): string {
  const entityLabelById = new Map(entities.map((entity) => [entity.id, entity.label] as const));
  const lines = relations
    .filter((relation) => relation.status === 'active')
    .map((relation) => {
      const source = entityLabelById.get(relation.sourceEntityId) ?? relation.sourceEntityId;
      const target = entityLabelById.get(relation.targetEntityId) ?? relation.targetEntityId;

      return `- ${source} -> ${target}: ${relation.relationType}`;
    });

  return lines.length > 0 ? lines.join('\n') : '- нет';
}

function getRelationToolConfig(toolId: RelationToolId): RelationToolConfig {
  return relationTools.find((tool) => tool.id === toolId) ?? relationTools[0]!;
}

function getRelationToolScoutPasses(relationTool: RelationToolConfig): readonly RelationScoutPass[] {
  return relationTool.passIds.map((passId) => relationScoutPassesById[passId]);
}

function createRelationToolRunnerSystemPrompt(relationTool: RelationToolConfig): string {
  return [
    'Ты одноразовый AI-runner Story Hub для извлечения связей.',
    `Режим тула связей: ${relationTool.id}`,
    `Тул: ${relationTool.buttonLabel}`,
    'Вся рабочая инструкция, список сущностей, матрицы и черновик находятся в текущем сообщении пользователя.',
    'Не используй историю чата, предыдущие прогоны, память или догадки из прошлых запусков.',
    'Следуй формату и ограничениям из текущего сообщения пользователя.',
  ].join('\n');
}

function createStoryHubToolRunContent({
  instruction,
  prompt,
}: {
  readonly instruction: string;
  readonly prompt: string;
}): string {
  return [`Задача запуска: ${instruction}`, '', prompt].join('\n');
}

function getRelationScoutPassSendMessage(
  scoutPass: RelationScoutPass,
  relationTool: RelationToolConfig,
): string {
  if (scoutPass.id !== 'social_relations') {
    return scoutPass.sendMessage;
  }

  if (relationTool.id === 'characters') {
    return 'Найди только связи персонаж-персонаж: родство, дружбу, конфликт, опеку, наставничество, личную зависимость и личные тайны.';
  }

  if (relationTool.id === 'groups') {
    return 'Найди социальные связи персонажей с группами и групп между собой: принадлежность, лидерство, иерархию, союз, конфликт и давление.';
  }

  return scoutPass.sendMessage;
}

function isEntityInRelationToolFocus(
  entity: StoryCodexEntity,
  relationTool: RelationToolConfig,
): boolean {
  return relationTool.focusKindIds.includes(entity.kindId as StoryLayerProfileKindId);
}

function isRelationCandidateInToolScope({
  relationTool,
  source,
  target,
}: {
  readonly relationTool: RelationToolConfig;
  readonly source: StoryCodexEntity;
  readonly target: StoryCodexEntity;
}): boolean {
  switch (relationTool.id) {
    case 'canon':
      return isCanonRelationScopePair(source.kindId, target.kindId);
    case 'characters':
      return source.kindId === 'character' && target.kindId === 'character';
    case 'groups':
      return (
        (source.kindId === 'faction' || target.kindId === 'faction') &&
        source.kindId !== 'location' &&
        target.kindId !== 'location' &&
        source.kindId !== 'rule' &&
        target.kindId !== 'rule'
      );
    case 'locations':
      return isLocationRelationScopePair(source.kindId, target.kindId);
  }
}

function isLocationRelationScopePair(
  sourceKindId: StoryCodexEntity['kindId'],
  targetKindId: StoryCodexEntity['kindId'],
): boolean {
  if (sourceKindId === 'location' && targetKindId === 'location') {
    return true;
  }

  return (
    (sourceKindId === 'character' || sourceKindId === 'faction') &&
    targetKindId === 'location'
  );
}

function isCanonRelationScopePair(
  sourceKindId: StoryCodexEntity['kindId'],
  targetKindId: StoryCodexEntity['kindId'],
): boolean {
  return (
    (sourceKindId === 'rule' || targetKindId === 'rule') &&
    isCanonRelationScopeKind(sourceKindId) &&
    isCanonRelationScopeKind(targetKindId)
  );
}

function isCanonRelationScopeKind(kindId: StoryCodexEntity['kindId']): boolean {
  return (
    kindId === 'character' || kindId === 'faction' || kindId === 'location' || kindId === 'rule'
  );
}

function formatRelationToolAllowedScope(relationTool: RelationToolConfig): string {
  switch (relationTool.id) {
    case 'canon':
      return 'канон ↔ персонаж, канон ↔ группа, канон ↔ локация или канон ↔ канон';
    case 'characters':
      return 'только персонаж ↔ персонаж';
    case 'groups':
      return 'персонаж ↔ группа или группа ↔ группа, без локаций';
    case 'locations':
      return 'персонаж ↔ локация, группа ↔ локация или локация ↔ локация';
  }
}

function createRelationValidationCategoryRules(
  passIds: readonly RelationScoutPassId[],
): readonly string[] {
  const rules: string[] = [];

  if (passIds.includes('social_relations')) {
    rules.push(
      '- Для social_relations проверь родство, супругов, дружбу, конфликт, опеку и принадлежность персонажей к группам.',
    );
  }

  if (passIds.includes('character_pair_audit')) {
    rules.push(
      '- Для character_pair_audit отдельно проверь пары уже существующих персонажей, которые могли быть пропущены первым проходом.',
    );
    rules.push(
      '- Если в черновике есть формулы вроде "к бабушке с дедушкой" или "у бабушки и дедушки", и Бабушка/Дедушка есть как отдельные персонажи, верни связь между ними.',
    );
  }

  if (passIds.includes('family_kinship_audit')) {
    rules.push(
      '- Для family_kinship_audit отдельно собери родственную сетку персонажей: супруги, брат/сестра, бабушка/дедушка ↔ внуки/внучки, опека старших родственников.',
    );
    rules.push(
      '- Если дети едут "к бабушке с дедушкой" и Бабушка/Дедушка/дети существуют как отдельные персонажи, верни отдельные связи каждого ребенка с каждым старшим родственником.',
    );
    rules.push(
      '- Не склеивай родственную связь с эмоциональным конфликтом в отдельный дубль: брат/сестра может содержать tension про обиду.',
    );
  }

  if (passIds.includes('group_membership_audit')) {
    rules.push(
      '- Для group_membership_audit отдельно проверь связи персонаж ↔ группа: членство, лидерство, роль внутри группы, принадлежность и социальное давление.',
    );
    rules.push(
      '- Не превращай личные связи персонаж ↔ персонаж и бытовые связи с локациями в групповые candidates.',
    );
  }

  if (passIds.includes('group_to_group_audit')) {
    rules.push(
      '- Для group_to_group_audit отдельно проверь связи группа ↔ группа: союз, конфликт, иерархия, давление, пересечение и социальная граница.',
    );
    rules.push(
      '- Если группа местных детей и семейная/приезжая группа пересекаются через персонажей, верни отдельную group ↔ group связь.',
    );
  }

  if (passIds.includes('entity_location_relations')) {
    rules.push(
      '- Для entity_location_relations проверь, где персонажи и группы живут, гостят, бывают, работают, чем владеют и что используют как базу.',
    );
    rules.push(
      '- Для entity_location_relations возвращай только персонаж/группа ↔ локация: sourceEntityId должен быть персонажем или группой, targetEntityId должен быть локацией.',
    );
    rules.push(
      '- Не включай канон ↔ локация, локация ↔ канон и персонаж ↔ персонаж в location candidates: это другие тулы.',
    );
  }

  if (passIds.includes('location_topology')) {
    rules.push(
      '- Для location_topology проверь связи локация ↔ локация: часть/внутри/рядом/путь/маршрут/вход.',
    );
    rules.push(
      '- Для location_topology возвращай только локация ↔ локация между уже существующими location entityId.',
    );
  }

  if (passIds.includes('canon_relations')) {
    rules.push(
      '- Для canon_relations проверь, какие факты канона объясняют, ограничивают или фиксируют состояние персонажей, групп и локаций.',
    );
    rules.push(
      '- Для canon_relations возвращай только связи, где sourceEntityId или targetEntityId - существующий канон/rule.',
    );
    rules.push(
      '- Не включай пары без канона: персонаж ↔ персонаж, персонаж ↔ группа, персонаж/группа ↔ локация и локация ↔ локация относятся к другим тулам.',
    );
    rules.push(
      '- Если scout пропустил очевидную связь существующего факта канона с персонажем, группой, локацией или другим фактом канона, добавь ее.',
    );
  }

  return rules;
}

function createRelationScoutCategoryRules(
  categoryId: RelationScoutPassId,
  relationTool: RelationToolConfig,
): {
  readonly rules: readonly string[];
  readonly summary: string;
} {
  switch (categoryId) {
    case 'group_membership_audit':
      return {
        summary:
          'Фокус этого прохода: принадлежность персонажей к группам. Нужно проверить уже существующие character entityId против faction entityId и найти членство, лидерство, роль, социальную зависимость или давление.',
        rules: [
          '- Это не общий социальный проход: ищи только пары персонаж ↔ группа.',
          '- Проверь каждую строку матрицы персонаж-группа. Не останавливайся после одного главного героя.',
          '- Хорошие кандидаты: ребенок входит в семью, местный друг входит в компанию, персонаж лидер группы, персонаж под давлением группы, персонаж внешний для группы, но регулярно с ней действует.',
          '- Если черновик перечисляет участников группы через фразу вроде "местные друзья: Дэн, Тёма и Сашка", верни отдельную связь каждого названного персонажа с этой группой.',
          '- Если семейная группа уже есть как сущность, связывай с ней конкретных персонажей, которые логически входят в этот семейный круг.',
          '- Не возвращай персонаж ↔ персонаж: брат/сестра, дружба, личный конфликт и наставничество относятся к тулу персонажей.',
          '- Не возвращай группа/персонаж ↔ локация: база, дом, место сбора и зона влияния относятся к тулу локаций.',
        ],
      };
    case 'group_to_group_audit':
      return {
        summary:
          'Фокус этого прохода: связи между группами. Нужно проверить уже существующие faction entityId между собой и найти социальную границу, союз, конфликт, давление, пересечение или иерархию.',
        rules: [
          '- Это не проход членства: ищи только пары группа ↔ группа.',
          '- Проверь каждую строку матрицы групп. Не останавливайся после первой очевидной пары.',
          '- Хорошие кандидаты: семья приезжих ↔ местные дети, жители деревни ↔ приезжие, компания друзей ↔ школьная группа, старшие ↔ младшие.',
          '- Если группы связаны через одних и тех же персонажей или через регулярное совместное действие, это может быть полезная group ↔ group связь.',
          '- Не возвращай персонаж ↔ группа: членство и лидерство относятся к group_membership_audit.',
          '- Не возвращай группа ↔ локация: база, дом, место сбора и зона влияния относятся к тулу локаций.',
        ],
      };
    case 'family_kinship_audit':
      return {
        summary:
          'Фокус этого прохода: родственная сетка персонажей. Нужно найти устойчивые family/kinship связи между уже существующими character entityId, даже если черновик формулирует их через бытовую фразу.',
        rules: [
          '- Это не общий социальный проход: ищи только родство и семейную опеку между character ↔ character.',
          '- Проверь каждую строку матрицы на родственную связь. Не останавливайся после пары брат/сестра или супруги.',
          '- Если черновик говорит "они едут к бабушке с дедушкой", "дети живут у бабушки и дедушки", "дом бабушки и дедушки", а в списке есть дети и отдельные персонажи Бабушка/Дедушка, построй полную сетку: Бабушка ↔ каждый ребенок и Дедушка ↔ каждый ребенок.',
          '- Не заменяй Бабушка + Дедушка одной группой и не возвращай связь с абстрактными "родители" или "семья", если сейчас запущен тул персонажей.',
          '- Если точный термин неизвестен, используй осторожный тип вроде "старший родственник/ребенок" или "родственная опека", но не пропускай очевидную родственную роль.',
          '- Возвращай отдельные строки KEEP для каждой полезной пары, например: KEEP Бабушка -> Максим: бабушка/внук.',
        ],
      };
    case 'character_pair_audit':
      return {
        summary:
          'Фокус этого прохода: аудит пар персонажей через матрицу. Нужно пройтись по уже существующим персонажам и найти очевидные связи character ↔ character, которые мог пропустить общий социальный проход.',
        rules: [
          '- Это не творческий список новых персонажей, а проверка готовой матрицы пар среди существующих character entityId.',
          '- Не ищи только одну подсказанную пару: проверь каждую строку матрицы, включая тихие бытовые и семейные пары.',
          '- В ответе используй KEEP только для пар, где связь нужна истории. Для остальных можно кратко писать SKIP, но validator обязан игнорировать SKIP.',
          '- Обязательно проверь семейные пары и старших родственников: бабушка ↔ дедушка, мать ↔ отец, брат ↔ сестра, старший ↔ младший.',
          '- Если черновик говорит "к бабушке с дедушкой", "у бабушки и дедушки", "дедушка с бабушкой", а оба персонажа существуют отдельно, это сильный кандидат на связь между ними.',
          '- Не возвращай связи персонаж ↔ группа и персонаж ↔ локация: этот проход только для character ↔ character.',
          '- Если пара очевидна по логике истории, но не названа прямым словом "супруги", все равно верни осторожный тип связи вроде "семейная пара" или "старшие родственники".',
        ],
      };
    case 'social_relations':
      if (relationTool.id === 'characters') {
        return {
          summary:
            'Фокус этого прохода: только персонаж ↔ персонаж. Ищи родство, дружбу, конфликт, опеку, власть, зависимость, наставничество и личные тайны между персонажами.',
          rules: [
            '- Хорошие кандидаты: брат и сестра, бабушка и дедушка как супруги, друзья, соперники, наставник и подопечный.',
            '- Не возвращай связи персонаж ↔ группа: член семьи, член компании, лидер группы и похожее относится к тулу групп.',
            '- Не возвращай связи персонаж ↔ локация: живет, гостит, владеет, бывает, база и похожее относится к тулу локаций.',
            '- Если участники выглядят как группа людей ("бабушка и дедушка"), разделяй их только если обе стороны уже есть как отдельные персонажи.',
          ],
        };
      }

      return {
        summary:
          'Фокус этого прохода: персонаж ↔ группа и группа ↔ группа. Ищи принадлежность, лидерство, иерархию, союз, конфликт и социальное давление.',
        rules: [
          '- Хорошие кандидаты: персонаж входит в семью, лидер компании друзей, группа конфликтует с другой группой, староста связан с жителями.',
          '- Не возвращай связи персонаж ↔ персонаж: брат/сестра, дружба, супруги, личный конфликт относятся к тулу персонажей.',
          '- Не возвращай связи группа ↔ локация: база, дом, место сбора и зона влияния относятся к тулу локаций.',
          '- Если в черновике есть семейная группа, связывай ключевых членов с этой группой.',
        ],
      };
    case 'entity_location_relations':
      return {
        summary:
          'Фокус этого прохода: персонаж/группа ↔ локация. Ищи где живут, гостят, бывают, работают, чем владеют и что используют как базу.',
        rules: [
          '- Это не общий location-проход: ищи только пары персонаж/группа ↔ локация.',
          '- Пройди каждую строку матрицы. Не останавливайся на главном герое или первой очевидной базе.',
          '- Хорошие кандидаты: персонаж живет летом в доме, группа использует дом как базу, хозяин владеет домом, дети гостят у родственников.',
          '- Если черновик говорит "дети едут к бабушке с дедушкой", проверь связи детей с домом/деревней и связи бабушки/дедушки с домом.',
          '- Если персонажи будут регулярно находиться в месте, это связь даже без драматического конфликта.',
          '- Бытовые связи важны: без них сцена не понимает, где персонажи спят, едят, встречаются и откуда стартуют.',
          '- Не возвращай канон ↔ локация: факты канона связывает отдельный тул канона.',
          '- Не возвращай локация ↔ локация: топологию проверяет отдельный проход location_topology.',
        ],
      };
    case 'location_topology':
      return {
        summary:
          'Фокус этого прохода: локация ↔ локация. Ищи часть/внутри/рядом/путь/маршрут/вход, но только между локациями, уже заведенными как сущности.',
        rules: [
          '- Это не проход присутствия персонажей: ищи только пары локация ↔ локация.',
          '- Пройди каждую строку матрицы. Бытовая география важна даже без драматического конфликта.',
          '- Хорошие кандидаты: дом находится в деревне, тропа ведет к реке, поляна внутри леса, магазин рядом с площадью.',
          '- Если второй локации нет в списке сущностей, упомяни ее как спорную в тексте, но validator обязан отбросить такую связь.',
          '- Не связывай персонажей в этом проходе: здесь только локация ↔ локация.',
          '- Не связывай канон с локацией в этом проходе: это отдельный тул канона.',
        ],
      };
    case 'canon_relations':
      return {
        summary:
          'Фокус этого прохода: канон ↔ сущность. Нужно проверить уже существующие факты канона против персонажей, групп, локаций и других фактов канона.',
        rules: [
          '- Это не общий проход связей: ищи только пары, где минимум один участник - факт канона/rule.',
          '- Проверь каждую строку матрицы канон-сущность. Не останавливайся после первой тайны или первой локации.',
          '- Хорошие кандидаты: факт канона ограничивает поведение персонажа, объясняет тайну локации, задает правило группы, фиксирует стартовое условие или связывает две принятые установки.',
          '- Если канон описывает тайну/традицию/запрет, проверь носителей знания, место действия, хранителей тайны и персонажей, чьи действия этот факт ограничивает.',
          '- Связь должна включать минимум один факт канона из списка сущностей.',
          '- Не возвращай связи без канона: брат/сестра, членство в группе, проживание в доме, маршрут и соседство относятся к другим тулам.',
          '- Не превращай канон в новую сущность: связывай только уже заведенные факты с уже заведенными персонажами, группами или локациями.',
        ],
      };
  }
}

function createRelationCandidateSearchSystemPrompt({
  categoryId,
  draftMarkdown,
  entities,
  project,
  relationTool,
  relations,
}: {
  readonly categoryId: RelationScoutPassId;
  readonly draftMarkdown: string;
  readonly entities: readonly StoryCodexEntity[];
  readonly project: StoryProject;
  readonly relationTool: RelationToolConfig;
  readonly relations: readonly StoryCodexRelation[];
}): string {
  const categoryRules = createRelationScoutCategoryRules(categoryId, relationTool);

  return [
    'Твоя задача - извлечь из черновика интерактивной истории возможные связи.',
    `Режим тула связей: ${relationTool.id}`,
    `Тул: ${relationTool.buttonLabel}`,
    `Фокус тула: ${relationTool.description}`,
    `Допустимые пары этого тула: ${formatRelationToolAllowedScope(relationTool)}.`,
    `Категория прохода: ${categoryId}`,
    'Это первый, черновой проход. Не ограничивай себя слишком строго: финальная проверка будет отдельным проходом.',
    'Связь должна быть только между уже существующими сущностями из списка ниже. Новые сущности не создавай.',
    `Каждая полезная связь для этого запуска должна соответствовать этим парам: ${formatRelationToolAllowedScope(
      relationTool,
    )}.`,
    'Следуй не только буквальному тексту, но и логике истории в нем.',
    '',
    categoryRules.summary,
    ...categoryRules.rules,
    '',
    'Не возвращай JSON. Верни структурированный текст, удобный для последующего строгого форматирования.',
    '',
    'Формат ответа:',
    '- Сущность A -> Сущность B: тип связи',
    '  Почему это связь: коротко объясни роль отношения в истории.',
    '  Основание: фрагмент черновика или логика истории.',
    '  Сила: примерная оценка от -100 до 100, где минус конфликт, плюс близость/союз.',
    ...(categoryId === 'character_pair_audit'
      ? [
          '',
          'Дополнительный формат для матрицы пар:',
          '- KEEP: Сущность A -> Сущность B: тип связи',
          '  Почему это связь: коротко объясни роль отношения в истории.',
          '  Основание: фрагмент черновика или логика истории.',
          '  Сила: примерная оценка от -100 до 100.',
          '- SKIP: Сущность A <-> Сущность B: почему отдельная связь не нужна.',
        ]
      : []),
    '',
    'Правила:',
    '- Ищи только отношения между уже существующими сущностями: персонажами, группами, локациями, фактами канона или другими сущностями кодекса.',
    '- Только между уже существующими сущностями: если участника нет в списке entityId, связь не возвращай.',
    ...categoryRules.rules,
    '- Не возвращай связи с абстрактными участниками вроде "родители", если такой сущности нет в списке.',
    '- Не создавай дублей существующих связей.',
    '- Спорные, но логически полезные связи лучше включить и пометить как спорные: следующий проход отфильтрует лишнее.',
    '- Не описывай профиль связи подробно. Сейчас нужен только список возможных кандидатов и основания.',
    '',
    `Проект: ${project.title}`,
    ...(categoryId === 'group_membership_audit'
      ? [
          '',
          'Матрица персонаж ↔ группа для проверки:',
          formatGroupMembershipAuditMatrix(entities),
          '',
          'Работа с матрицей персонаж-группа:',
          '- Пройди матрицу сверху вниз. Не останавливайся после первого найденного участника.',
          '- KEEP ставь для каждой устойчивой связи персонажа с группой: членство, лидерство, роль, зависимость, социальное давление.',
          '- SKIP ставь только когда черновик и логика истории не дают устойчивой связи персонажа с группой.',
        ]
      : []),
    ...(categoryId === 'group_to_group_audit'
      ? [
          '',
          'Матрица групп для проверки:',
          formatGroupToGroupAuditMatrix(entities),
          '',
          'Работа с матрицей групп:',
          '- Пройди матрицу сверху вниз. Не останавливайся после первой найденной социальной связи.',
          '- KEEP ставь для устойчивых связей группа-группа: союз, конфликт, иерархия, давление, пересечение, социальная граница.',
          '- SKIP ставь только когда черновик и логика истории не дают устойчивой связи между группами.',
        ]
      : []),
    ...(categoryId === 'family_kinship_audit'
      ? [
          '',
          'Матрица родственных пар для проверки:',
          formatCharacterPairAuditMatrix(entities),
          '',
          'Работа с родственной матрицей:',
          '- Пройди матрицу сверху вниз. Не останавливайся после первой найденной семейной связи.',
          '- KEEP ставь для каждой устойчивой родственной пары: супруги, брат/сестра, бабушка/дедушка ↔ внук/внучка, старший родственник ↔ ребенок.',
          '- Если из одной фразы следует несколько родственных пар, верни все пары отдельными строками.',
          '- SKIP ставь только когда черновик и логика истории не дают устойчивого родства.',
        ]
      : []),
    ...(categoryId === 'character_pair_audit'
      ? [
          '',
          'Матрица пар персонажей:',
          formatCharacterPairAuditMatrix(entities),
          '',
          'Работа с матрицей:',
          '- Пройди матрицу сверху вниз. Не останавливайся после первой найденной связи.',
          '- KEEP ставь не только для романтики/конфликта: семейная пара, совместная опека, брат/сестра, старший родственник, постоянные спутники тоже полезные связи.',
          '- SKIP ставь для пар, где черновик и логика истории не дают устойчивой связи.',
        ]
      : []),
    ...(categoryId === 'entity_location_relations'
      ? [
          '',
          'Матрица персонаж/группа ↔ локация для проверки:',
          formatEntityLocationAuditMatrix(entities),
          '',
          'Работа с матрицей персонаж/группа-локация:',
          '- Пройди матрицу сверху вниз. Не останавливайся после первого дома или первой базы.',
          '- KEEP ставь для каждой устойчивой связи: живет, гостит, бывает, работает, владеет, хранит вещи, использует как базу, стартует из этого места.',
          '- KEEP ставь и для бытовых связей без конфликта: место сна, еды, семейного быта, встреч, маршрута или регулярного присутствия.',
          '- SKIP ставь только когда черновик и логика истории не дают устойчивой связи сущности с локацией.',
        ]
      : []),
    ...(categoryId === 'location_topology'
      ? [
          '',
          'Матрица локаций для проверки:',
          formatLocationTopologyAuditMatrix(entities),
          '',
          'Работа с матрицей локаций:',
          '- Пройди матрицу сверху вниз. Не останавливайся после первой очевидной пары.',
          '- KEEP ставь для устойчивой пространственной связи: находится в, часть, рядом, граница, маршрут, вход, путь, околица, база рядом с местом.',
          '- Если связь направленная, выбирай естественное направление: часть -> целое, дом -> деревня, поляна -> лес, тропа -> место назначения.',
          '- SKIP ставь только когда черновик и логика истории не дают пространственной связи между локациями.',
        ]
      : []),
    ...(categoryId === 'canon_relations'
      ? [
          '',
          'Матрица канон ↔ сущность для проверки:',
          formatCanonRelationAuditMatrix(entities),
          '',
          'Работа с матрицей канона:',
          '- Пройди матрицу сверху вниз. Не останавливайся после первой очевидной связи.',
          '- KEEP ставь для каждой устойчивой связи, где существующий факт канона объясняет, ограничивает или фиксирует существующую сущность.',
          '- KEEP ставь и для тихих установочных фактов: кто знает секрет, кто связан правилом, где действует традиция, на кого влияет запрет или стартовое ограничение.',
          '- SKIP ставь только когда черновик и логика истории не дают связи факта канона с этой сущностью.',
        ]
      : []),
    '',
    'Существующие сущности:',
    formatStoryEntitiesForRelationPrompt(entities),
    '',
    'Существующие связи:',
    formatExistingRelationsForPrompt(relations, entities) || 'нет',
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createRelationCandidateValidationSystemPrompt({
  draftMarkdown,
  entities,
  project,
  relationTool,
  relations,
  scoutResults,
}: {
  readonly draftMarkdown: string;
  readonly entities: readonly StoryCodexEntity[];
  readonly project: StoryProject;
  readonly relationTool: RelationToolConfig;
  readonly relations: readonly StoryCodexRelation[];
  readonly scoutResults: readonly RelationScoutResult[];
}): string {
  return [
    'Ты строгий валидатор и JSON-formatter для извлечения связей из черновика истории.',
    'Это второй проход: на входе есть свободный текст первого прохода, список существующих entityId и полный черновик.',
    'Качество важнее скорости и экономии токенов. Семантические решения принимает модель, а не regex в коде.',
    `Режим тула связей: ${relationTool.id}`,
    `Тул: ${relationTool.buttonLabel}`,
    `Фокус тула: ${relationTool.description}`,
    `Категории проходов этого запуска: ${relationTool.passIds.join(', ')}`,
    '',
    'Верни только JSON. Не добавляй Markdown, пояснения до JSON или текст после JSON.',
    `Имя tool: ${STORY_RELATIONS_VALIDATE_CANDIDATES_TOOL_NAME}`,
    '',
    'Формат ответа:',
    '{',
    `  "tool": "${STORY_RELATIONS_VALIDATE_CANDIDATES_TOOL_NAME}",`,
    '  "summary": "коротко что исправил",',
    '  "candidates": [',
    '    {',
    '      "sourceEntityId": "id, label или name существующей сущности",',
    '      "targetEntityId": "id, label или name существующей сущности",',
    '      "relationType": "короткий тип связи",',
    '      "evidence": "фрагмент черновика или логическое основание",',
    '      "strength": 55',
    '    }',
    '  ]',
    '}',
    '',
    'Правила валидации:',
    '- Проверь текстовые связи всех специализированных scout-проходов этого запуска по черновику и списку сущностей.',
    `- Обязательно пройди категории этого запуска: ${relationTool.passIds.join(', ')}.`,
    `- Возвращай только связи, которые соответствуют парам этого тула: ${formatRelationToolAllowedScope(
      relationTool,
    )}.`,
    '- Не придумывай сущности. sourceEntityId и targetEntityId должны однозначно ссылаться на существующие сущности: лучше точный id, но можно точный label или name из списка.',
    '- Если хотя бы одного участника связи нет в списке сущностей или ссылка неоднозначна, не включай эту связь.',
    '- sourceEntityId и targetEntityId не должны совпадать.',
    '- Не создавай дублей существующих связей и дублей внутри candidates.',
    '- Один candidate = одна атомарная связь между двумя сущностями.',
    '- relationType держи коротким: "брат и сестра", "место лета", "конфликт", "хранит секрет".',
    '- strength - целое число от -100 до 100. Отрицательное значение для конфликта, положительное для близости/союза/принадлежности, 0 для нейтральной связи.',
    ...createRelationValidationCategoryRules(relationTool.passIds),
    '- Если scout-проход вернул строки SKIP, не включай их в candidates.',
    '- Если scout пропустил очевидную связь из черновика между существующими сущностями и она соответствует парам этого тула, добавь ее в candidates.',
    '- В candidates возвращай только sourceEntityId, targetEntityId, relationType, evidence, strength. Не вкладывай profile, attributes или другие глубокие объекты.',
    '',
    `Проект: ${project.title}`,
    '',
    'Существующие сущности:',
    formatStoryEntitiesForRelationPrompt(entities),
    '',
    'Существующие связи:',
    formatExistingRelationsForPrompt(relations, entities) || 'нет',
    '',
    'Текстовые результаты специализированных scout-проходов:',
    formatRelationScoutResultsForPrompt(scoutResults),
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createRelationProfileProseSystemPrompt({
  candidate,
  draftMarkdown,
  entities,
  project,
}: {
  readonly candidate: RelationExtractionCandidate | null;
  readonly draftMarkdown: string;
  readonly entities: readonly StoryCodexEntity[];
  readonly project: StoryProject;
}): string {
  return [
    'Ты AI-помощник карты связей в Story Hub. Это третий, творческий проход.',
    'Сейчас нужно составить цельный профиль одной связи в прозе на основании черновика и выбранного кандидата.',
    '',
    'Не возвращай JSON в этом проходе. Пиши обычный текст, который потом будет нормализован отдельным строгим проходом.',
    'Можно аккуратно додумывать динамику, если она логически следует из черновика и не противоречит сущностям.',
    '',
    `Проект: ${project.title}`,
    `Связь: ${candidate === null ? 'первая выбранная связь' : candidate.label}`,
    `Основание: ${candidate === null ? 'нет' : candidate.evidence || candidate.label}`,
    '',
    'Сущности кодекса:',
    formatStoryEntitiesForRelationPrompt(entities),
    '',
    'Что описать:',
    '- summary: короткая сводка связи.',
    '- dynamics: как связь работает в сценах и поведении.',
    '- tension: конфликт, риск, больная точка или пусто, если напряжения нет.',
    '- evidence: почему эта связь следует из черновика.',
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createRelationProfileNormalizationSystemPrompt({
  candidate,
  profileProse,
}: {
  readonly candidate: RelationExtractionCandidate;
  readonly profileProse: string;
}): string {
  return [
    'Ты AI-тул карты связей в Story Hub. Это четвертый, строгий проход: нормализовать готовую прозу в плоскую карточку связи для базы.',
    '',
    'Верни только JSON. Не добавляй Markdown, пояснения до JSON или текст после JSON.',
    `Имя tool: ${STORY_RELATIONS_NORMALIZE_TOOL_NAME}`,
    '',
    'Формат ответа:',
    '{',
    `  "tool": "${STORY_RELATIONS_NORMALIZE_TOOL_NAME}",`,
    '  "summary": "1 фраза для карточки",',
    '  "relation": {',
    `    "sourceEntityId": "${candidate.sourceEntityId}",`,
    `    "targetEntityId": "${candidate.targetEntityId}",`,
    `    "relationType": ${JSON.stringify(candidate.relationType)},`,
    `    "strength": ${candidate.strength},`,
    '    "summary": "1 фраза о связи",',
    '    "dynamics": "как связь работает в сценах",',
    '    "tension": "главная точка напряжения или пусто",',
    '    "evidence": "короткое основание из черновика"',
    '  }',
    '}',
    '',
    'Правила структуры:',
    '- Не вкладывай arguments, profile, attributes, patch или другие глубокие объекты. Допустима глубина только tool -> relation -> scalar field.',
    '- sourceEntityId и targetEntityId должны быть ровно как в примере. Не придумывай id и не меняй направление.',
    '- relationType должен быть коротким и не должен превращаться в длинную прозу.',
    '- strength должен быть целым числом от -100 до 100.',
    '- В JSON не возвращай storyRelationProfileVersion и profileStatus: приложение добавит системные поля само.',
    '',
    `Кандидат: ${candidate.label}`,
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

function formatExistingCanonNames(entities: readonly StoryCodexEntity[]): string {
  return entities
    .filter((entity) => entity.kindId === 'rule')
    .map((entity) => {
      const attributes = toRecord(entity.attributes);
      const name = getRecordString(attributes, 'name');

      return [entity.label, name].filter(Boolean).join(' / ');
    })
    .filter(Boolean)
    .join('; ');
}

function formatExistingStorylineNames(entities: readonly StoryCodexEntity[]): string {
  return entities
    .filter((entity) => entity.kindId === 'quest')
    .map((entity) => {
      const attributes = toRecord(entity.attributes);
      const name = getRecordString(attributes, 'name');

      return [entity.label, name].filter(Boolean).join(' / ');
    })
    .filter(Boolean)
    .join('; ');
}

function formatExistingNonStorylineNames(entities: readonly StoryCodexEntity[]): string {
  return entities
    .filter((entity) => entity.kindId !== 'quest')
    .map((entity) => {
      const attributes = toRecord(entity.attributes);
      const name = getRecordString(attributes, 'name');
      const typeLabel = getStoryEntityTypeLabel(entity.kindId);

      return `${typeLabel}: ${[entity.label, name].filter(Boolean).join(' / ')}`;
    })
    .filter(Boolean)
    .join('; ');
}

function formatStoryEntitiesForRelationPrompt(entities: readonly StoryCodexEntity[]): string {
  const lines = entities
    .filter((entity) => entity.status === 'active')
    .map((entity) => {
      const attributes = toRecord(entity.attributes);
      const name = getRecordString(attributes, 'name');
      const summary =
        normalizeInlineText(entity.summary) ||
        getFirstRecordText(attributes, [
          'role',
          'function',
          'members_summary',
          'fact',
          'summary',
          'description',
        ]);
      const details = [
        `id=${entity.id}`,
        `type=${getStoryEntityTypeLabel(entity.kindId)}`,
        `label=${entity.label}`,
        name ? `name=${name}` : '',
        summary ? `summary=${truncateStoryMapText(summary, 160)}` : '',
      ]
        .filter(Boolean)
        .join(' | ');

      return `- ${details}`;
    });

  return lines.length > 0 ? lines.join('\n') : '- нет';
}

function formatExistingRelationsForPrompt(
  relations: readonly StoryCodexRelation[],
  entities: readonly StoryCodexEntity[],
): string {
  const entityLabelById = new Map(entities.map((entity) => [entity.id, entity.label] as const));

  return relations
    .filter((relation) => relation.status === 'active')
    .map((relation) => {
      const sourceLabel = entityLabelById.get(relation.sourceEntityId) ?? relation.sourceEntityId;
      const targetLabel = entityLabelById.get(relation.targetEntityId) ?? relation.targetEntityId;

      return `- ${sourceLabel} -> ${targetLabel}: ${relation.relationType}`;
    })
    .join('\n');
}

function formatCharacterPairAuditMatrix(entities: readonly StoryCodexEntity[]): string {
  const characters = entities.filter(
    (entity) => entity.status === 'active' && entity.kindId === 'character',
  );

  if (characters.length < 2) {
    return '- недостаточно активных персонажей для матрицы';
  }

  const lines: string[] = [];

  for (let leftIndex = 0; leftIndex < characters.length - 1; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < characters.length; rightIndex += 1) {
      lines.push(
        `- ${formatRelationMatrixParticipantCompact(characters[leftIndex]!)} <-> ${formatRelationMatrixParticipantCompact(
          characters[rightIndex]!,
        )}`,
      );
    }
  }

  return lines.join('\n');
}

function formatGroupMembershipAuditMatrix(entities: readonly StoryCodexEntity[]): string {
  const characters = entities.filter(
    (entity) => entity.status === 'active' && entity.kindId === 'character',
  );
  const groups = entities.filter(
    (entity) => entity.status === 'active' && entity.kindId === 'faction',
  );

  if (characters.length === 0 || groups.length === 0) {
    return '- недостаточно активных персонажей или групп для матрицы';
  }

  return characters
    .flatMap((character) =>
      groups.map(
        (group) =>
          `- ${formatRelationMatrixParticipantCompact(character)} -> ${formatRelationMatrixParticipantCompact(
            group,
          )}`,
      ),
    )
    .join('\n');
}

function formatGroupToGroupAuditMatrix(entities: readonly StoryCodexEntity[]): string {
  const groups = entities.filter(
    (entity) => entity.status === 'active' && entity.kindId === 'faction',
  );

  if (groups.length < 2) {
    return '- недостаточно активных групп для матрицы';
  }

  const lines: string[] = [];

  for (let leftIndex = 0; leftIndex < groups.length - 1; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < groups.length; rightIndex += 1) {
      lines.push(
        `- ${formatRelationMatrixParticipantCompact(groups[leftIndex]!)} <-> ${formatRelationMatrixParticipantCompact(
          groups[rightIndex]!,
        )}`,
      );
    }
  }

  return lines.join('\n');
}

function formatEntityLocationAuditMatrix(entities: readonly StoryCodexEntity[]): string {
  const actors = entities.filter(
    (entity) =>
      entity.status === 'active' &&
      (entity.kindId === 'character' || entity.kindId === 'faction'),
  );
  const locations = entities.filter(
    (entity) => entity.status === 'active' && entity.kindId === 'location',
  );

  if (actors.length === 0 || locations.length === 0) {
    return '- недостаточно активных персонажей/групп или локаций для матрицы';
  }

  return actors
    .flatMap((actor) =>
      locations.map(
        (location) =>
          `- ${formatRelationMatrixParticipantCompact(actor)} -> ${formatRelationMatrixParticipantCompact(
            location,
          )}`,
      ),
    )
    .join('\n');
}

function formatLocationTopologyAuditMatrix(entities: readonly StoryCodexEntity[]): string {
  const locations = entities.filter(
    (entity) => entity.status === 'active' && entity.kindId === 'location',
  );

  if (locations.length < 2) {
    return '- недостаточно активных локаций для матрицы';
  }

  const lines: string[] = [];

  for (let leftIndex = 0; leftIndex < locations.length - 1; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < locations.length; rightIndex += 1) {
      lines.push(
        `- ${formatRelationMatrixParticipantCompact(locations[leftIndex]!)} <-> ${formatRelationMatrixParticipantCompact(
          locations[rightIndex]!,
        )}`,
      );
    }
  }

  return lines.join('\n');
}

function formatCanonRelationAuditMatrix(entities: readonly StoryCodexEntity[]): string {
  const canonFacts = entities.filter(
    (entity) => entity.status === 'active' && entity.kindId === 'rule',
  );
  const targets = entities.filter(
    (entity) =>
      entity.status === 'active' &&
      (entity.kindId === 'character' || entity.kindId === 'faction' || entity.kindId === 'location'),
  );

  if (canonFacts.length === 0) {
    return '- нет активных фактов канона для матрицы';
  }

  const lines: string[] = [];

  if (targets.length > 0) {
    lines.push('Канон ↔ персонажи/группы/локации:');
    lines.push(
      ...canonFacts.flatMap((canonFact) =>
        targets.map(
          (target) =>
            `- ${formatRelationMatrixParticipantCompact(canonFact)} <-> ${formatRelationMatrixParticipantCompact(
              target,
            )}`,
        ),
      ),
    );
  }

  if (canonFacts.length > 1) {
    lines.push('', 'Канон ↔ канон:');

    for (let leftIndex = 0; leftIndex < canonFacts.length - 1; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < canonFacts.length; rightIndex += 1) {
        lines.push(
          `- ${formatRelationMatrixParticipantCompact(canonFacts[leftIndex]!)} <-> ${formatRelationMatrixParticipantCompact(
            canonFacts[rightIndex]!,
          )}`,
        );
      }
    }
  }

  return lines.length > 0 ? lines.join('\n') : '- нет подходящих сущностей для связей канона';
}

function formatRelationMatrixParticipantCompact(entity: StoryCodexEntity): string {
  const attributes = toRecord(entity.attributes);
  const name = getRecordString(attributes, 'name');
  const details = [
    entity.label,
    name && name !== entity.label ? `name=${name}` : '',
    getStoryEntityTypeLabel(entity.kindId),
  ]
    .filter(Boolean)
    .join(' | ');

  return `${entity.id} (${details})`;
}

function formatRelationScoutResultsForPrompt(scoutResults: readonly RelationScoutResult[]): string {
  if (scoutResults.length === 0) {
    return 'Нет результатов scout-проходов.';
  }

  return scoutResults
    .map((result) =>
      [
        `## ${result.id}`,
        result.content.trim().length > 0 ? result.content.trim() : 'Проход не вернул текст.',
      ].join('\n'),
    )
    .join('\n\n');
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
    if (kindId === 'rule') {
      return [
        '- name (Название): короткое имя факта канона.',
        '- fact (Факт): точная формулировка принятого факта.',
        '- status (Статус): принято, секрет, гипотеза или отклонено.',
        '- implications (Последствия): что факт ограничивает или меняет.',
      ].join('\n');
    }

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

    if (kindId === 'quest') {
      return [
        '- name (Название): название линии истории.',
        '- dramatic_question (Драматический вопрос): открытый вопрос, который сцены проверяют.',
        '- engine (Движок): конфликт, желание, тайна, давление или нерешенная проблема.',
        '- stakes (Ставки): что можно потерять или обрести.',
        '- beats (Биты): старт; проверка; осложнение; перелом; возможный выход.',
        '- resolution_options (Варианты развязки): возможные исходы без жесткого единственного финала.',
        '- related_entities (Связанные сущности): персонажи, группы, локации и канон.',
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
  readonly layerId: StoryAssistantScopeId;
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

async function ensureStoryReadinessAuditSession({
  projectId,
  sessions,
  systemPrompt,
}: {
  readonly projectId: string;
  readonly sessions: readonly StoryLayerAssistantSession[];
  readonly systemPrompt: string;
}): Promise<StoryLayerAssistantSession> {
  const existingSession = findStoryReadinessAuditSession(sessions);

  if (existingSession !== null) {
    return existingSession;
  }

  return await window.infinity.sessions.create({
    projectId,
    title: STORY_READINESS_AUDIT_SESSION_TITLE,
    settings: {
      createdBy: 'story-hub',
      prompts: {
        systemPrompt,
      },
      settingsVersion: 1,
      storyReadinessAudit: {
        kind: STORY_READINESS_AUDIT_SESSION_KIND,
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
    readonly layerId: StoryAssistantScopeId;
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

function findStoryReadinessAuditSession(
  sessions: readonly StoryLayerAssistantSession[],
): StoryLayerAssistantSession | null {
  return (
    sessions.find((session) => {
      const settings = toRecord(session.settings);
      const marker = toRecord(settings.storyReadinessAudit);

      return getRecordString(marker, 'kind') === STORY_READINESS_AUDIT_SESSION_KIND;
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

function parseCanonCandidateToolCall(
  content: string,
  expectedToolName = STORY_CANON_CANDIDATES_TOOL_NAME,
): CanonCandidateToolCall | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readCanonCandidateToolCall(parsed, expectedToolName);

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

function readCanonCandidateToolCall(
  value: unknown,
  expectedToolName = STORY_CANON_CANDIDATES_TOOL_NAME,
): CanonCandidateToolCall | null {
  const toolCallValue = readExpectedToolCallRecord(value, expectedToolName);

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const candidatesValue = Array.isArray(argumentsValue.candidates)
    ? argumentsValue.candidates
    : Array.isArray(argumentsValue.facts)
      ? argumentsValue.facts
      : Array.isArray(argumentsValue.rules)
        ? argumentsValue.rules
        : Array.isArray(argumentsValue.items)
          ? argumentsValue.items
          : [];
  const extractionCandidates = candidatesValue
    .map(readCanonExtractionCandidate)
    .filter((candidate): candidate is CharacterExtractionCandidate => candidate !== null)
    .slice(0, 16);

  return {
    candidates: extractionCandidates,
    summary: readString(argumentsValue.summary) ?? 'AI предложил факты канона.',
  };
}

function readCanonExtractionCandidate(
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

function createCanonCandidatesFromToolCall(
  toolCall: CanonCandidateToolCall,
  entities: readonly StoryCodexEntity[],
): readonly CharacterExtractionCandidate[] {
  const existingNames = new Set(
    entities
      .filter((entity) => entity.kindId === 'rule')
      .flatMap((entity) => {
        const attributes = toRecord(entity.attributes);

        return [
          entity.label,
          getRecordString(attributes, 'name'),
          getRecordString(attributes, 'fact'),
        ];
      })
      .filter(Boolean)
      .map(normalizeComparableText),
  );
  const blockedEntityNames = new Set(
    entities
      .filter((entity) => entity.kindId !== 'rule')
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
      extractedNames.has(comparableName) ||
      blockedEntityNames.has(comparableLabel) ||
      blockedEntityNames.has(comparableName)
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

function parseStorylineCandidateToolCall(
  content: string,
  expectedToolName = STORY_STORYLINE_VALIDATE_CANDIDATES_TOOL_NAME,
): StorylineCandidateToolCall | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readStorylineCandidateToolCall(parsed, expectedToolName);

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

function readStorylineCandidateToolCall(
  value: unknown,
  expectedToolName = STORY_STORYLINE_VALIDATE_CANDIDATES_TOOL_NAME,
): StorylineCandidateToolCall | null {
  const toolCallValue = readExpectedToolCallRecord(value, expectedToolName);

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const candidatesValue = Array.isArray(argumentsValue.candidates)
    ? argumentsValue.candidates
    : Array.isArray(argumentsValue.storylines)
      ? argumentsValue.storylines
      : Array.isArray(argumentsValue.quests)
        ? argumentsValue.quests
        : Array.isArray(argumentsValue.items)
          ? argumentsValue.items
          : [];
  const extractionCandidates = candidatesValue
    .map(readCanonExtractionCandidate)
    .filter((candidate): candidate is CharacterExtractionCandidate => candidate !== null)
    .slice(0, 16);

  return {
    candidates: extractionCandidates,
    summary: readString(argumentsValue.summary) ?? 'AI предложил линии истории.',
  };
}

function createStorylineCandidatesFromToolCall(
  toolCall: StorylineCandidateToolCall,
  entities: readonly StoryCodexEntity[],
): readonly CharacterExtractionCandidate[] {
  const existingNames = new Set(
    entities
      .filter((entity) => entity.kindId === 'quest')
      .flatMap((entity) => {
        const attributes = toRecord(entity.attributes);

        return [entity.label, getRecordString(attributes, 'name')];
      })
      .filter(Boolean)
      .map(normalizeComparableText),
  );
  const blockedEntityNames = new Set(
    entities
      .filter((entity) => entity.kindId !== 'quest')
      .flatMap((entity) => {
        const attributes = toRecord(entity.attributes);

        return [
          entity.label,
          getRecordString(attributes, 'name'),
          getRecordString(attributes, 'fact'),
        ];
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
      extractedNames.has(comparableName) ||
      blockedEntityNames.has(comparableLabel) ||
      blockedEntityNames.has(comparableName)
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

function parseRelationCandidateToolCall(content: string): RelationCandidateToolCall | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readRelationCandidateToolCall(parsed);

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

function readRelationCandidateToolCall(value: unknown): RelationCandidateToolCall | null {
  const toolCallValue = readExpectedToolCallRecord(
    value,
    STORY_RELATIONS_VALIDATE_CANDIDATES_TOOL_NAME,
  );

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const candidatesValue = Array.isArray(argumentsValue.candidates)
    ? argumentsValue.candidates
    : Array.isArray(argumentsValue.relations)
      ? argumentsValue.relations
      : Array.isArray(argumentsValue.items)
        ? argumentsValue.items
        : [];
  const relationCandidates = candidatesValue
    .map(readRelationExtractionCandidate)
    .filter((candidate): candidate is RelationExtractionCandidate => candidate !== null)
    .slice(0, 24);

  return {
    candidates: relationCandidates,
    summary: readString(argumentsValue.summary) ?? 'AI предложил связи.',
  };
}

function readRelationExtractionCandidate(
  value: unknown,
  index: number,
): RelationExtractionCandidate | null {
  if (!isUnknownRecord(value)) {
    return null;
  }

  const sourceEntityId = normalizeInlineText(readScalarString(value.sourceEntityId) ?? '');
  const targetEntityId = normalizeInlineText(readScalarString(value.targetEntityId) ?? '');
  const relationType = normalizeInlineText(
    readScalarString(value.relationType) ?? readScalarString(value.type) ?? '',
  );
  const evidence = normalizeInlineText(
    readScalarString(value.evidence) ?? readScalarString(value.reason) ?? '',
  );

  if (sourceEntityId.length === 0 || targetEntityId.length === 0 || relationType.length === 0) {
    return null;
  }

  return {
    evidence,
    id: createRelationCandidateId(sourceEntityId, targetEntityId, relationType, index),
    label: `${sourceEntityId} -> ${targetEntityId}: ${relationType}`,
    name: relationType,
    relationType,
    sourceEntityId,
    sourceLabel: sourceEntityId,
    strength: clampRelationStrengthValue(value.strength),
    targetEntityId,
    targetLabel: targetEntityId,
  };
}

function createRelationCandidatesFromToolCall({
  entities,
  relationTool,
  relations,
  toolCall,
}: {
  readonly entities: readonly StoryCodexEntity[];
  readonly relationTool: RelationToolConfig;
  readonly relations: readonly StoryCodexRelation[];
  readonly toolCall: RelationCandidateToolCall;
}): readonly RelationExtractionCandidate[] {
  const entityReferenceIndex = createStoryEntityReferenceIndex(entities);
  const seenRelations = new Set(
    relations.filter((relation) => relation.status === 'active').map(createRelationComparableKey),
  );
  const candidates: RelationExtractionCandidate[] = [];

  for (const candidate of toolCall.candidates) {
    const source = resolveStoryEntityReference(candidate.sourceEntityId, entityReferenceIndex);
    const target = resolveStoryEntityReference(candidate.targetEntityId, entityReferenceIndex);
    const relationType = normalizeInlineText(candidate.relationType);

    if (!source || !target || source.id === target.id || relationType.length === 0) {
      continue;
    }

    if (!isRelationCandidateInToolScope({ relationTool, source, target })) {
      continue;
    }

    const comparableKey = createRelationCandidateComparableKey({
      relationType,
      sourceEntityId: source.id,
      targetEntityId: target.id,
    });

    if (seenRelations.has(comparableKey)) {
      continue;
    }

    seenRelations.add(comparableKey);
    candidates.push({
      ...candidate,
      id: createRelationCandidateId(source.id, target.id, relationType, candidates.length),
      label: `${source.label} -> ${target.label}: ${relationType}`,
      name: relationType,
      relationType,
      sourceEntityId: source.id,
      sourceLabel: source.label,
      strength: clampRelationStrengthValue(candidate.strength),
      targetEntityId: target.id,
      targetLabel: target.label,
    });
  }

  return candidates;
}

type StoryEntityReferenceIndex = {
  readonly byAlias: ReadonlyMap<string, StoryCodexEntity | null>;
  readonly byId: ReadonlyMap<string, StoryCodexEntity>;
};

function createStoryEntityReferenceIndex(
  entities: readonly StoryCodexEntity[],
): StoryEntityReferenceIndex {
  const byId = new Map(entities.map((entity) => [entity.id, entity] as const));
  const byAlias = new Map<string, StoryCodexEntity | null>();
  const addAlias = (alias: string, entity: StoryCodexEntity): void => {
    const normalizedAlias = normalizeComparableText(alias);

    if (normalizedAlias.length === 0) {
      return;
    }

    const existing = byAlias.get(normalizedAlias);

    if (existing === undefined) {
      byAlias.set(normalizedAlias, entity);
      return;
    }

    if (existing !== null && existing.id !== entity.id) {
      byAlias.set(normalizedAlias, null);
    }
  };

  for (const entity of entities) {
    const attributes = toRecord(entity.attributes);

    addAlias(entity.id, entity);
    addAlias(entity.label, entity);
    addAlias(getRecordString(attributes, 'name'), entity);
  }

  return { byAlias, byId };
}

function resolveStoryEntityReference(
  reference: string,
  index: StoryEntityReferenceIndex,
): StoryCodexEntity | null {
  const inlineReference = normalizeInlineText(reference);
  const entityById = index.byId.get(inlineReference);

  if (entityById) {
    return entityById;
  }

  return index.byAlias.get(normalizeComparableText(inlineReference)) ?? null;
}

function parseRelationProfileNormalizationToolCall(
  content: string,
  fallbackCandidate: RelationExtractionCandidate,
): NormalizedRelationProfile | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readRelationProfileNormalizationToolCall(parsed, fallbackCandidate);

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

function readRelationProfileNormalizationToolCall(
  value: unknown,
  fallbackCandidate: RelationExtractionCandidate,
): NormalizedRelationProfile | null {
  const toolCallValue = readExpectedToolCallRecord(value, STORY_RELATIONS_NORMALIZE_TOOL_NAME);

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const relationValue = isUnknownRecord(argumentsValue.relation)
    ? argumentsValue.relation
    : isUnknownRecord(argumentsValue.entity)
      ? argumentsValue.entity
      : argumentsValue;
  const relation = readExtractedRelationProfile(relationValue, fallbackCandidate);

  if (relation === null) {
    return null;
  }

  return {
    attributes: createExtractedRelationAttributes(relation, fallbackCandidate),
    label: `${fallbackCandidate.sourceLabel} -> ${fallbackCandidate.targetLabel}: ${
      relation.relationType
    }`,
    relationType: relation.relationType,
    sourceEntityId: relation.sourceEntityId,
    strength: relation.strength,
    summary:
      normalizeInlineText(relation.summary) ||
      truncateStoryMapText(normalizeInlineText(relation.dynamics || relation.evidence), 260) ||
      fallbackCandidate.evidence ||
      'Связь из черновика.',
    targetEntityId: relation.targetEntityId,
  };
}

function readExtractedRelationProfile(
  value: unknown,
  fallbackCandidate: RelationExtractionCandidate,
): ExtractedRelationProfile | null {
  if (!isUnknownRecord(value)) {
    return null;
  }

  const relationType = normalizeInlineText(
    readScalarString(value.relationType) ??
      readScalarString(value.type) ??
      fallbackCandidate.relationType,
  );

  if (relationType.length === 0) {
    return null;
  }

  return {
    dynamics: readScalarString(value.dynamics) ?? '',
    evidence: readScalarString(value.evidence) ?? fallbackCandidate.evidence,
    relationType,
    sourceEntityId: fallbackCandidate.sourceEntityId,
    strength: clampRelationStrengthValue(value.strength ?? fallbackCandidate.strength),
    summary: readScalarString(value.summary) ?? readScalarString(value.description) ?? '',
    targetEntityId: fallbackCandidate.targetEntityId,
    tension: readScalarString(value.tension) ?? '',
  };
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

function parseCanonProfileNormalizationToolCall(
  content: string,
  profileFields: readonly StoryProfileField[],
  fallbackSourceNodeId: string,
  fallbackName: string,
): NormalizedCharacterProfile | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readCanonProfileNormalizationToolCall(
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

function readCanonProfileNormalizationToolCall(
  value: unknown,
  profileFields: readonly StoryProfileField[],
  fallbackSourceNodeId: string,
  fallbackName: string,
): NormalizedCharacterProfile | null {
  const toolCallValue = readExpectedToolCallRecord(value, STORY_CANON_NORMALIZE_TOOL_NAME);

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const factValue = isUnknownRecord(argumentsValue.fact)
    ? argumentsValue.fact
    : isUnknownRecord(argumentsValue.rule)
      ? argumentsValue.rule
      : isUnknownRecord(argumentsValue.entity)
        ? argumentsValue.entity
        : argumentsValue;
  const fact = readExtractedCanonFact(factValue, profileFields, fallbackSourceNodeId, fallbackName);

  if (fact === null) {
    return null;
  }

  return {
    attributes: createExtractedCanonAttributes(fact, profileFields),
    label: normalizeInlineText(fact.label),
    summary:
      normalizeInlineText(fact.summary) ||
      truncateStoryMapText(
        normalizeInlineText(fact.fact || fact.implications || fact.extras),
        260,
      ) ||
      'Факт канона из черновика.',
  };
}

function readExtractedCanonFact(
  value: unknown,
  profileFields: readonly StoryProfileField[],
  fallbackSourceNodeId: string,
  fallbackName: string,
): ExtractedCanonFact | null {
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
  const fact: ExtractedCanonFact = {
    contradictions: readScalarString(value.contradictions) ?? '',
    evidence: readScalarString(value.evidence) ?? '',
    extras: readScalarString(value.extras) ?? '',
    extraAttributes: {},
    fact: readScalarString(value.fact) ?? readScalarString(value.rule) ?? '',
    implications: readScalarString(value.implications) ?? '',
    label,
    name,
    scope: readScalarString(value.scope) ?? '',
    source: readScalarString(value.source) ?? '',
    sourceNodeId: sourceNodeId || fallbackSourceNodeId,
    status: readScalarString(value.status) ?? 'принято',
    summary: readScalarString(value.summary) ?? readScalarString(value.description) ?? '',
  };

  for (const field of profileFields) {
    if (field.storagePath !== `attributes.${field.key}` || isExtractedCanonKey(field.key)) {
      continue;
    }

    const fieldValue = readScalarString(value[field.key]);

    if (fieldValue !== null) {
      fact.extraAttributes[field.key] = fieldValue;
    }
  }

  return fact;
}

function parseStorylineProfileNormalizationToolCall(
  content: string,
  profileFields: readonly StoryProfileField[],
  fallbackSourceNodeId: string,
  fallbackName: string,
): NormalizedCharacterProfile | null {
  const candidates = getJsonCandidates(content);

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    const toolCall = readStorylineProfileNormalizationToolCall(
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

function readStorylineProfileNormalizationToolCall(
  value: unknown,
  profileFields: readonly StoryProfileField[],
  fallbackSourceNodeId: string,
  fallbackName: string,
): NormalizedCharacterProfile | null {
  const toolCallValue = readExpectedToolCallRecord(value, STORY_STORYLINE_NORMALIZE_TOOL_NAME);

  if (toolCallValue === null) {
    return null;
  }

  const argumentsValue = readToolArguments(toolCallValue);
  const storylineValue = isUnknownRecord(argumentsValue.storyline)
    ? argumentsValue.storyline
    : isUnknownRecord(argumentsValue.quest)
      ? argumentsValue.quest
      : isUnknownRecord(argumentsValue.line)
        ? argumentsValue.line
        : isUnknownRecord(argumentsValue.entity)
          ? argumentsValue.entity
          : argumentsValue;
  const storyline = readExtractedStoryline(
    storylineValue,
    profileFields,
    fallbackSourceNodeId,
    fallbackName,
  );

  if (storyline === null) {
    return null;
  }

  return {
    attributes: createExtractedStorylineAttributes(storyline, profileFields),
    label: normalizeInlineText(storyline.label),
    summary:
      normalizeInlineText(readString(argumentsValue.summary) ?? '') ||
      normalizeInlineText(storyline.summary) ||
      truncateStoryMapText(
        normalizeInlineText(
          storyline.dramaticQuestion || storyline.engine || storyline.stakes || storyline.extras,
        ),
        260,
      ) ||
      'Линия истории из черновика.',
  };
}

function readExtractedStoryline(
  value: unknown,
  profileFields: readonly StoryProfileField[],
  fallbackSourceNodeId: string,
  fallbackName: string,
): ExtractedStoryline | null {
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
  const storyline: ExtractedStoryline = {
    beats: readScalarString(value.beats) ?? readScalarString(value.progression) ?? '',
    dramaticQuestion:
      readScalarString(value.dramatic_question) ??
      readScalarString(value.dramaticQuestion) ??
      readScalarString(value.question) ??
      '',
    engine:
      readScalarString(value.engine) ??
      readScalarString(value.conflict) ??
      readScalarString(value.role) ??
      '',
    entryPoint: readScalarString(value.entry_point) ?? readScalarString(value.entryPoint) ?? '',
    extras: readScalarString(value.extras) ?? '',
    extraAttributes: {},
    label,
    name,
    relatedEntities:
      readScalarString(value.related_entities) ?? readScalarString(value.relatedEntities) ?? '',
    resolutionOptions:
      readScalarString(value.resolution_options) ??
      readScalarString(value.resolutionOptions) ??
      readScalarString(value.resolution_hint) ??
      readScalarString(value.resolutionHint) ??
      '',
    sourceNodeId: sourceNodeId || fallbackSourceNodeId,
    stakes: readScalarString(value.stakes) ?? '',
    state: readScalarString(value.state) ?? readScalarString(value.status) ?? 'черновик',
    summary: readScalarString(value.summary) ?? readScalarString(value.description) ?? '',
  };

  for (const field of profileFields) {
    if (field.storagePath !== `attributes.${field.key}` || isExtractedStorylineKey(field.key)) {
      continue;
    }

    const fieldValue = readScalarString(value[field.key]);

    if (fieldValue !== null) {
      storyline.extraAttributes[field.key] = fieldValue;
    }
  }

  return storyline;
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

function createExtractedCanonAttributes(
  fact: ExtractedCanonFact,
  profileFields: readonly StoryProfileField[],
): Record<string, JsonValue> {
  const attributes: Record<string, JsonValue> = {
    name: normalizeInlineText(fact.name),
    profileStatus: 'candidate',
    sourceNodeId: normalizeInlineText(fact.sourceNodeId),
    storyCanonProfileVersion: 1,
  };
  const enabledAttributeKeys = new Set(
    profileFields
      .filter((field) => field.isEnabled && field.storagePath === `attributes.${field.key}`)
      .map((field) => field.key),
  );
  const fieldEnabled = (key: string): boolean =>
    profileFields.length === 0 || enabledAttributeKeys.has(key);

  if (fieldEnabled('fact')) addStringAttribute(attributes, 'fact', fact.fact);
  if (fieldEnabled('status')) addStringAttribute(attributes, 'status', fact.status);
  if (fieldEnabled('scope')) addStringAttribute(attributes, 'scope', fact.scope);
  if (fieldEnabled('source')) addStringAttribute(attributes, 'source', fact.source);
  if (fieldEnabled('evidence')) addStringAttribute(attributes, 'evidence', fact.evidence);
  if (fieldEnabled('implications')) {
    addStringAttribute(attributes, 'implications', fact.implications);
  }
  if (fieldEnabled('contradictions')) {
    addStringAttribute(attributes, 'contradictions', fact.contradictions);
  }
  if (fieldEnabled('extras')) addStringAttribute(attributes, 'extras', fact.extras);

  for (const [key, value] of Object.entries(fact.extraAttributes)) {
    if (fieldEnabled(key)) {
      addStringAttribute(attributes, key, value);
    }
  }

  return attributes;
}

function createExtractedStorylineAttributes(
  storyline: ExtractedStoryline,
  profileFields: readonly StoryProfileField[],
): Record<string, JsonValue> {
  const attributes: Record<string, JsonValue> = {
    name: normalizeInlineText(storyline.name),
    profileStatus: 'candidate',
    sourceNodeId: normalizeInlineText(storyline.sourceNodeId),
    storyLineProfileVersion: 2,
  };
  const enabledAttributeKeys = new Set(
    profileFields
      .filter((field) => field.isEnabled && field.storagePath === `attributes.${field.key}`)
      .map((field) => field.key),
  );
  const fieldEnabled = (key: string): boolean =>
    profileFields.length === 0 ||
    enabledAttributeKeys.has(key) ||
    isCoreStorylineAttributeKey(key);

  if (fieldEnabled('dramatic_question')) {
    addStringAttribute(attributes, 'dramatic_question', storyline.dramaticQuestion);
  }
  if (fieldEnabled('engine')) addStringAttribute(attributes, 'engine', storyline.engine);
  if (fieldEnabled('stakes')) addStringAttribute(attributes, 'stakes', storyline.stakes);
  if (fieldEnabled('entry_point')) {
    addStringAttribute(attributes, 'entry_point', storyline.entryPoint);
  }
  if (fieldEnabled('beats')) {
    addStringAttribute(attributes, 'beats', storyline.beats);
  }
  if (fieldEnabled('resolution_options')) {
    addStringAttribute(attributes, 'resolution_options', storyline.resolutionOptions);
  }
  if (fieldEnabled('related_entities')) {
    addStringAttribute(attributes, 'related_entities', storyline.relatedEntities);
  }
  if (fieldEnabled('state')) addStringAttribute(attributes, 'state', storyline.state);
  if (fieldEnabled('extras')) addStringAttribute(attributes, 'extras', storyline.extras);

  for (const [key, value] of Object.entries(storyline.extraAttributes)) {
    if (fieldEnabled(key)) {
      addStringAttribute(attributes, key, value);
    }
  }

  return attributes;
}

function createExtractedRelationAttributes(
  relation: ExtractedRelationProfile,
  fallbackCandidate: RelationExtractionCandidate,
): Record<string, JsonValue> {
  const attributes: Record<string, JsonValue> = {
    profileStatus: 'candidate',
    sourceNodeId: fallbackCandidate.id,
    storyRelationProfileVersion: 1,
  };

  addStringAttribute(attributes, 'summary', relation.summary);
  addStringAttribute(attributes, 'dynamics', relation.dynamics);
  addStringAttribute(attributes, 'tension', relation.tension);
  addStringAttribute(attributes, 'evidence', relation.evidence);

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

function createRelationCandidateId(
  sourceEntityId: string,
  targetEntityId: string,
  relationType: string,
  index: number,
): string {
  const seed = normalizeComparableText(`${sourceEntityId}-${targetEntityId}-${relationType}`)
    .replace(/[^\p{L}\p{N}]+/giu, '-')
    .replace(/^-+|-+$/gu, '');

  return `relation-candidate-${index}-${seed || 'relation'}`;
}

function createRelationComparableKey(relation: StoryCodexRelation): string {
  return createRelationCandidateComparableKey({
    relationType: relation.relationType,
    sourceEntityId: relation.sourceEntityId,
    targetEntityId: relation.targetEntityId,
  });
}

function createRelationCandidateComparableKey({
  relationType,
  sourceEntityId,
  targetEntityId,
}: {
  readonly relationType: string;
  readonly sourceEntityId: string;
  readonly targetEntityId: string;
}): string {
  const normalizedType = normalizeComparableText(relationType);
  const normalizedSource = normalizeComparableText(sourceEntityId);
  const normalizedTarget = normalizeComparableText(targetEntityId);
  const orderedPair = [normalizedSource, normalizedTarget].sort().join('::');

  return `${orderedPair}::${normalizedType}`;
}

function clampRelationStrengthValue(value: unknown): number {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number.parseInt(value, 10)
        : 0;

  if (!Number.isFinite(parsed)) {
    return 0;
  }

  return Math.max(-100, Math.min(100, Math.round(parsed)));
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

function isExtractedCanonKey(value: string): boolean {
  return (
    value === 'contradictions' ||
    value === 'evidence' ||
    value === 'extras' ||
    value === 'extraAttributes' ||
    value === 'fact' ||
    value === 'implications' ||
    value === 'label' ||
    value === 'name' ||
    value === 'profileStatus' ||
    value === 'scope' ||
    value === 'source' ||
    value === 'sourceNodeId' ||
    value === 'status' ||
    value === 'storyCanonProfileVersion' ||
    value === 'summary'
  );
}

function isExtractedStorylineKey(value: string): boolean {
  return (
    value === 'beats' ||
    value === 'conflict' ||
    value === 'dramatic_question' ||
    value === 'dramaticQuestion' ||
    value === 'engine' ||
    value === 'entry_point' ||
    value === 'entryPoint' ||
    value === 'extras' ||
    value === 'extraAttributes' ||
    value === 'label' ||
    value === 'name' ||
    value === 'profileStatus' ||
    value === 'progression' ||
    value === 'question' ||
    value === 'related_entities' ||
    value === 'relatedEntities' ||
    value === 'resolution_options' ||
    value === 'resolutionOptions' ||
    value === 'resolution_hint' ||
    value === 'resolutionHint' ||
    value === 'role' ||
    value === 'sourceNodeId' ||
    value === 'stakes' ||
    value === 'state' ||
    value === 'status' ||
    value === 'storyLineProfileVersion' ||
    value === 'summary'
  );
}

function isCoreStorylineAttributeKey(value: string): boolean {
  return (
    value === 'beats' ||
    value === 'conflict' ||
    value === 'dramatic_question' ||
    value === 'engine' ||
    value === 'entry_point' ||
    value === 'extras' ||
    value === 'progression' ||
    value === 'related_entities' ||
    value === 'resolution_options' ||
    value === 'resolution_hint' ||
    value === 'role' ||
    value === 'stakes' ||
    value === 'state' ||
    value === 'status'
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

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Не удалось удалить связь.';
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
  const rawStorylinesGroup = getStoryMapGroupLayoutByLayerId(sizedGroups, 'storylines');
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
  const storylinesGroup = {
    ...rawStorylinesGroup,
    position: {
      ...rawStorylinesGroup.position,
      x: charactersGroup.position.x,
      y: Math.max(rawStorylinesGroup.position.y, lowerGroupY),
    },
  };
  const scenesGroupY =
    Math.max(
      storylinesGroup.position.y + storylinesGroup.size.height,
      getStoryMapGroupLayoutByLayerId(sizedGroups, 'scenes').position.y,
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

    if (group.layerId === 'storylines') {
      return storylinesGroup;
    }

    if (group.layerId === 'scenes') {
      return {
        ...group,
        position: {
          ...group.position,
          y: Math.max(group.position.y, scenesGroupY),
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

function createStoryLayerFocusViewport({
  groupNode,
  viewportSize,
}: {
  readonly groupNode: StoryFlowGroupNode;
  readonly viewportSize: {
    readonly height: number;
    readonly width: number;
  };
}): { readonly x: number; readonly y: number; readonly zoom: number } {
  const groupSize = getStoryFlowGroupNodeSize(groupNode);
  const availableWidth = Math.max(320, viewportSize.width - storyLayerFocusViewport.padding * 2);
  const availableHeight = Math.max(260, viewportSize.height - storyLayerFocusViewport.padding * 2);
  const rawZoom = Math.min(availableWidth / groupSize.width, availableHeight / groupSize.height);
  const zoom = clampStoryLayerFocusZoom(rawZoom);
  const centerX = groupNode.position.x + groupSize.width / 2;
  const centerY = groupNode.position.y + groupSize.height / 2;

  return {
    x: roundStoryCanvasNumber(viewportSize.width / 2 - centerX * zoom),
    y: roundStoryCanvasNumber(viewportSize.height / 2 - centerY * zoom),
    zoom: roundStoryCanvasNumber(zoom),
  };
}

function clampStoryLayerFocusZoom(value: number): number {
  return Math.min(
    storyLayerFocusViewport.maxZoom,
    Math.max(storyLayerFocusViewport.minZoom, value),
  );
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
