import { useCallback, useMemo, useState, type KeyboardEvent, type JSX } from 'react';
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
  ScrollText,
  Users,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import { projectStoryDraftPath } from '@app/routing/routePaths';
import type { IpcResponse } from '@shared/ipc';
import { Badge, Button, IconButton, StatusChip } from '@shared/ui';
import styles from './StoryProjectHub.module.css';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;

type StoryProjectHubProps = {
  readonly onProjectChanged: () => Promise<void> | void;
  readonly project: StoryProject;
};

const emptyStorySetup = {
  draftMarkdown: '',
  setupPhase: 'template-pending',
  templateId: null,
} satisfies NonNullable<StoryProject['storySetup']>;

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

type StoryHubLayerId = 'characters' | 'locations' | 'memory' | 'scenes';
type StoryLayerSidebarMode = 'assistant' | 'tools';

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
  readonly tone: 'character' | 'draft' | 'location' | 'memory' | 'scene';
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
  height: 1120,
  width: 1680,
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

const storyHubLayers: readonly StoryHubLayer[] = [
  {
    buttonLabel: 'Показать слой персонажей',
    icon: Users,
    id: 'characters',
    label: 'Персонажи',
    summary: 'Кто действует в истории и кому нужен отдельный экран настройки.',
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
    position: { x: 170, y: 80 },
    size: { height: 245, width: 1260 },
    summary: 'Черновик, рабочие заметки и канон.',
    title: 'Память',
  },
  {
    id: 'characters-zone',
    layerId: 'characters',
    position: { x: 180, y: 455 },
    size: { height: 540, width: 720 },
    summary: 'Действующие лица и группы.',
    title: 'Персонажи',
  },
  {
    id: 'locations-zone',
    layerId: 'locations',
    position: { x: 1080, y: 445 },
    size: { height: 590, width: 720 },
    summary: 'Места, маршруты и точки событий.',
    title: 'Локации',
  },
  {
    id: 'scenes-zone',
    layerId: 'scenes',
    position: { x: 350, y: 1140 },
    size: { height: 285, width: 1060 },
    summary: 'Будущие сцены истории.',
    title: 'Сцены',
  },
] as const;

const storyMapNodes: readonly StoryMapNode[] = [
  {
    detail:
      'Кандидат протагониста из черновика. Нужны цель на первую сцену, границы поведения и отдельные заметки ассистента персонажа.',
    id: 'maxim',
    layerId: 'characters',
    openLabel: 'Открыть экран персонажа',
    position: { x: 85, y: 190 },
    summary: '12 лет, прячет обиду за иронией.',
    title: 'Максим',
    tone: 'character',
    typeLabel: 'персонаж',
  },
  {
    detail:
      'Сестра протагониста и главный эмоциональный полюс конфликта. Позже сюда нужен экран отношений и личной агентной настройки.',
    id: 'alina',
    layerId: 'characters',
    openLabel: 'Открыть экран персонажа',
    position: { x: 340, y: 120 },
    summary: '14 лет, отличница, старается вернуть близость.',
    title: 'Алина',
    tone: 'character',
    typeLabel: 'персонаж',
  },
  {
    detail:
      'Группа ровесников может стать отдельной подсистемой социальных сцен, но пока держится как один кандидат.',
    id: 'friends',
    layerId: 'characters',
    openLabel: 'Открыть экран группы',
    position: { x: 360, y: 385 },
    summary: 'местные дети и друзья на лето.',
    title: 'Друзья',
    tone: 'character',
    typeLabel: 'группа',
  },
  {
    detail:
      'Основная безопасная зона истории. Здесь будут рутины, семейный быт и первые тихие конфликты.',
    id: 'grandma-house',
    layerId: 'locations',
    openLabel: 'Открыть экран локации',
    position: { x: 105, y: 255 },
    summary: 'домашний очаг и база каникул.',
    title: 'Дом бабушки',
    tone: 'location',
    typeLabel: 'локация',
  },
  {
    detail:
      'Главное пространство истории. Через него связываются дом, магазин, река, лес и местные жители.',
    id: 'village',
    layerId: 'locations',
    openLabel: 'Открыть экран локации',
    position: { x: 405, y: 140 },
    summary: 'центральная карта мира.',
    title: 'Деревня',
    tone: 'location',
    typeLabel: 'локация',
  },
  {
    detail:
      'Потенциальная сцена свободы и проверки отношений с друзьями. Нужны правила безопасности и тон.',
    id: 'river',
    layerId: 'locations',
    openLabel: 'Открыть экран локации',
    position: { x: 365, y: 405 },
    summary: 'место встреч и летних событий.',
    title: 'Река',
    tone: 'location',
    typeLabel: 'локация',
  },
  {
    detail:
      'Первая сцена должна запускать историю через поездку и ожидание деревни, а не через админскую подготовку.',
    id: 'arrival-scene',
    layerId: 'scenes',
    openLabel: 'Открыть подготовку сцены',
    position: { x: 110, y: 105 },
    summary: 'брат и сестра едут в деревню.',
    title: 'Приезд',
    tone: 'scene',
    typeLabel: 'сцена',
  },
  {
    detail:
      'Сцена еще не создана. Она должна открываться только после базовой настройки персонажей и локации.',
    id: 'river-scene',
    layerId: 'scenes',
    openLabel: 'Открыть подготовку сцены',
    position: { x: 600, y: 120 },
    summary: 'первое столкновение с местными детьми.',
    title: 'Встреча у реки',
    tone: 'scene',
    typeLabel: 'сцена',
  },
  {
    detail:
      'Источник текущей карты. Полное редактирование уже живет в отдельном экране черновика.',
    id: 'story-draft',
    layerId: 'memory',
    openLabel: 'Открыть черновик',
    position: { x: 70, y: 75 },
    summary: 'Markdown-канвас стартовой задумки.',
    title: 'Черновик',
    tone: 'draft',
    typeLabel: 'источник',
  },
  {
    detail:
      'Будущая рабочая память для длинного обсуждения с ассистентом. Сейчас это только место в карте.',
    id: 'working-memory',
    layerId: 'memory',
    openLabel: 'Открыть рабочую память',
    position: { x: 490, y: 65 },
    summary: 'заметки, выводы и промежуточные решения.',
    title: 'Рабочая память',
    tone: 'memory',
    typeLabel: 'память',
  },
  {
    detail:
      'Будущий слой утвержденного канона. Сюда не должны попадать черновые идеи без явного принятия.',
    id: 'canon-memory',
    layerId: 'memory',
    openLabel: 'Открыть канон',
    position: { x: 900, y: 75 },
    summary: 'только принятые факты истории.',
    title: 'Канон',
    tone: 'memory',
    typeLabel: 'память',
  },
] as const;

const storyMapEdges: readonly StoryMapEdge[] = [
  {
    from: 'maxim',
    id: 'characters-sibling-conflict',
    label: 'Брат и сестра',
    to: 'alina',
    tone: 'accent',
  },
  {
    from: 'maxim',
    id: 'characters-friends-tension',
    label: 'Связь с друзьями',
    to: 'friends',
    tone: 'warning',
  },
  {
    from: 'grandma-house',
    id: 'locations-village-home',
    label: 'База каникул',
    to: 'village',
    tone: 'accent',
  },
  {
    from: 'village',
    id: 'locations-river-route',
    label: 'Маршрут к реке',
    to: 'river',
    tone: 'accent',
  },
  {
    from: 'village',
    id: 'locations-old-secret',
    label: 'Секрет деревни',
    to: 'canon-memory',
    tone: 'warning',
  },
  {
    from: 'arrival-scene',
    id: 'scenes-arrival-river',
    label: 'следующая сцена',
    to: 'river-scene',
    tone: 'accent',
  },
  {
    from: 'story-draft',
    id: 'memory-draft-working',
    label: 'извлечение',
    to: 'working-memory',
    tone: 'accent',
  },
  {
    from: 'working-memory',
    id: 'memory-working-canon',
    label: 'принятие',
    to: 'canon-memory',
    tone: 'muted',
  },
] as const;

export function StoryProjectHub({ onProjectChanged, project }: StoryProjectHubProps): JSX.Element {
  const navigate = useNavigate();
  const [activeLayerId, setActiveLayerId] = useState<StoryHubLayerId>('characters');
  const [isSelectingTemplate, setIsSelectingTemplate] = useState(false);
  const [layerSidebarMode, setLayerSidebarMode] = useState<StoryLayerSidebarMode | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const storySetup = project.storySetup ?? emptyStorySetup;
  const templatePending = storySetup.templateId === null;
  const activeLayer =
    storyHubLayers.find((layer) => layer.id === activeLayerId) ?? storyHubLayers[0]!;
  const layerStats = useMemo(
    () =>
      storyHubLayers.map((layer) => ({
        count: countStoryNodesByLayer(layer.id),
        layer,
      })),
    [],
  );
  const selectedNode = storyMapNodes.find((node) => node.id === selectedNodeId) ?? null;
  const [layoutNodes, setLayoutNodes] = useState<StoryFlowNode[]>(() =>
    createInitialStoryFlowNodes(),
  );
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
    [activeLayerId],
  );
  const handleLayerSelect = useCallback((layerId: StoryHubLayerId): void => {
    setActiveLayerId(layerId);
    setSelectedNodeId(null);
    setLayerSidebarMode(null);
  }, []);
  const handleNodesChange = useCallback((changes: NodeChange<StoryFlowNode>[]): void => {
    setLayoutNodes((nodes) => applyNodeChanges(changes, nodes));
  }, []);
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
    [],
  );
  const flowEdgeLabels = useMemo(
    () => createFlowEdgeLabels({ edges: storyMapEdges, nodes: flowNodes }),
    [flowNodes],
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

  function openLayerSidebar(mode: StoryLayerSidebarMode): void {
    setSelectedNodeId(null);
    setLayerSidebarMode(mode);
  }

  if (templatePending) {
    return (
      <StoryTemplateSelectionScreen
        isSelectingTemplate={isSelectingTemplate}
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
          onClose={() => setSelectedNodeId(null)}
          onDraftOpen={handleDraftOpen}
        />
      ) : null}
      {layerSidebarMode ? (
        <StoryLayerToolsSidebar
          layer={activeLayer}
          mode={layerSidebarMode}
          onClose={() => setLayerSidebarMode(null)}
          onModeChange={setLayerSidebarMode}
        />
      ) : null}
    </div>
  );
}

function StoryNodeInspector({
  node,
  onClose,
  onDraftOpen,
}: {
  readonly node: StoryMapNode;
  readonly onClose: () => void;
  readonly onDraftOpen: () => void;
}): JSX.Element {
  const openNode = node.id === 'story-draft' ? onDraftOpen : undefined;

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
  layer,
  mode,
  onClose,
  onModeChange,
}: {
  readonly layer: StoryHubLayer;
  readonly mode: StoryLayerSidebarMode;
  readonly onClose: () => void;
  readonly onModeChange: (mode: StoryLayerSidebarMode) => void;
}): JSX.Element {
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
        <section className={styles.inspectorBlock}>
          <h3>Пока доступно</h3>
          <p>
            Здесь будет работа со всем активным слоем: массовые проверки, генерация кандидатов,
            извлечение из черновика и ревью изменений перед записью.
          </p>
        </section>
      </div>
      <footer className={styles.inspectorActions}>
        <Button disabled variant="primary">
          {mode === 'assistant' ? 'Запустить AI слоя' : 'Открыть тулы слоя'}
        </Button>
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
      data-testid={`story-hub-group-${data.layerId}`}
    >
      <NodeResizer
        handleClassName={styles.mapGroupResizeHandle ?? ''}
        isVisible={data.isActiveLayer}
        lineClassName={styles.mapGroupResizeLine ?? ''}
        minHeight={data.minSize.height}
        minWidth={data.minSize.width}
      />
      <div className={styles.mapGroupHeader}>
        <span>{data.title}</span>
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
      data-selected={data.isSelected}
      data-tone={data.tone}
      onClick={(event) => {
        event.stopPropagation();
        data.onSelect(data.id);
      }}
      onKeyDown={handleKeyDown}
      role="button"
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
      <span className={styles.nodeType}>{data.typeLabel}</span>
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
    nodes
      .filter(isStoryFlowGroupNode)
      .map((node) => [node.id, node.position] as const),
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

function createInitialStoryFlowNodes(): StoryFlowNode[] {
  const groupNodes = storyMapGroups.map(
    (group): StoryFlowGroupNode => {
      const minSize = getStoryMapGroupMinSize(group.layerId);
      const size = {
        height: Math.max(group.size.height, minSize.height),
        width: Math.max(group.size.width, minSize.width),
      };

      return {
        id: group.id,
        data: {
          ...group,
          isActiveLayer: false,
          minSize,
          size,
        },
        focusable: false,
        height: size.height,
        initialHeight: size.height,
        initialWidth: size.width,
        position: group.position,
        selectable: false,
        style: {
          height: size.height,
          width: size.width,
        },
        type: 'storyGroup',
        width: size.width,
      };
    },
  );
  const mapNodes = storyMapNodes.map((node): StoryFlowMapNode => {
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

  return [...groupNodes, ...mapNodes];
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
      },
      zIndex: activeLayerId === node.data.layerId ? 2 : 1,
    };
  });
}

function getStoryMapGroupByLayerId(layerId: StoryHubLayerId): StoryMapGroup {
  return storyMapGroups.find((group) => group.layerId === layerId) ?? storyMapGroups[0]!;
}

function getStoryMapGroupMinSize(layerId: StoryHubLayerId): StoryMapGroup['size'] {
  const groupNodes = storyMapNodes.filter((node) => node.layerId === layerId);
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

function countStoryNodesByLayer(layerId: StoryHubLayerId): number {
  return storyMapNodes.filter((node) => node.layerId === layerId).length;
}

type StoryTemplateSelectionScreenProps = {
  readonly isSelectingTemplate: boolean;
  readonly onSelectTemplate: () => void;
  readonly project: StoryProject;
  readonly selectionError: string | null;
};

function StoryTemplateSelectionScreen({
  isSelectingTemplate,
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
