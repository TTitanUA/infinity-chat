import type { JSX, RefObject } from 'react';
import {
  Background,
  Controls,
  ReactFlow,
  ViewportPortal,
  type NodeChange,
  type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import {
  Archive,
  Bot,
  Brain,
  FileText,
  LayoutDashboard,
  Link2,
  Network,
  Settings,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react';

import { Badge } from '@shared/ui';
import { sliceOfLifeStoryHubTemplate, storyHubLayers } from './story-project-hub-content';
import {
  storyFlowCanvasSize,
  type StoryFlowEdge,
  type StoryFlowEdgeLabel,
  type StoryFlowNode,
  type StoryHubLayerId,
} from './story-project-hub-map-model';
import { storyFlowEdgeTypes, storyFlowNodeTypes } from './story-project-hub-flow-renderers';
import type { StoryHubLayer, StoryLayerSidebarMode } from './story-project-hub-ui';
import styles from './story-project-hub-canvas.module.css';

type StoryProjectHubLayerStat = {
  readonly count: number;
  readonly layer: StoryHubLayer;
};

type StoryProjectHubCanvasProps = {
  readonly activeLayer: StoryHubLayer;
  readonly activeLayerId: StoryHubLayerId;
  readonly activeRelationsCount: number;
  readonly flowEdgeLabels: readonly StoryFlowEdgeLabel[];
  readonly flowEdges: StoryFlowEdge[];
  readonly flowNodes: StoryFlowNode[];
  readonly isLayerAssistantOpen: boolean;
  readonly isLayerToolsOpen: boolean;
  readonly isRelationsSidebarOpen: boolean;
  readonly layerStats: readonly StoryProjectHubLayerStat[];
  readonly mapStageRef: RefObject<HTMLDivElement | null>;
  readonly onArchiveOpen: () => void;
  readonly onDashboardOpen: () => void;
  readonly onDraftOpen: () => void;
  readonly onFlowInit: (instance: ReactFlowInstance<StoryFlowNode, StoryFlowEdge>) => void;
  readonly onLayerSelect: (layerId: StoryHubLayerId) => void;
  readonly onLayerSidebarOpen: (mode: StoryLayerSidebarMode) => void;
  readonly onMemoryOpen: () => void;
  readonly onNodeDeselect: () => void;
  readonly onNodesChange: (changes: NodeChange<StoryFlowNode>[]) => void;
  readonly onParametersOpen: () => void;
  readonly onProjectSettingsOpen: () => void;
  readonly onRelationOpen: (relationId: string) => void;
  readonly onRelationsSidebarOpen: () => void;
  readonly projectTitle: string;
};

export function StoryProjectHubCanvas({
  activeLayer,
  activeLayerId,
  activeRelationsCount,
  flowEdgeLabels,
  flowEdges,
  flowNodes,
  isLayerAssistantOpen,
  isLayerToolsOpen,
  isRelationsSidebarOpen,
  layerStats,
  mapStageRef,
  onArchiveOpen,
  onDashboardOpen,
  onDraftOpen,
  onFlowInit,
  onLayerSelect,
  onLayerSidebarOpen,
  onMemoryOpen,
  onNodeDeselect,
  onNodesChange,
  onParametersOpen,
  onProjectSettingsOpen,
  onRelationOpen,
  onRelationsSidebarOpen,
  projectTitle,
}: StoryProjectHubCanvasProps): JSX.Element {
  return (
    <section
      aria-label="Карта истории"
      className={styles.mapCanvas}
      onClick={onNodeDeselect}
      role="region"
    >
      <div className={styles.layerRail} role="toolbar" aria-label="Слои карты истории">
        <button
          aria-label="Открыть дашборд"
          className={styles.layerButton}
          onClick={(event) => {
            event.stopPropagation();
            onDashboardOpen();
          }}
          title="Дашборд"
          type="button"
        >
          <LayoutDashboard size={17} aria-hidden="true" />
        </button>
        <button
          aria-label="Открыть черновик"
          className={styles.layerButton}
          onClick={(event) => {
            event.stopPropagation();
            onDraftOpen();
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
            onParametersOpen();
          }}
          title="Параметры истории"
          type="button"
        >
          <SlidersHorizontal size={17} aria-hidden="true" />
        </button>
        <button
          aria-label="Открыть память проекта"
          className={styles.layerButton}
          onClick={(event) => {
            event.stopPropagation();
            onMemoryOpen();
          }}
          title="Память"
          type="button"
        >
          <Brain size={17} aria-hidden="true" />
        </button>
        <button
          aria-label="Открыть архив"
          className={styles.layerButton}
          onClick={(event) => {
            event.stopPropagation();
            onArchiveOpen();
          }}
          title="Архив"
          type="button"
        >
          <Archive size={17} aria-hidden="true" />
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
                onLayerSelect(layer.id);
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
          <p>{projectTitle}</p>
          <div className={styles.canvasTitleMeta}>
            <Badge tone="success" title="Статус шаблона">
              {sliceOfLifeStoryHubTemplate.name}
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
                    onLayerSelect(layer.id);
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
              data-active={isRelationsSidebarOpen}
              onClick={(event) => {
                event.stopPropagation();
                onRelationsSidebarOpen();
              }}
              title="Связи: отношения между сущностями на карте"
              type="button"
            >
              <Link2 size={12} aria-hidden="true" />
              <span>Связи</span>
              <span className={styles.layerMetaCount}>{activeRelationsCount}</span>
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
              data-active={isRelationsSidebarOpen}
              onClick={(event) => {
                event.stopPropagation();
                onRelationsSidebarOpen();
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
              data-active={isLayerAssistantOpen}
              onClick={(event) => {
                event.stopPropagation();
                onLayerSidebarOpen('assistant');
              }}
              title="AI слоя"
              type="button"
            >
              <Bot size={17} aria-hidden="true" />
            </button>
            <button
              aria-label="Открыть тулы слоя"
              className={styles.layerToolButton}
              data-active={isLayerToolsOpen}
              onClick={(event) => {
                event.stopPropagation();
                onLayerSidebarOpen('tools');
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

      <div className={styles.mapStage} data-testid="story-hub-flow-canvas" ref={mapStageRef}>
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
          onInit={onFlowInit}
          onNodesChange={onNodesChange}
          onPaneClick={onNodeDeselect}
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
                  onRelationOpen(edgeLabel.id);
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
  );
}
